# FM27 Việt Hóa Studio

Công cụ biên tập và Việt hóa chuyên dụng cho **Football Manager 27** (đọc/ghi trực tiếp file nhị phân `.ltc`, đối chiếu bản gốc `.ltf` / `example.zip`), xây dựng trên **Tauri v2 + Rust + React 19 + TypeScript + Tailwind CSS v4** với kiến trúc **Workspace Pages** (thanh **Activity Rail** trái + **6 trang làm việc toàn màn hình**) và giao diện tối giản **100% No-Border**.

![FM27 Việt Hóa Studio — Không gian Biên tập v3.0](docs/screenshots/main-workbench.png)

## Giao diện các trang làm việc (v3.0)

### Trang Dịch hàng loạt AI & Duyệt/Sửa trực tiếp (`Alt+2` / `Ctrl+Shift+D`)
Màn hình 2 cột toàn màn hình: cột trái điều khiển **1–4 luồng AI song song** (theo dõi trực tiếp từng luồng, tự xoay vòng khi gặp 429/Quota); cột phải là **bảng duyệt & chỉnh sửa trực tiếp** cho phép sửa tay từng câu, nhấp thẻ biến `[%...]` để chèn nhanh, kiểm tra QA tức thì, dịch lại riêng từng dòng, giữ nguyên tiến trình chạy nền khi chuyển trang khác và áp dụng 1 chạm có hỗ trợ `Ctrl+Z`.

![Dịch hàng loạt AI & Duyệt/Sửa trực tiếp](docs/screenshots/batch-translate.png)

### Trang Kho tài khoản AI đa luồng & Cài đặt (`Alt+6`)
Quản lý nhiều tài khoản **Google Gemini CLI** tách phiên độc lập (`GEMINI_CLI_HOME`), nhiều **Gemini API Key**, **Codex CLI (`CODEX_HOME`)**, **Claude CLI (`CLAUDE_CONFIG_DIR`)**, thêm hàng loạt N hồ sơ và kiểm tra kết nối trực tiếp từng tài khoản.

![Kho tài khoản AI đa luồng](docs/screenshots/ai-pool-settings.png)

### Trang Kiểm tra QA & Vá thẻ biến (`Alt+3`) · Chuyển nhanh AI · Command Palette (`Ctrl+Shift+P`)

| Trang QA Studio — AI tự vá lỗi thẻ biến `[%...]` | Chuyển nhanh tài khoản AI (góc dưới phải) |
| :---: | :---: |
| ![AI tự vá lỗi thẻ biến](docs/screenshots/token-repair.png) | ![Chuyển nhanh tài khoản AI](docs/screenshots/quick-switcher.png) |

![Command Palette](docs/screenshots/command-palette.png)

## Kiến trúc 6 Trang Làm Việc (Activity Rail)

Thay vì chồng nhiều hộp thoại nhỏ, toàn bộ tác vụ chuyên sâu được tổ chức thành **6 trang toàn màn hình** trên thanh **Activity Rail** bên trái (chỉ giữ lại 3 hộp thoại gọn: `Command Palette`, `Tìm & Thay thế hàng loạt`, và `Cảnh báo chưa lưu`):

