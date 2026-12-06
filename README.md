# FM27 Việt Hóa Studio

Công cụ biên tập và Việt hóa chuyên dụng cho **Football Manager 27** (đọc/ghi trực tiếp file nhị phân `.ltc`, đối chiếu bản gốc `.ltf` / `example.zip`), xây dựng trên **Tauri v2 + Rust + React 19 + TypeScript + Tailwind CSS v4** với giao diện tối giản **100% No-Border**.

![FM27 Việt Hóa Studio — Giao diện chính](docs/screenshots/main-workbench.png)

## Giao diện tính năng nổi bật

### Kho tài khoản AI đa luồng (Multi-Account AI Pool)
Quản lý nhiều tài khoản **Google Gemini CLI** tách phiên độc lập (`GEMINI_CLI_HOME`), nhiều **Gemini API Key**, **Codex CLI (`CODEX_HOME`)**, **Claude CLI (`CLAUDE_CONFIG_DIR`)** và kiểm tra kết nối trực tiếp từng hồ sơ.

![Kho tài khoản AI đa luồng](docs/screenshots/ai-pool-settings.png)

### Chuyển nhanh tài khoản 1 chạm & Dịch hàng loạt song song đa luồng

| Chuyển nhanh tài khoản AI (góc dưới phải) | Dịch hàng loạt song song (Parallel Workers) |
| :---: | :---: |
| ![Chuyển nhanh tài khoản AI](docs/screenshots/quick-switcher.png) | ![Dịch hàng loạt bằng AI đa tài khoản](docs/screenshots/batch-translate.png) |

### AI Tự Vá Lỗi Thẻ Biến & Command Palette (`Ctrl+Shift+P`)

| AI tự vá lỗi thẻ biến `[%...]` (Diff QA) | Command Palette tìm lệnh nhanh không dấu |
| :---: | :---: |
| ![AI tự vá lỗi thẻ biến](docs/screenshots/token-repair.png) | ![Command Palette](docs/screenshots/command-palette.png) |

## Tính năng chính

- **Đọc / Ghi `.ltc` chuẩn xác từng byte**: bảo toàn toàn bộ ~198.000 chuỗi, hỗ trợ sao lưu tự động `.bak` trước khi ghi đè (`backups_fm27_studio/`).
- **Kho tài khoản AI đa luồng & Dịch song song (Parallel Multi-Account Workers)**:
  - Hỗ trợ nhiều tài khoản **Google Gemini CLI** tách phiên độc lập (`GEMINI_CLI_HOME`), nhiều **Gemini API Key** (Google AI Studio), **ChatGPT Plus/Pro (Codex CLI / `CODEX_HOME`)**, **Claude CLI (`CLAUDE_CONFIG_DIR`)**, **OpenAI / Custom API**, và **Google Translate Free**.
  - Hỗ trợ **Tạo nhanh hàng loạt N hồ sơ Gemini CLI** hoặc **Dán nhiều Gemini API Key cùng lúc** ngay trong Cài đặt.
  - Chạy **1–4 luồng worker song song** khi Dịch hàng loạt (`Ctrl+Shift+D`), mỗi luồng dùng 1 tài khoản AI riêng, tự xoay vòng khi 429/Quota (cooldown 65s), tự tiêm thuật ngữ từ **Từ điển FM** vào prompt (**Glossary-Aware AI**), và gom kết quả thành 1 bước Undo (`Ctrl+Z`).
- **AI Tự Vá Lỗi Thẻ Biến (`[%...]`)**: quét và tự vá các dòng thiếu/dư/lỗi cú pháp thẻ biến FM27, đối chiếu QA tự động và hiển thị Diff Trước/Sau cho duyệt trước khi áp dụng.
- **AI Chuốt Văn 3 Sắc Thái + Cảnh Báo Tràn Khung UI FM27**:
  - Gợi ý nhanh 3 phiên bản (*Báo thể thao*, *Gọn nhẹ UI*, *Sát nghĩa gốc*) giữ nguyên thẻ biến.
  - Xem trước trực tiếp theo ngữ cảnh UI FM27 (*Nút bấm*, *Tiêu đề Tin tức*, *Hộp thư Inbox*) kèm thước đo tỷ lệ độ dài `VI / EN` cảnh báo tràn khung.
- **Trình Cập Nhật Bản Vá FM27 (3-Way Patch Merger)**: nạp `example.zip` / `.ltf` bản vá game mới (+ tùy chọn bản Việt hóa cộng đồng), tự phân loại *Key mới*, *EN đổi nghĩa*, *Tự gộp an toàn* và xử lý *Xung đột 3 chiều*.
- **Phân Nhóm Chủ Đề Game (Smart Topic Clusters)**: tự phân loại 198k chuỗi theo 7 nhóm (*Chuyển nhượng*, *Họp báo*, *Trận đấu & Chiến thuật*, *Đội hình & Trẻ*, *Giao diện UI*, *CLB & Giải đấu*).
- **Quét Bất Nhất Thuật Ngữ (Consistency Checker)**: phát hiện cụm tiếng Anh bị dịch thành nhiều kiểu khác nhau hoặc lệch Từ điển FM và thống nhất 1 chạm.
- **Command Palette (`Ctrl+Shift+P`), Chế độ Tập trung Zen (`Ctrl+\`) & Cỗ Máy Thời Gian Sao Lưu (`.bak`)**: gọi nhanh mọi lệnh hỗ trợ gõ không dấu, tập trung toàn màn hình khi dịch, xem diff & khôi phục bất kỳ bản `.bak` nào an toàn.

## Phím tắt

| Phím tắt | Chức năng |
| --- | --- |
| `Ctrl+Shift+P` | Mở Command Palette (lệnh nhanh hỗ trợ gõ tiếng Việt không dấu) |
| `Ctrl+\` | Bật / Tắt Chế độ Tập trung (Zen Focus Mode) |
| `Ctrl+K` | Tìm nhanh (theo Tất cả / Tiếng Việt / Tiếng Anh / Key ID / Ngữ cảnh) |
| `Ctrl+Enter` | Lưu dòng hiện tại & nhảy sang dòng tiếp theo |
| `Ctrl+D` | Dịch thông minh dòng hiện tại bằng AI (Glossary-Aware) |
| `Ctrl+Shift+D` | Mở Dịch hàng loạt Song song đa tài khoản |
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
