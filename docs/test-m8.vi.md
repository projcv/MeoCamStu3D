# Hướng dẫn kiểm tra M8 trên máy Windows (Remotion + `motion-graphic`)

Mục tiêu của **M8** (mốc cuối cùng trong `PLAN.md`):
- Cùng một định dạng kịch bản `video.md` của Méo Cam Studio (không đổi format) xuất ra video MP4 biểu đồ chuyển động qua **Remotion** (`engine: "remotion"`), chạy hoàn toàn **offline, không cần API key**.
- Tự động dùng lại Chromium của Playwright có sẵn trên máy Windows, hỗ trợ chia chunk + tiếp tục khi gián đoạn + kiểm tra determinism + QA FFmpeg/ffprobe.

## 1. Chạy kiểm tra tự động M8 (1 lệnh)

Mở PowerShell tại thư mục gốc của repo rồi chạy:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows\m8-check.ps1
```

Script sẽ tự động:
1. Cài gói Remotion mới nếu thiếu (`pnpm install`), chạy `pnpm build` và toàn bộ bộ test `pnpm test` (bao gồm bài test bundle thật bằng `@remotion/bundler`).
2. Kiểm tra hợp lệ file kịch bản mẫu 30 giây `skills/motion-graphic/examples/ngu-du-giac-bieu-do-30s.md` và xuất hướng dẫn viết kịch bản `guide-motion-graphic.md`.
3. Dựng trọn bộ video biểu đồ 9:16 bằng **Remotion + VieNeu-TTS + faster-whisper + FFmpeg** qua đúng lệnh `pnpm studio:build`, sinh ảnh duyệt từng cảnh (`stills/shot-*.png`) và file thành phẩm `.tmp\m8-check\project\out.mp4`.
4. Lưu báo cáo tổng hợp tại `docs\reports\m8.txt`.

## 2. Kiểm tra nhanh bằng mắt

1. Mở file `.tmp\m8-check\project\out.mp4` để xem 5 cảnh biểu đồ chuyển động:
   - **Cảnh 1 (`kpi_card`)**: thẻ chỉ số `+35%` chạy đếm số mượt kèm huy hiệu Méo Cam.
   - **Cảnh 2 (`bar_chart`)**: biểu đồ cột 5h–8h với cột nổi bật `86%`.
   - **Cảnh 3 (`line_chart`)**: biểu đồ đường tăng dần 5 ngày từ `55%` lên `92%`.
   - **Cảnh 4 (`donut_chart`)**: biểu đồ tròn tỷ lệ `65%` phục hồi trí nhớ sâu.
   - **Cảnh 5 (`comparison_split`)**: bảng so sánh 2 cột Đỏ / Xanh kèm phụ đề tiếng Việt **Be Vietnam Pro** tô sáng từng từ khớp giọng đọc.
2. (Tuỳ chọn) Mở giao diện studio `pnpm studio:ui`, vào mục **Tạo video mới** -> chọn mẫu **Đồ họa chuyển động & Biểu đồ (Remotion)** để kiểm tra xem trước 9:16 ngay trên Editing Bench.

## 3. Gửi kết quả nghiệm thu

Gửi file `docs\reports\m8.txt` (và góp ý giao diện/biểu đồ nếu có) để chốt hoàn thiện dự án **Méo Cam Studio**.
