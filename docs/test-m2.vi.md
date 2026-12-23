# Hướng dẫn kiểm tra M2 trên Windows — Méo Cam Studio

Tài liệu này giúp bạn kiểm tra mốc **M2 (TTS, căn chỉnh chữ theo âm thanh, timeline `words.json`, ghép `vo.wav` & trộn `mix.wav`)** trên máy Windows thật.

---

## Yêu cầu trước khi chạy

- Đã vượt qua **M0** và **M1** (máy đã có `pnpm`, `uv`, `ffmpeg`, `ffprobe`, venv `workers/tts` và `workers/asr`).
- (Tuỳ chọn) Nếu bạn muốn thử luôn bằng **giọng đọc trên máy của bạn**, hãy chuẩn bị đường dẫn tới 1 file `.wav` mẫu giọng (khuyến nghị 5–15 giây, rõ tiếng). Nếu không truyền, script sẽ tự dùng giọng preset mặc định của VieNeu-TTS.

---

## Các bước thực hiện

1. Mở **Windows PowerShell** và chuyển vào thư mục gốc dự án (ví dụ `D:\99. New tool`):

   ```powershell
   cd "D:\99. New tool"
   ```

2. Chạy script kiểm tra M2:

   - **Cách A (dùng giọng preset mặc định của VieNeu-TTS):**

     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\windows\m2-check.ps1"
     ```

   - **Cách B (tuỳ chọn — dùng giọng mẫu `.wav` có sẵn trên máy của bạn):**

     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\windows\m2-check.ps1" -RefAudio "D:\duong-dan\giong-cua-ban.wav"
     ```

3. Chờ script chạy xong (lần 1 sinh 5 câu + căn chỉnh bằng `faster-whisper`, lần 2 sửa đúng 1 câu `l2` để kiểm tra cache).
4. Mở nghe trực tiếp 2 file âm thanh kết quả:
   - `.tmp\m2-check\project\audio\vo.wav`
   - `.tmp\m2-check\project\audio\mix.wav`
5. Mở xem file báo cáo tổng hợp:
   - `docs\reports\m2.txt`

---

## Kết quả mong đợi

1. Bảng `SUMMARY TABLE` cuối file `docs\reports\m2.txt` đạt **4/4 PASS, 0 FAIL, 0 NOT RUN**:
   - `Setup: pnpm install` → `PASS`
   - `1. Typecheck & unit tests` → `PASS`
   - `2. Run 1: vo.wav + mix + words` → `PASS` (sinh đủ 5 câu `l1..l5`, `vo.wav` & `mix.wav` chuẩn `48000 Hz`, có `words.json`)
   - `3. Run 2: 1-line edit cache` → `PASS` (chỉ sinh lại duy nhất `l2`, 4 câu còn lại `l1, l3, l4, l5` dùng cache)
2. Khi nghe `.tmp\m2-check\project\audio\vo.wav` và `mix.wav`:
   - Nghe rõ tiếng Việt tự nhiên, không bị rè (clipping), không bị cắt mất phụ âm đầu/cuối câu, các câu có khoảng nghỉ ngắn tự nhiên (~0.3 giây).
   - **Tên & số đọc đúng:** năm `2026` được đọc thành *"hai nghìn không trăm hai mươi sáu"*, tên **"Méo Cam"** đọc đúng, còn câu `l2` sau khi sửa đã cập nhật thành *"tám giờ rưỡi"*.
   - Mở thử `.tmp\m2-check\project\audio\words.json`: phần phụ đề (`text`) vẫn giữ nguyên chữ hiển thị `"2026"` chứ không bị đổi thành chữ dài.

---

## Nếu có lỗi, cần gửi lại gì?

- Gửi nguyên file **`docs\reports\m2.txt`** vào khung chat.
- Ghi thêm nhận xét ngắn khi nghe `vo.wav` / `mix.wav` (ví dụ: đọc số/tên có rõ không, có câu nào bị nuốt chữ hoặc im lặng không).
- Khi mọi mục đạt và bạn nghe thấy ổn, nhắn xác nhận **duyệt M2** để chuyển sang **M3a (tạo nhân vật & bảng mặt nhân vật)**.
