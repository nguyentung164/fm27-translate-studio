import functools
import http.server
import os
import socketserver
import sys
import threading
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DIST_DIR = os.path.join(ROOT, "dist")
EDGE_CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]


def find_edge():
    for p in EDGE_CANDIDATES:
        if os.path.exists(p):
            return p
    return None


class QuietDistHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()


def make_mock_js(loaded=True):
    loaded_js = "true" if loaded else "false"
    return f"""
(() => {{
  const LOADED = {loaded_js};
  const listeners = new Map();
  let nextCbId = 1;
  const callbacks = new Map();
  window.__CALL_LOG__ = [];

  let config = {{
    last_ltc_path: LOADED ? "B:\\\\Sport\\\\Football Manager\\\\Football Manager Graphics\\\\languages\\\\ViethoafullFM27.ltc" : null,
    last_en_path: LOADED ? "B:\\\\Sport\\\\Football Manager\\\\Football Manager Graphics\\\\languages\\\\example.zip" : null,
    auto_backup: true,
    game_deploy_dir: LOADED ? "B:\\\\Sport\\\\Football Manager\\\\Football Manager Graphics\\\\languages" : null,
    glossary: [
      {{ en: "Finishing", vi: "Dứt điểm", category: "Chỉ số", note: "" }},
      {{ en: "Release Clause", vi: "Điều khoản giải phóng", category: "Chuyển nhượng", note: "" }},
      {{ en: "Clean Sheet", vi: "Giữ sạch lưới", category: "Trận đấu", note: "" }}
    ],
    bookmarks: [227312],
    ai: {{
      provider: "sub_gemini",
      api_key: "",
      base_url: "",
      model: "gemini-2.5-flash",
      custom_prompt: "Dịch tự nhiên theo thuật ngữ FM27.",
      active_profile_id: "gem_1",
      auto_rotate: true,
      round_robin: true,
      profiles: [
        {{ id: "gem_1", name: "Gemini Acc Chính", provider: "sub_gemini", api_key: "", base_url: "", model: "gemini-2.5-flash", profile_dir: "", enabled: true }},
        {{ id: "google_free", name: "Google Translate (Miễn phí)", provider: "google", api_key: "", base_url: "", model: "", profile_dir: "", enabled: true }}
      ]
    }}
  }};

  let stats = {{
    loaded: LOADED,
    ltc_path: config.last_ltc_path || "",
    en_path: config.last_en_path || "",
    lang_name: "TIẾNG VIỆT",
    total: 198363,
    translated: 197731,
    untranslated: 632,
    broken_tokens: 48,
    legacy_male_tags: 48709,
    has_tokens: 155323,
    modified: 3,
    bookmarked: 12,
    missing_from_ltc: 1,
    can_undo: true,
    can_redo: false,
    undo_label: "Sửa #227312",
    redo_label: "",
    topic_counts: {{ transfer: 28752, media: 65838, match: 22898, squad: 21429, ui: 16673, club: 15618, other: 27155 }},
    topic_translated_counts: {{ transfer: 28716, media: 65838, match: 22790, squad: 21412, ui: 16345, club: 15584, other: 27050 }}
  }};

  const rows = [
    {{ index: 0, key_id: 227312, english: "Worldwide", vietnamese: "Toàn cầu", comment: "club reputation", modified: true, bookmarked: false, untranslated: false, broken_token: false, legacy_male_tag: false, has_tokens: false }},
    {{ index: 1, key_id: 392711, english: "Hwn", vietnamese: "Số lần thắng tranh chấp trên không", comment: "button column header", modified: false, bookmarked: false, untranslated: false, broken_token: false, legacy_male_tag: false, has_tokens: false }},
    {{ index: 2, key_id: 229415, english: "Goalkeeper", vietnamese: "Goalkeeper", comment: "position", modified: false, bookmarked: false, untranslated: true, broken_token: false, legacy_male_tag: false, has_tokens: false }}
  ];

  const recoveredDrafts = [
    {{
      index: 2, key_id: 229415, english: "Goalkeeper", before_vi: "Goalkeeper", ai_vi: "Thủ môn", current_vi: "Thủ môn",
      comment: "position", qa_passed: true, missing_tokens: [], extra_tokens: [], syntax_errors: [],
      profile_name: "Gemini Acc Chính", worker_id: 1, error: null, selected: true, applied: false, applied_text: null
    }},
    {{
      index: 3, key_id: 248162, english: "Feet", before_vi: "Feet", ai_vi: "Chân", current_vi: "Chân",
      comment: "player profile", qa_passed: true, missing_tokens: [], extra_tokens: [], syntax_errors: [],
      profile_name: "Gemini Acc Chính", worker_id: 1, error: null, selected: true, applied: false, applied_text: null
    }}
  ];

  let recoveryPending = LOADED;

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {{
    unregisterListener(event, eventId) {{
      listeners.delete(eventId);
    }}
  }};

  window.__TAURI_INTERNALS__ = {{
    transformCallback(cb, once) {{
      const id = nextCbId++;
      callbacks.set(id, (arg) => {{ if (once) callbacks.delete(id); return cb(arg); }});
      return id;
    }},
    unregisterCallback(id) {{ callbacks.delete(id); }},
    metadata: {{ currentWindow: {{ label: "main" }}, currentWebview: {{ label: "main", windowLabel: "main" }} }},
    async invoke(cmd, args = {{}}) {{
      window.__CALL_LOG__.push({{ cmd, args: JSON.parse(JSON.stringify(args || {{}})) }});
      if (cmd === "plugin:event|listen") {{
        const eid = nextCbId++;
        listeners.set(eid, {{ event: args.event, handler: args.handler }});
        return eid;
      }}
      if (cmd === "plugin:event|unlisten") {{ listeners.delete(args.eventId); return null; }}
      if (cmd === "plugin:dialog|save") return "C:\\\\Temp\\\\exported_test.csv";
      if (cmd === "plugin:dialog|open") return "C:\\\\Temp\\\\imported_test.csv";
      switch (cmd) {{
        case "get_config": return structuredClone(config);
        case "detect_paths": return LOADED ? {{ ltc_path: config.last_ltc_path, en_path: config.last_en_path }} : {{ ltc_path: null, en_path: null }};
        case "open_workspace": return structuredClone(stats);
        case "get_stats": return structuredClone(stats);
        case "query_entries": return {{ total_matched: args.params?.max_en_len === 25 ? 487 : stats.total, rows: structuredClone(rows) }};
        case "get_entry_detail": return {{
          index: 0, key_id: 227312, raw_key: 227312, english: "Worldwide", comment: "club reputation",
          original_vi: "Toàn cầu", vietnamese: "Toàn cầu", modified: false, bookmarked: false,
          qa: {{ has_tokens: false, untranslated: false, broken_token: false, legacy_male_tag: false, missing_tokens: [], extra_tokens: [], syntax_errors: [] }},
          preview_vi: "Toàn cầu", preview_en: "Worldwide",
          ui_context: {{ kind: "button", label: "Nút bấm / Nhãn UI", en_len: 9, vi_len: 8, ratio_pct: 89, overflow_risk: "ok", warning: null }}
        }};
        case "find_tm_matches": return [];
        case "preview_live": return args.text || "";
        case "get_ai_profiles_status": return [
          {{ id: "gem_1", logged_in: true, cooldown_secs: 0, used_count: 12, last_error: "" }},
          {{ id: "google_free", logged_in: true, cooldown_secs: 0, used_count: 0, last_error: "" }}
        ];
        case "detect_cli_tools": return [];
        case "check_recovery_snapshot":
          return recoveryPending
            ? {{ exists: true, saved_at: "07/12/2026 00:15:00", edit_count: 5, batch_draft_count: 2 }}
            : {{ exists: false, saved_at: "", edit_count: 0, batch_draft_count: 0 }};
        case "restore_recovery_snapshot":
          recoveryPending = false;
          stats = {{ ...stats, modified: 8 }};
          return {{ restored_edits: 5, batch_drafts: structuredClone(recoveredDrafts), stats: structuredClone(stats) }};
        case "discard_recovery_snapshot":
          recoveryPending = false;
          return null;
        case "save_recovery_snapshot": return "07/12/2026 00:36:00";
        case "preview_auto_fill_tm":
          return {{
            total_fillable: 47,
            samples: [
              {{ index: 2, key_id: 229415, english: "Goalkeeper", suggested_vi: "Thủ môn", source_key_id: 10201, frequency: 3 }},
              {{ index: 3, key_id: 248162, english: "Feet", suggested_vi: "Chân", source_key_id: 10420, frequency: 1 }}
            ]
          }};
        case "apply_auto_fill_tm":
          stats = {{ ...stats, untranslated: stats.untranslated - 47, translated: stats.translated + 47, modified: stats.modified + 47 }};
          return {{ affected: 47, stats: structuredClone(stats) }};
        case "get_deploy_info":
          return {{
            configured_dir: config.game_deploy_dir,
            detected_dir: config.game_deploy_dir,
            cache_dir: "C:\\\\Users\\\\Test\\\\AppData\\\\Local\\\\Sports Interactive\\\\Football Manager 27\\\\Caches",
            cache_exists: true,
            ltc_filename: "ViethoafullFM27.ltc",
            same_as_workspace: true
          }};
        case "deploy_to_game":
          stats = {{ ...stats, modified: 0 }};
          return {{
            deployed_path: "B:\\\\Sport\\\\Football Manager\\\\Football Manager Graphics\\\\languages\\\\ViethoafullFM27.ltc",
            backup_path: "B:\\\\Sport\\\\Football Manager\\\\Football Manager Graphics\\\\languages\\\\backups_fm27_studio\\\\bak.ltc.bak",
            same_as_workspace: true,
            cache_files_removed: 14,
            stats: structuredClone(stats)
          }};
        case "scan_ui_overflow":
          return {{
            total_high: 2996,
            total_warn: 8272,
            items: [
              {{ index: 1, key_id: 392711, english: "Hwn", vietnamese: "Số lần thắng tranh chấp trên không", comment: "column header", kind: "button", label: "Nút bấm / Nhãn UI", en_len: 3, vi_len: 34, ratio_pct: 1133, overflow_risk: "high", warning: "Quá dài" }}
            ]
          }};
        case "ai_shorten_ui_entry":
          return {{
            shortened_vi: "Không chiến thắng",
            profile_name: "Gemini Acc Chính",
            qa_passed: true,
            en_len: 3,
            vi_len: 17,
            ratio_pct: 567,
            overflow_risk: "warn"
          }};
        case "update_entry":
          stats = {{ ...stats, modified: stats.modified + 1 }};
          return {{
            detail: {{
              index: args.index, key_id: 392711, raw_key: 392711, english: "Hwn", comment: "column header",
              original_vi: "Số lần thắng tranh chấp trên không", vietnamese: args.vietnamese, modified: true, bookmarked: false,
              qa: {{ has_tokens: false, untranslated: false, broken_token: false, legacy_male_tag: false, missing_tokens: [], extra_tokens: [], syntax_errors: [] }},
              preview_vi: args.vietnamese, preview_en: "Hwn",
              ui_context: {{ kind: "button", label: "Nút bấm / Nhãn UI", en_len: 3, vi_len: args.vietnamese.length, ratio_pct: 200, overflow_risk: "ok", warning: null }}
            }},
            stats: structuredClone(stats)
          }};
        case "apply_batch_drafts":
          return {{ affected: (args.updates || []).length, stats: structuredClone(stats) }};
        case "scan_deep_qa":
          return {{
            total_format_tags: 153,
            total_mixed_en: 0,
            total_glossary: 8021,
            items: [
              {{ index: 10, key_id: 242213, category: "format_tags", severity: "warn", english: "\\\\n\\\\n\\"[%string#1]\\" said [%person#1].", vietnamese: "\\"[%string#1]\\" — [%person#1] cho biết.", comment: "news quote", detail: "Lệch số lần xuống dòng: bản gốc có 2 dòng mới, bản dịch có 0.", expected_hint: "\\\\n" }}
            ]
          }};
        case "export_glossary_file": return config.glossary.length;
        case "import_glossary_file": {{
          const next = [{{ en: "Mezzala", vi: "Tiền vệ lệch cánh", category: "Vai trò", note: "" }}, ...config.glossary];
          config.glossary = next;
          return {{ terms: structuredClone(next), added: 1, updated: 0, total: next.length }};
        }}
        case "export_csv_file": return 16673;
        case "scan_consistency": return [];
        case "list_backups": return [];
        default: return null;
      }}
    }}
  }};
}})();
"""


