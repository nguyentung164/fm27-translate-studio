use crate::glossary::import_glossary_from_file;
use crate::ltc::{LtcEntry, LtcFile};
use crate::recovery::{
    clear_recovery_edits_keep_drafts, delete_recovery_snapshot, load_recovery_snapshot,
    write_recovery_snapshot, PersistedBatchDraft,
};
use crate::store::{parse_translation_csv_file, AppConfig, WorkspaceState};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

fn fresh_workspace() -> WorkspaceState {
    WorkspaceState {
        loaded: false,
        ltc_path: String::new(),
        en_path: String::new(),
        ltc_meta: None,
        entries: Vec::new(),
        key_to_index: HashMap::new(),
        missing_en_entries: Vec::new(),
        undo_stack: Vec::new(),
        redo_stack: Vec::new(),
        config: AppConfig::default(),
    }
}

fn make_sample_ltc(entries: Vec<(u32, &str)>) -> LtcFile {
    LtcFile {
        magic: *b"\x01\x00ctl.\x00\x00",
        build_stamp: 20270101,
        lang_name: "Vietnamese".to_string(),
        header_flags: 1,
        entries: entries
            .into_iter()
            .map(|(kid, txt)| LtcEntry {
                raw_key: 0x1000_0000 | (kid & 0x00FF_FFFF),
                flag: 1,
                text: txt.to_string(),
            })
            .collect(),
        footer_u32: 0,
    }
}

