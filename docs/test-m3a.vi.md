# Hướng dẫn kiểm tra M3a trên Windows — Méo Cam Studio

Tài liệu này giúp bạn kiểm tra mốc **M3a (Hệ khung nhân vật 3D & Bảng duyệt gương mặt nhân vật — Character Sheet)** trên máy Windows thật.

---

## Các bước thực hiện

1. Mở **Windows PowerShell** và chuyển vào thư mục gốc dự án (ví dụ `D:\99. New tool`):

   ```powershell
   cd "D:\99. New tool"
   ```

2. Chạy script kiểm tra M3a:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\windows\m3a-check.ps1"
   ```

3. Mở xem trực tiếp 2 ảnh bảng duyệt nhân vật vừa xuất ra:
   - **Méo Cam (`meo`):** `.tmp\m3a-check\character-sheet-meo.png`
   - **Bạn Nhỏ (`ban` — nhân vật phụ ngẫu nhiên):** `.tmp\m3a-check\character-sheet-ban.png`

4. Mở xem báo cáo tổng hợp:
   - `docs\reports\m3a.txt`

---

## Kết quả mong đợi

1. Bảng `SUMMARY TABLE` cuối file `docs\reports\m3a.txt` đạt **3/3 PASS, 0 FAIL, 0 NOT RUN**:
   - `Setup: pnpm install` → `PASS`
   - `1. Typecheck & unit tests` → `PASS`
   - `2. Character sheets (meo & ban)` → `PASS` (đủ 2 ảnh, 15/15 ô góc × cảm xúc đạt kiểm tra hình học, 4/4 ô kiểm tra toàn thân/chớp mắt/khẩu hình nói đạt, render khớp deterministic)
2. Khi mở 2 ảnh `character-sheet-meo.png` và `character-sheet-ban.png`:
   - **Đủ 15 gương mặt** (3 góc cho phép: *Chính diện*, *Nghiêng trái 3/4*, *Nghiêng phải 3/4* × 5 cảm xúc: *Bình tĩnh*, *Vui vẻ*, *Ngạc nhiên*, *Hoảng hốt*, *Suy tư*).
   - **Mắt, mũi, miệng gắn chặt vào khối đầu** ở mọi góc máy — không bị trôi ra ngoài, không bị chìm vào đầu, không bị cắt mất tai/đỉnh đầu.
   - **Hàng kiểm tra phía dưới (4 ô):**
     - Ô 1 (*Toàn thân*): thấy rõ dáng nhân vật, áo/khăn, đuôi, 2 chân chạm mặt đất có bóng tiếp xúc.
     - Ô 2 (*Chớp mắt*): mí mắt đóng kín mượt, không lòi lòng trắng.
     - Ô 3 & 4 (*Khẩu hình nói chính diện & góc 3/4*): miệng mở rõ khoang miệng và lưỡi khi nói.

---

## Nếu cần chỉnh ngoại hình hoặc có lỗi, cần gửi lại gì?

- Gửi file **`docs\reports\m3a.txt`** vào khung chat.
- Nếu có ô cảm xúc/góc mặt nào bạn muốn chỉnh (ví dụ: mắt to/nhỏ hơn, màu áo, dáng tai, nét mặt *hoảng hốt* hay *suy tư* chưa ưng), cứ mô tả cụ thể — mình sẽ chỉnh lại ngay trước khi sang M3b.
- Khi cả 2 bảng nhân vật đều ổn, nhắn xác nhận **duyệt M3a** để chuyển sang **M3b (Dựng engine Playwright & 2 bối cảnh 3D hoàn chỉnh + xuất video MP4 30 giây)**.
