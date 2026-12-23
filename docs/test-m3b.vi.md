# Hướng dẫn kiểm tra Milestone M3b (+ xác nhận sửa lỗi hình ảnh M3a) trên Windows

## Mục tiêu kiểm tra
1. Xác nhận 2 lỗi hình ảnh bạn báo ở M3a đã hết hoàn toàn và nhân vật khớp phong cách ảnh mẫu (2D vẽ mượt trên đầu 3D, mũ beanie tai mèo cam, áo sọc cam, bóng đèn ý tưởng khi suy tư):
   - Ô **Chớp mắt kín (`blink = 1.0`)** nhắm mắt sạch, không xuyên mí hay lòi mảng màu.
   - Góc **Nghiêng trái / phải 3/4** mắt áp sát bề mặt đầu, không còn bị lồi ra ngoài.
2. Xác nhận **Milestone M3b**: dựng hoàn chỉnh video MP4 ~30 giây (`1080×1920`, `30 fps`) gồm **2 nhân vật** (`meo`, `ban`), **2 bối cảnh** (`bedroom` trong nhà & `street` ngoài trời nhiều lớp), **3 góc máy** (`wide`, `medium`, `closeup`), **phụ đề tiếng Việt 2 dòng highlight theo từng từ**, chạy chunk 300 khung hình, khớp âm thanh (lệch `<= 1` khung hình) và render lặp lại cùng 1 khung hình cho kết quả giống hệt nhau.

---

## Các bước chạy (mở PowerShell tại thư mục gốc dự án)

1. Chạy script kiểm tra tự động:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\windows\m3b-check.ps1"
   ```
   *(Tùy chọn — nếu muốn thử bằng giọng mẫu WAV trên máy bạn ngay lúc này, thêm `-RefAudio "D:\duong-dan\giong-cua-ban.wav"`.)*

2. Chờ script chạy xong (ước tính ~1,5–3 phút trên máy i5-13420H + Intel UHD để tạo thoại VieNeu, căn chữ faster-whisper, chụp ~900 khung hình 1080×1920 theo từng chunk 300 khung và ghép MP4).

3. Mở xem trực tiếp 3 nhóm sản phẩm mà script vừa tạo:
   - **Bảng duyệt nhân vật đã sửa lỗi:**
     - `.tmp\m3b-check\charsheets\character-sheet-meo.png`
     - `.tmp\m3b-check\charsheets\character-sheet-ban.png`
   - **Ảnh tĩnh từng cảnh:** thư mục `.tmp\m3b-check\project\stills\` (`shot-s1.png` .. `shot-s7.png`).
   - **Video 30 giây hoàn chỉnh:** `.tmp\m3b-check\project\out.mp4`.

---

## Tiêu chí đạt (mắt nhìn + số đo)
- Bảng tổng kết cuối báo cáo `docs\reports\m3b.txt` đạt **4/4 PASS, 0 FAIL, 0 NOT RUN**.
- Trong 2 ảnh bảng nhân vật mới:
  - Ô **Chớp mắt kín** vẽ nét nhắm sạch, không còn vệt da xuyên mí.
  - Góc **Nghiêng 3/4** mắt phẳng theo đầu, không lồi; trạng thái **Suy tư** có bóng đèn ý tưởng trên đỉnh mũ.
- Khi xem `.tmp\m3b-check\project\out.mp4`:
  - Nghe rõ giọng tiếng Việt, khẩu hình miệng mấp máy theo thoại, tiếng khớp hình.
  - Thấy đủ 2 nhân vật (Méo Cam & Bạn Nhỏ), 2 bối cảnh (`bedroom` có giường/bàn/cửa sổ/kệ sách và `street` ngoài trời thoáng có trời/mây/đồi/cổng trường/ghế đá — không bị đóng hộp tường), 3 góc máy (`wide`, `medium`, `closeup`).
  - Phụ đề tiếng Việt hiển thị đúng dấu (font *Be Vietnam Pro*), tối đa 2 dòng, tô sáng từ đang đọc và **không che mặt nhân vật**.

---

## Gửi lại để chốt M3b
Gửi file `docs\reports\m3b.txt` kèm nhận xét của bạn sau khi xem 2 ảnh nhân vật mới và video `out.mp4` (nếu có chi tiết hình ảnh nào muốn chỉnh thêm cứ báo rõ để mình xử lý trước khi sang M4).
