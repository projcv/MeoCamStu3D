# Hướng dẫn kiểm tra M1 trên Windows — Méo Cam Studio

Mục tiêu của M1 là xác nhận toàn bộ schema (Zod + JSON Schema), trình phân tích `video.md`, lệnh `pnpm studio:validate` và lệnh xuất hướng dẫn viết kịch bản `pnpm studio:guide` hoạt động chính xác trên máy Windows của bạn (đồng thời nâng `av==18.1.1` không bị yank cho `workers/asr`).

## Các bước kiểm tra

1. Mở **Windows PowerShell** và chuyển vào thư mục dự án:
   ```powershell
   cd "D:\99. New tool"
   ```
2. Chạy script kiểm tra tự động của M1:
   ```powershell
   powershell -ExecutionPolicy Bypass -File ".\scripts\windows\m1-check.ps1"
   ```
3. Mở file báo cáo `docs\reports\m1.txt` để xem bảng tổng kết `PASS / FAIL / NOT RUN`.
4. Mở file hướng dẫn vừa xuất ra tại `.tmp\m1-check\guide-cartoon-3d.md` bằng trình soạn thảo (VS Code / Notepad) để đọc thử và kiểm tra:
   - Đầy đủ hướng dẫn vai trò ("CHỈ trả về đúng nội dung file `video.md`"), ngữ pháp, quy tắc nội dung, phong cách kênh **Méo Cam Studio**, danh mục ID hợp lệ từ `catalog.json`, ví dụ mẫu, và dòng cuối là `Ý tưởng của video: `.
5. *(Tuỳ chọn)* Bạn có thể chạy tay từng lệnh để xem trực tiếp:
   ```powershell
   pnpm studio:validate "skills\cartoon-3d\examples\meo-di-hoc-muon.md"
   pnpm studio:validate "skills\cartoon-3d\examples\broken-sample.md" --copy-errors
   pnpm studio:guide cartoon-3d --channel meo-cam
   ```

## Kết quả mong đợi

- Tất cả các mục trong bảng cuối file `docs\reports\m1.txt` đều **`PASS`** (`FAIL=0`, `NOT RUN=0`):
  1. `Setup: pnpm install` và `Setup: workers/asr av 18.1.1` đều `PASS` (không còn cảnh báo `yanked` từ `av`).
  2. `Typecheck & unit tests` đạt `PASS` (toàn bộ test M0 + M1 đều xanh).
  3. `skills\cartoon-3d\examples\meo-di-hoc-muon.md` trả về `Status : VALID` với `0` lỗi.
  4. `skills\cartoon-3d\examples\broken-sample.md` trả về `Status : INVALID` và liệt kê cùng lúc toàn bộ lỗi kèm đúng số dòng (`Line 6`, `Line 12`, `Line 13`, `Line 14`, `Line 15`, `Line 17`, `Line 21`, `Line 23`, `Line 25`) cùng gợi ý ID gần nhất.
  5. File `.tmp\m1-check\guide-cartoon-3d.md` mở lên đọc tự nhiên bằng tiếng Việt, không lỗi font/dấu.

## Cần gửi lại gì cho agent sau khi chạy?

- **Nếu tất cả PASS:** Gửi lại file `docs\reports\m1.txt` (cùng xác nhận bạn đã mở đọc thử `.tmp\m1-check\guide-cartoon-3d.md` thấy ổn) và xác nhận duyệt **M1** để mình chuyển sang **M2** (TTS, alignment, timeline, audio mix).
- **Nếu có mục FAIL:** Gửi toàn bộ nội dung file `docs\reports\m1.txt` để mình sửa dứt điểm kèm regression test rồi báo bạn chạy lại.