def assert_no_horizontal_overflow(page, label):
    overflow = page.evaluate(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth"
    )
    assert overflow <= 2, f"Horizontal overflow detected on {label}: +{overflow}px"


def run_welcome_check(browser, base_url):
    errs = []
    ctx = browser.new_context(viewport={"width": 1100, "height": 700})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    page.on("console", lambda m: errs.append(f"console.error: {m.text}") if m.type == "error" else None)
    page.add_init_script(make_mock_js(loaded=False))
    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("text=FM27 Việt Hóa Studio", timeout=8000)
    assert_no_horizontal_overflow(page, "WelcomeScreen@1100x700")
    ctx.close()
    assert not errs, f"WelcomeScreen errors: {errs}"
    print("  [PASS] WelcomeScreen clean-start @ 1100x700 (0 errors)")


def run_loaded_suite(browser, base_url, width, height, dark_mode):
    errs = []
    mode_name = "Dark" if dark_mode else "Light"
    tag = f"{mode_name}@{width}x{height}"
    ctx = browser.new_context(viewport={"width": width, "height": height})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    page.on("console", lambda m: errs.append(f"console.error: {m.text}") if m.type == "error" else None)
    page.add_init_script(make_mock_js(loaded=True))
    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("text=198.363", timeout=10000)
    page.wait_for_timeout(250)

    if not dark_mode:
        page.locator("button[title*='giao diện Sáng']").click()
        page.wait_for_timeout(200)

    # 1. Crash Recovery banner -> Restore -> check badge '2'
    assert page.locator("text=Phát hiện bản tự lưu tạm phiên trước").is_visible()
    assert_no_horizontal_overflow(page, f"Editor+Recovery({tag})")
    page.locator("button:has-text('Khôi phục ngay')").click()
    page.wait_for_timeout(250)
    assert not page.locator("text=Phát hiện bản tự lưu tạm phiên trước").is_visible()

    # 2. EntryList Sort + <=25 filter
    page.locator("button:has-text('≤25')").click()
    page.wait_for_selector("text=487 kết quả", timeout=5000)
    page.locator("select[title='Sắp xếp danh sách chuỗi']").select_option("en_len_asc")
    page.wait_for_timeout(150)
    page.locator("button:has-text('Mọi dài')").click()

    # 3. Exact TM 100% modal
    page.locator("button:has-text('Tự điền TM 100%')").first.click()
    page.wait_for_selector("text=Tìm thấy 47 chuỗi điền ngay được", timeout=5000)
    page.locator("button:has-text('Điền ngay 47 dòng')").click()
    page.wait_for_timeout(250)

    # 4. 1-Click Deploy modal
    page.locator("button[title*='Triển khai 1 chạm']").click()
    page.wait_for_selector("text=Triển khai 1 chạm vào Football Manager 27", timeout=5000)
    page.locator("button:has-text('Lưu & Đẩy vào FM27')").click()
    page.wait_for_selector("text=Triển khai thành công!", timeout=5000)
    page.locator("button:has-text('Đóng')").click()
    page.wait_for_timeout(200)

    # 5. QA -> UI Overflow + AI Shorten + Save
    page.locator("aside button[data-page='qa']").click()
    page.wait_for_timeout(200)
    page.locator("button:has-text('Tràn UI')").click()
    page.wait_for_selector("text=Tràn cao (2.996)", timeout=5000)
    assert_no_horizontal_overflow(page, f"UiOverflow({tag})")
    page.get_by_role("button", name="AI rút gọn", exact=True).first.click()
    page.wait_for_selector("text=Áp dụng tất cả (1)", timeout=5000)
    page.get_by_role("button", name="Lưu", exact=True).first.click()
    page.wait_for_selector("text=ĐÃ LƯU", timeout=5000)

    # 6. QA -> Deep QA
    page.locator("button:has-text('QA Sâu')").click()
    page.wait_for_selector("text=Sót tiếng Anh (0)", timeout=5000)
    assert_no_horizontal_overflow(page, f"DeepQA({tag})")

    # 7. Batch Studio restored drafts
    page.locator("aside button[data-page='batch']").click()
    page.wait_for_selector("text=Tự điền TM 100% trước", timeout=5000)
    page.locator("text=Goalkeeper >> visible=true").first.wait_for(timeout=5000)
    assert_no_horizontal_overflow(page, f"BatchStudio({tag})")

    # 8. Glossary I/O
    page.locator("aside button[data-page='glossary']").click()
    page.wait_for_selector("text=Nhập .json/.csv", timeout=5000)
    page.locator("button:has-text('Nhập .json/.csv')").click()
    page.wait_for_selector("text=Mezzala", timeout=5000)
    assert_no_horizontal_overflow(page, f"Glossary({tag})")

    # 9. Settings -> Files -> CSV export
    page.locator("aside button[data-page='settings']").click()
    page.wait_for_timeout(200)
    page.locator("button:has-text('Tệp')").first.click()
    page.wait_for_selector("text=Xuất CSV (lọc)", timeout=5000)
    page.locator("button:has-text('Xuất CSV (lọc)')").click()
    assert_no_horizontal_overflow(page, f"SettingsFiles({tag})")

    # 10. Command Palette shortcut (Ctrl+Shift+P) & Escape
    page.keyboard.press("Control+Shift+P")
    page.wait_for_selector("input[placeholder*='Tìm lệnh nhanh']", timeout=5000)
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)

    # 11. Unsaved Close Guard
    page.locator("button[title='Đóng ứng dụng']").click()
    page.wait_for_selector("text=Thoát (giữ nháp)", timeout=5000)
    page.locator("button:has-text('Quay lại')").click()

    calls = page.evaluate("window.__CALL_LOG__.map(x => x.cmd)")
    for must in [
        "check_recovery_snapshot",
        "restore_recovery_snapshot",
        "preview_auto_fill_tm",
        "apply_auto_fill_tm",
        "get_deploy_info",
        "deploy_to_game",
        "scan_ui_overflow",
        "ai_shorten_ui_entry",
        "scan_deep_qa",
        "import_glossary_file",
        "export_csv_file",
    ]:
        assert must in calls, f"Command '{must}' not invoked in {tag}"

    ctx.close()
    assert not errs, f"{tag} errors: {errs}"
    print(f"  [PASS] Full 11-step interactive suite @ {tag} ({len(calls)} IPC calls, 0 errors, 0 overflow)")


def main():
    if not os.path.exists(os.path.join(DIST_DIR, "index.html")):
        print("ERROR: dist/index.html missing. Run `pnpm build` first.", file=sys.stderr)
        sys.exit(1)

    handler = functools.partial(QuietDistHandler, directory=DIST_DIR)

    class QuietServer(socketserver.TCPServer):
        allow_reuse_address = True

    httpd = QuietServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base_url = f"http://127.0.0.1:{port}/index.html"

    edge_path = find_edge()
    launch_kwargs = {"headless": True}
    if edge_path:
        launch_kwargs["executable_path"] = edge_path

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**launch_kwargs)
            run_welcome_check(browser, base_url)
            run_loaded_suite(browser, base_url, 1440, 900, dark_mode=True)
            run_loaded_suite(browser, base_url, 1100, 700, dark_mode=True)
            run_loaded_suite(browser, base_url, 1440, 900, dark_mode=False)
            browser.close()
    finally:
        httpd.shutdown()

    print("E2E_RELEASE_SUITE: ALL PASSED (Welcome + Dark 1440x900 + Dark 1100x700 + Light 1440x900)")


if __name__ == "__main__":
    main()
