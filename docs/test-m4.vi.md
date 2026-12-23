# Hướng dẫn kiểm thử Milestone M4 trên Windows

Tài liệu này kiểm chứng **Milestone M4** (CLI hoàn chỉnh đầu-cuối có cơ chế khóa dự án, tự hồi phục sau khi tắt ngang giữa chừng, hủy gọn bằng `Ctrl+C`, chạy **không cần API key**, và kiểm thử hướng dẫn viết kịch bản với chat AI ngoài).

---

## 1. Chạy bộ kiểm thử tự động M4 (không dùng API key)

1. Mở **Windows PowerShell** tại thư mục repo (ví dụ `D:\99. New tool`).
2. Chạy lệnh:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\windows\m4-check.ps1"
```

*(Script tự động xóa biến `GEMINI_API_KEY` trong phiên chạy để chứng minh toàn bộ quy trình hoạt động 100% không cần API key. Nếu muốn chọn giọng VieNeu cụ thể, có thể thêm `-Voice "ten-giong"` hoặc `-RefAudio "duong-dan.wav"`.)*

3. Script sẽ chạy lần lượt 4 bước kiểm tra:
   - **Bước 1:** `pnpm typecheck` & `pnpm test` (kiểm tra lock dự án, hồi phục `interrupted`, hủy gọn `AbortSignal`, chạy lại lấy cache, và vòng sửa lỗi hướng dẫn `<= 2` lượt).
   - **Bước 2:** Xuất file hướng dẫn `.tmp\m4-check\guide-cartoon-3d.md` (có đủ giọng `meo`, `ban`, `narrator`) và kiểm tra `pnpm studio:validate ... --copy-errors`.
   - **Bước 3:** Chạy `pnpm studio:build` trên kịch bản 30 giây (`--chunk-size 150`), đợi hoàn tất chunk 0 rồi **tắt ngang tiến trình ngay giữa lúc đang render**, sau đó chạy `pnpm studio:status` xác nhận trạng thái chuyển sang `interrupted` và còn chunk có thể chạy tiếp.
   - **Bước 4:** Chạy lại `pnpm studio:build` trên đúng thư mục đó -> xác nhận **0 câu thoại bị tổng hợp lại** (`synthesizedLines=0`), **tái sử dụng chunk đã render** (`chunksReused >= 1`), ghép xong `.tmp\m4-check\project\out.mp4` đạt Video QA + Section 7 QA trên GPU Intel UHD.

4. Kết quả chi tiết được lưu tự động vào:
   - `docs\reports\m4.txt`

---

## 2. Kiểm tra thủ công bổ sung (khuyến nghị)

### A. Kiểm tra hủy gọn bằng `Ctrl+C` hoặc đóng cửa sổ giữa chừng
1. Chạy thử một lệnh dựng đầy đủ:
   ```powershell
   pnpm studio:build skills/cartoon-3d/examples/meo-va-ban-30s.md --project-dir .tmp/m4-manual --chunk-size 150
   ```
2. Đợi màn hình báo xong chunk 1/5 rồi nhấn `Ctrl+C` (hoặc bấm nút X đóng cửa sổ PowerShell).
3. Chạy lại đúng lệnh trên -> kiểm tra thấy log báo tái sử dụng 100% âm thanh và chunk cũ, rồi xuất ra `.tmp\m4-manual\out.mp4` phát mượt, khớp tiếng.

### B. Thử hướng dẫn với Chat AI ngoài (không cần API key)
1. Mở file `.tmp\m4-check\guide-cartoon-3d.md`, dán toàn bộ vào **ChatGPT / Claude / Gemini web** và thêm 1 câu ý tưởng ngắn ở dòng cuối `Ý tưởng của video: ...`.
2. Lưu kết quả thành `.tmp\m4-manual\ai-video.md` rồi kiểm tra:
   ```powershell
   pnpm studio:validate .tmp/m4-manual/ai-video.md --copy-errors
   ```
3. Nếu còn lỗi, copy đúng đoạn lỗi vừa in ra dán ngược lại cho chat AI sửa (mục tiêu: hợp lệ trong tối đa **1–2 lượt**). Sau đó dựng thành MP4:
   ```powershell
   pnpm studio:build .tmp/m4-manual/ai-video.md
   ```

---

## 3. Gửi kết quả để duyệt sang M5

Gửi lại file `docs\reports\m4.txt` (và ghi chú nếu bạn có chạy thử phần Chat AI ngoài). Khi mọi mục đều **PASS**, báo duyệt để mình bắt đầu **Milestone M5 (Giao diện Web Studio theo Section 11)**.
