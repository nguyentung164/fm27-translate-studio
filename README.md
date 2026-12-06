# FM27 Việt Hóa Studio

Công cụ biên tập và Việt hóa chuyên dụng cho **Football Manager 27** (đọc/ghi trực tiếp file nhị phân `.ltc`, đối chiếu bản gốc `.ltf` / `example.zip`), xây dựng trên **Tauri v2 + Rust + React 19 + TypeScript + Tailwind CSS v4** với giao diện tối giản **100% No-Border**.

![FM27 Việt Hóa Studio — Giao diện chính](docs/screenshots/main-workbench.png)

## Giao diện tính năng nổi bật

### Kho tài khoản AI đa luồng (Multi-Account AI Pool)
Quản lý nhiều tài khoản **Google Gemini CLI** tách phiên độc lập (`GEMINI_CLI_HOME`), nhiều **Gemini API Key**, **Codex CLI (`CODEX_HOME`)**, **Claude CLI (`CLAUDE_CONFIG_DIR`)** và kiểm tra kết nối trực tiếp từng hồ sơ.

![Kho tài khoản AI đa luồng](docs/screenshots/ai-pool-settings.png)

### Chuyển nhanh tài khoản 1 chạm & Dịch hàng loạt tự xoay acc

| Chuyển nhanh tài khoản AI (góc dưới phải) | Dịch hàng loạt có tự xoay acc khi 429 / Quota |
| :---: | :---: |
| ![Chuyển nhanh tài khoản AI](docs/screenshots/quick-switcher.png) | ![Dịch hàng loạt bằng AI đa tài khoản](docs/screenshots/batch-translate.png) |

## Tính năng chính

- **Đọc / Ghi `.ltc` chuẩn xác từng byte**: bảo toàn toàn bộ ~198.000 chuỗi, hỗ trợ sao lưu tự động `.bak` trước khi ghi đè (`backups_fm27_studio/`).
- **Đối chiếu bản gốc EN & Ngữ cảnh dev**: đọc `example.zip` / `.ltf`, tự lọc biến thể giới tính/độ tuổi (`-M`, `-F`, `-B`...) và hiển thị ghi chú `[COMMENT ...]` từ nhà phát triển.
- **Kiểm tra QA thẻ biến FM27 theo thời gian thực**: phát hiện lỗi thẻ `[%...]`, xem trước chuỗi hiển thị trong game, chuẩn hóa hàng loạt biến cũ FM24 `[%male#]` → `[%person#]`, và bổ sung key mới còn thiếu.
- **Kho tài khoản AI đa luồng (Multi-Account AI Pool)**:
  - Hỗ trợ nhiều tài khoản **Google Gemini CLI** tách phiên độc lập (`GEMINI_CLI_HOME`), nhiều **Gemini API Key** (Google AI Studio), **ChatGPT Plus/Pro (Codex CLI / `CODEX_HOME`)**, **Claude CLI (`CLAUDE_CONFIG_DIR`)**, **OpenAI / Custom API**, và **Google Translate Free**.
  - Thanh chuyển nhanh tài khoản AI 1 chạm ở góc dưới phải.
  - **Tự chuyển tài khoản khi 429 / Hết Quota** (cooldown 65s) + **Xoay vòng đều (Round-Robin)**.
  - Tự động khóa bảo vệ toàn bộ thẻ biến `[%...]` / `{...}` trước khi gửi AI dịch.
- **Dịch hàng loạt (`Ctrl+Shift+D`)**: gộp nhiều câu mỗi request để tiết kiệm quota, stream tiến độ & log xoay acc trực tiếp, hỗ trợ dừng an toàn và hoàn tác 1 lần bằng `Ctrl+Z`.
- **Trải nghiệm biên tập mượt mà**: danh sách ảo hóa ~200k dòng, 3 khung kéo thả resize linh hoạt, bộ nhớ dịch (TM), từ điển thuật ngữ bóng đá FM27, tìm & thay thế hàng loạt (`Ctrl+H`), xuất/nhập `.ltf` & JSON patch.

## Phím tắt

| Phím tắt | Chức năng |
| --- | --- |
| `Ctrl+K` | Tìm nhanh (theo Tất cả / Tiếng Việt / Tiếng Anh / Key ID / Ngữ cảnh) |
| `Ctrl+Enter` | Lưu dòng hiện tại & nhảy sang dòng tiếp theo |
| `Ctrl+D` | Dịch thông minh dòng hiện tại bằng AI |
| `Ctrl+Shift+D` | Mở Dịch hàng loạt bằng AI đa tài khoản |
| `Ctrl+H` | Tìm & Thay thế hàng loạt |
| `Ctrl+S` | Đóng gói & Lưu file `.ltc` |
| `Ctrl+Z` / `Ctrl+Y` | Hoàn tác / Làm lại |

## Phát triển & Build

Yêu cầu: **Node.js 22+**, **pnpm 10+**, **Rust (stable)** và **WebView2** (có sẵn trên Windows 10/11).

```bash
# Cài đặt dependencies
pnpm install

# Chạy chế độ phát triển
pnpm tauri dev

# Chạy bộ kiểm thử Rust (round-trip .ltc, 429 failover, chunk batch, token shield)
cd src-tauri && cargo test -- --nocapture

# Build file thực thi độc lập (.exe)
pnpm tauri build --no-bundle
```

File thực thi sau khi build nằm tại `src-tauri/target/release/fm27-translate-studio.exe`.
