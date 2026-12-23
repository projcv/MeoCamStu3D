# Hướng dẫn kiểm tra M0 trên Windows — Méo Cam Studio

Mục tiêu của M0 là xác nhận máy Windows của bạn (Node 25, `uv`, Python 3.12, VieNeu-TTS v3 Turbo, faster-whisper `medium`, Playwright Chromium + WebGL trên Intel UHD, FFmpeg/ffprobe) hoạt động đầy đủ và đo tốc độ thực tế để ghi vào `docs/progress.md`.

## Điều kiện trước khi chạy

1. Đảm bảo đã cài `pnpm` (vì Node 25 không đi kèm `corepack`):
   ```powershell
   npm i -g pnpm@12.30.1
   ```
2. Đảm bảo đã có `uv` và `ffmpeg`/`ffprobe` trong `PATH`. Nếu chưa có `ffmpeg`, có thể cài nhanh bằng:
   ```powershell
   winget install --id=Gyan.FFmpeg -e
   ```
   *(Sau khi cài `winget`, đóng mở lại cửa sổ PowerShell để nhận `PATH` mới.)*

## Các bước kiểm tra

1. Mở **Windows PowerShell** (Windows PowerShell 5.1 mặc định đều chạy được).
2. Di chuyển vào thư mục chứa dự án (kể cả đường dẫn có khoảng trắng hoặc tiếng Việt):
   ```powershell
   cd "C:\duong dan\toi\meocam-studio"
   ```
3. Chạy script kiểm tra tự động của M0:
   ```powershell
   powershell -ExecutionPolicy Bypass -File ".\scripts\windows\m0-check.ps1"
   ```
   *(Tuỳ chọn: nếu bạn muốn thử ngay bằng file giọng mẫu WAV có sẵn trên máy thay vì giọng preset của VieNeu, thêm tham số `-RefAudio`:)*
   ```powershell
   powershell -ExecutionPolicy Bypass -File ".\scripts\windows\m0-check.ps1" -RefAudio "C:\duong dan\giong-mau.wav"
   ```
   *Lưu ý: Lần chạy đầu tiên sẽ tải model VieNeu v3 Turbo, model faster-whisper `medium` (lưu vào `models/faster-whisper/`) và Playwright Chromium, nên có thể mất vài phút tuỳ tốc độ mạng.*
4. Khi script chạy xong, kiểm tra 4 kết quả thực tế sau:
   - Mở file báo cáo `docs\reports\m0.txt` và xem bảng tổng kết `PASS / FAIL / NOT RUN` ở cuối file.
   - Nghe thử file giọng đọc vừa tạo: `.tmp\m0-spike\tts-spike.wav` và xem danh sách giọng preset trong `.tmp\m0-spike\preset-voices.json`.
   - Mở `.tmp\m0-spike\asr-words.json` để xem timestamp từng từ tiếng Việt do `faster-whisper` tách ra.
   - Phát thử file video `.tmp\m0-spike\thư mục kiểm tra\out-spike.mp4` (kiểm tra hình 9:16 mượt, có âm thanh khớp, không bị màn hình đen).

## Kết quả mong đợi

- Tất cả các dòng trong bảng tổng kết cuối file `docs\reports\m0.txt` đều là **`PASS`**:
  1. `studio:doctor` hiển thị đúng CPU, RAM, GPU Intel UHD, dung lượng đĩa trống và phiên bản đầy đủ các công cụ.
  2. `Typecheck & unit tests` đạt `PASS`.
  3. `VieNeu-TTS spike` tạo được `tts-spike.wav` rõ tiếng, không im lặng/vỡ tiếng, ghi nhận `elapsedSec` và `realTimeFactor`, đồng thời xuất `preset-voices.json`.
  4. `faster-whisper spike` xuất được `asr-words.json` có danh sách từ cùng mốc thời gian `start`/`end`.
  5. `WebGL capture spike` ghi nhận được `glRenderer` (cho biết có dùng GPU Intel UHD hay SwiftShader), `pureRenderFps`, `captureFps`, và `deterministicFrameCheck.match = true`.
  6. `FFmpeg + ffprobe spike` tạo được `out-spike.mp4` chuẩn `1080x1920`, `30 fps`, `h264`/`yuv420p`, `aac`/`48000 Hz`, lệch hình–tiếng `<= 1 frame`.
- Hai file `workers\tts\uv.lock` và `workers\asr\uv.lock` được tạo tự động bởi `uv sync` (nhớ commit cùng repo khi bạn đưa lên git).

## Cần gửi lại gì cho agent sau khi chạy?

- **Nếu tất cả PASS:** Gửi lại nội dung file `docs\reports\m0.txt` (hoặc dán phần thông số `studio:doctor`, tốc độ TTS, tốc độ ASR, `glRenderer`, `captureFps`, và xác nhận video phát tốt) để mình cập nhật số đo vào `docs\progress.md` và chốt M0 trước khi sang M1.
- **Nếu có mục FAIL:** Gửi toàn bộ nội dung file `docs\reports\m0.txt`. Đặc biệt chú ý nếu:
  - Một package nào báo lỗi trên Node 25 (mình sẽ ghi đề xuất vào `docs/decisions.md` theo Mục 3).
  - `uv sync` báo lỗi với Python 3.12 cho `vieneu==3.7.1` hoặc `faster-whisper==1.2.1` (mình sẽ kiểm tra phương án chuyển sang Python 3.11 và ghi rõ lý do theo Mục 3).