1. **`Alt+1` · Biên tập (Editor)**: Không gian 3 cột (*Bộ lọc & Chủ đề* · *Danh sách chuỗi ảo hóa 198k dòng* · *Trình biên tập + AI Chuốt 3 sắc thái + Xem trước ngữ cảnh UI FM27*), hỗ trợ **Chế độ Tập trung Zen (`Ctrl+\`)**.
2. **`Alt+2` · Dịch hàng loạt AI (Batch Studio)**: Dịch song song 1–4 tài khoản, đổ bản nháp theo thời gian thực để rà soát/chỉnh tay từng câu, kiểm tra thẻ biến tức thì, rồi áp dụng 1 chạm vào `.ltc` (tiến trình chạy nền vẫn tiếp tục khi bạn chuyển sang trang khác).
3. **`Alt+3` · Kiểm tra QA & Vá biến**: Gồm 2 tab tích hợp — **AI Tự Vá Lỗi Thẻ Biến `[%...]`** (so sánh Diff Trước/Sau) và **Quét Bất Nhất Thuật Ngữ** (thống nhất 1 chạm theo Từ điển FM).
4. **`Alt+4` · Bản vá & Sao lưu**: Gồm 2 tab tích hợp — **Cập nhật bản vá FM27 (3-Way Patch Merger)** và **Cỗ máy thời gian sao lưu (`.bak` Diff & Khôi phục)**.
5. **`Alt+5` · Từ điển thuật ngữ FM**: Quản lý kho thuật ngữ chuẩn bóng đá (tự động tiêm vào prompt AI khi dịch đơn & dịch hàng loạt), hỗ trợ nhập/xuất JSON.
6. **`Alt+6` · Tài khoản AI & Cài đặt**: Cấu hình sao lưu tự động, tùy chỉnh prompt FM27, quản lý kho nhiều tài khoản AI xoay vòng và kiểm thử kết nối trực tiếp.

## Tính năng cốt lõi

- **Đọc / Ghi `.ltc` chuẩn xác từng byte**: bảo toàn toàn bộ ~198.000 chuỗi, hỗ trợ sao lưu tự động `.bak` trước khi ghi đè (`backups_fm27_studio/`).
- **Kho tài khoản AI đa luồng & Dịch song song (Parallel Multi-Account Workers)**:
  - Hỗ trợ nhiều tài khoản **Google Gemini CLI** tách phiên độc lập (`GEMINI_CLI_HOME`), nhiều **Gemini API Key** (Google AI Studio), **ChatGPT Plus/Pro (Codex CLI / `CODEX_HOME`)**, **Claude CLI (`CLAUDE_CONFIG_DIR`)**, **OpenAI / Custom API**, và **Google Translate Free**.
  - Hỗ trợ **Tạo nhanh hàng loạt N hồ sơ Gemini CLI** hoặc **Dán nhiều Gemini API Key cùng lúc** ngay trong Cài đặt.
  - Tự xoay vòng khi gặp 429/Quota (cooldown 65s), tự tiêm thuật ngữ từ **Từ điển FM** (**Glossary-Aware AI**), và gom mọi thay đổi thành 1 bước Undo (`Ctrl+Z`).
- **AI Chuốt Văn 3 Sắc Thái + Cảnh Báo Tràn Khung UI FM27**:
  - Gợi ý nhanh 3 phiên bản (*Báo thể thao*, *Gọn nhẹ UI*, *Sát nghĩa gốc*) giữ nguyên thẻ biến.
  - Xem trước trực tiếp theo ngữ cảnh UI FM27 (*Nút bấm*, *Tiêu đề Tin tức*, *Hộp thư Inbox*) kèm thước đo tỷ lệ độ dài `VI / EN`.
- **Phân Nhóm Chủ Đề Game (Smart Topic Clusters)**: tự phân loại 198k chuỗi theo 7 nhóm (*Chuyển nhượng*, *Họp báo*, *Trận đấu & Chiến thuật*, *Đội hình & Trẻ*, *Giao diện UI*, *CLB & Giải đấu*).
- **Chế độ Sáng / Tối (Dark & Light Mode)** tối ưu độ tương phản, hoàn toàn không viền (`0` CSS border).

## Phím tắt

| Phím tắt | Chức năng |
| --- | --- |
| `Alt+1` .. `Alt+6` | Chuyển nhanh giữa 6 trang làm việc (Biên tập, Dịch hàng loạt, QA, Bản vá & Sao lưu, Từ điển, Cài đặt) |
| `Ctrl+Shift+P` | Mở Command Palette (hỗ trợ gõ tiếng Việt không dấu) |
| `Ctrl+\` | Bật / Tắt Chế độ Tập trung (Zen Focus Mode) trên trang Biên tập |
| `Ctrl+K` | Quay về Biên tập & tìm nhanh (Tất cả / Tiếng Việt / Tiếng Anh / Key ID / Ngữ cảnh) |
| `Ctrl+Enter` | Lưu dòng hiện tại & nhảy sang dòng tiếp theo |
| `Ctrl+D` | Dịch thông minh dòng hiện tại bằng AI (Glossary-Aware) |
| `Ctrl+Shift+D` | Mở trang Dịch hàng loạt AI & Duyệt/Sửa trực tiếp |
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