#[test]
fn negative_corrupt_ltc_csv_and_json_never_panic() {
    // 1. Corrupt .ltc payloads
    assert!(LtcFile::from_bytes(&[]).is_err());
    assert!(LtcFile::from_bytes(b"short").is_err());
    assert!(LtcFile::from_bytes(&[0u8; 64]).is_err()); // wrong magic
    let mut bad_tbl = make_sample_ltc(vec![(1, "Hello")]).to_bytes();
    bad_tbl[8..12].copy_from_slice(&999_999u32.to_le_bytes()); // OOB table offset
    assert!(LtcFile::from_bytes(&bad_tbl).is_err());

    // 2. Corrupt / invalid CSV & JSON files
    let tmp = std::env::temp_dir().join("fm27_negative_io_test");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).unwrap();

    let empty_csv = tmp.join("empty.csv");
    fs::write(&empty_csv, "").unwrap();
    assert!(parse_translation_csv_file(&empty_csv).is_err());

    let missing_col_csv = tmp.join("missing_col.csv");
    fs::write(&missing_col_csv, "key_id,english\n100,Hello\n").unwrap();
    assert!(parse_translation_csv_file(&missing_col_csv).is_err());

    let bad_gloss_json = tmp.join("bad_glossary.json");
    fs::write(&bad_gloss_json, "{ not valid json").unwrap();
    assert!(import_glossary_from_file(&bad_gloss_json).is_err());

    let empty_gloss_json = tmp.join("empty_glossary.json");
    fs::write(&empty_gloss_json, "[]").unwrap();
    assert!(import_glossary_from_file(&empty_gloss_json).is_err());

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn deploy_to_game_sandbox_backs_up_existing_and_copies_losslessly() {
    let tmp = std::env::temp_dir().join("fm27_deploy_sandbox_test");
    let _ = fs::remove_dir_all(&tmp);
    let ws_dir = tmp.join("workspace");
    let game_lang_dir = tmp.join("game").join("languages");
    fs::create_dir_all(&ws_dir).unwrap();
    fs::create_dir_all(&game_lang_dir).unwrap();

    let ws_ltc_path = ws_dir.join("ViethoafullFM27.ltc");
    let old_game_ltc_path = game_lang_dir.join("ViethoafullFM27.ltc");

    let old_ltc = make_sample_ltc(vec![(100, "Bản cũ"), (101, "Tiếp tục")]);
    fs::write(&old_game_ltc_path, old_ltc.to_bytes()).unwrap();

    let new_ltc = make_sample_ltc(vec![(100, "Bản cũ"), (101, "Tiếp tục")]);
    fs::write(&ws_ltc_path, new_ltc.to_bytes()).unwrap();

    let mut ws = fresh_workspace();
    ws.load_workspace(ws_ltc_path.to_str().unwrap(), None)
        .expect("load temp workspace");
    ws.update_entry(0, "Bản mới đã Việt hóa".into())
        .expect("edit entry 0");

    // Deploy without touching real %LOCALAPPDATA% cache (clear_cache = false in unit test)
    let res = ws
        .deploy_to_game(Some(game_lang_dir.to_str().unwrap()), false)
        .expect("deploy to sandbox game dir");
    assert!(!res.same_as_workspace);
    assert!(res.backup_path.is_some());
    assert!(Path::new(res.backup_path.as_ref().unwrap()).exists());
    assert_eq!(res.stats.modified, 0);

    // Verify deployed .ltc matches edited content
    let deployed = LtcFile::from_file(&old_game_ltc_path).expect("parse deployed ltc");
    assert_eq!(deployed.entries.len(), 2);
    assert_eq!(deployed.entries[0].text, "Bản mới đã Việt hóa");

    // Verify backup preserved original old content
    let backup = LtcFile::from_file(Path::new(res.backup_path.as_ref().unwrap()))
        .expect("parse deploy backup ltc");
    assert_eq!(backup.entries[0].text, "Bản cũ");

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn crash_recovery_full_lifecycle_across_workspace_reopen() {
    let tmp = std::env::temp_dir().join("fm27_recovery_lifecycle_test");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).unwrap();

    let ltc_path = tmp.join("session_test.ltc");
    let sample = make_sample_ltc(vec![(501, "Continue"), (502, "Cancel"), (503, "Save")]);
    fs::write(&ltc_path, sample.to_bytes()).unwrap();
    let ltc_str = ltc_path.to_str().unwrap();

    // Session 1: edit entry + hold 1 unapplied AI batch draft, then simulate crash (no save_ltc)
    let mut ws1 = fresh_workspace();
    ws1.load_workspace(ltc_str, None).unwrap();
    ws1.update_entry(0, "Tiếp tục".into()).unwrap();
    let edits = ws1.collect_modified_edits();
    assert_eq!(edits, vec![(501, "Tiếp tục".to_string())]);

    let draft = PersistedBatchDraft {
        index: 1,
        key_id: 502,
        english: "Cancel".into(),
        before_vi: "Cancel".into(),
        ai_vi: "Hủy bỏ".into(),
        current_vi: "Hủy bỏ".into(),
        comment: String::new(),
        qa_passed: true,
        missing_tokens: vec![],
        extra_tokens: vec![],
        syntax_errors: vec![],
        profile_name: "Gemini".into(),
        worker_id: 1,
        error: None,
        selected: true,
        applied: false,
        applied_text: None,
    };
    write_recovery_snapshot(ltc_str, edits, vec![draft]).expect("write snapshot");

    // Session 2: reopen workspace -> verify recovery snapshot restores edit + draft cleanly
    let mut ws2 = fresh_workspace();
    ws2.load_workspace(ltc_str, None).unwrap();
    assert_eq!(ws2.entries[0].vietnamese, "Continue"); // disk untouched

    let snap = load_recovery_snapshot(ltc_str).expect("load snapshot");
    assert_eq!(snap.edits.len(), 1);
    assert_eq!(snap.batch_drafts.len(), 1);

    let updates: Vec<(usize, String)> = snap
        .edits
        .into_iter()
        .filter_map(|(kid, vi)| ws2.key_to_index.get(&kid).map(|&idx| (idx, vi)))
        .collect();
    let restored = ws2.apply_batch_translations(updates, "Khôi phục ({count})".into());
    assert_eq!(restored, 1);
    assert_eq!(ws2.entries[0].vietnamese, "Tiếp tục");

    // Saving .ltc clears manual edits in recovery snapshot while keeping unapplied AI draft!
    ws2.save_ltc(None).expect("save ltc");
    clear_recovery_edits_keep_drafts(ltc_str);
    let after_save = load_recovery_snapshot(ltc_str).expect("draft should still remain");
    assert!(after_save.edits.is_empty());
    assert_eq!(after_save.batch_drafts.len(), 1);
    assert_eq!(after_save.batch_drafts[0].key_id, 502);

    // Cleanup
    delete_recovery_snapshot(ltc_str).expect("delete snapshot");
    assert!(load_recovery_snapshot(ltc_str).is_none());
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn ltc_full_lifecycle_sandbox_on_real_fm27_copy() {
    let real_ltc = Path::new(
        r"B:\Sport\Football Manager\Football Manager Graphics\languages\ViethoafullFM27.ltc",
    );
    let real_en =
        Path::new(r"B:\Sport\Football Manager\Football Manager Graphics\languages\example.zip");
    if !real_ltc.exists() || !real_en.exists() {
        return;
    }

    let tmp = std::env::temp_dir().join("fm27_real_ltc_lifecycle_sandbox");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).unwrap();
    let copy_ltc = tmp.join("ViethoafullFM27_sandbox.ltc");
    fs::copy(real_ltc, &copy_ltc).expect("copy real ltc to sandbox");

    let mut ws = fresh_workspace();
    let st0 = ws
        .load_workspace(copy_ltc.to_str().unwrap(), Some(real_en.to_str().unwrap()))
        .expect("load sandbox copy");
    assert!(st0.total > 190_000);

    // Manual edit + Undo + Redo
    let orig_0 = ws.entries[0].vietnamese.clone();
    ws.update_entry(0, "Kiểm thử lưu tiếng Việt FM27".into())
        .unwrap();
    assert!(ws.undo().is_some());
    assert_eq!(ws.entries[0].vietnamese, orig_0);
    assert!(ws.redo().is_some());
    assert_eq!(ws.entries[0].vietnamese, "Kiểm thử lưu tiếng Việt FM27");

    // Exact TM 100% auto-fill
    let filled = ws.apply_auto_fill_tm("all");
    assert!(filled > 0);

    // Save sandbox .ltc with .bak and verify re-parse integrity
    let (saved_path, bak_path) = ws.save_ltc(None).expect("save sandbox ltc");
    assert!(bak_path.is_some());
    assert!(Path::new(bak_path.as_ref().unwrap()).exists());

    let reparsed = LtcFile::from_file(Path::new(&saved_path)).expect("reparse saved sandbox ltc");
    assert_eq!(reparsed.entries.len(), st0.total);
    assert_eq!(reparsed.entries[0].text, "Kiểm thử lưu tiếng Việt FM27");

    let _ = fs::remove_dir_all(&tmp);
}
