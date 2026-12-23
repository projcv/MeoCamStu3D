# Hướng dẫn kiểm tra M5 trên Windows — Giao diện Web & Bàn dựng (Editing Bench)

Mục tiêu của M5: chạy toàn bộ quy trình làm video trên trình duyệt **không cần quay lại terminal** sau khi bật Studio, kiểm tra gõ tiếng Việt có dấu, phím tắt bàn dựng, chế độ nền tối (Dark mode), và xem duyệt ảnh chụp giao diện.

---

## Phần 1 — Chạy kiểm tra tự động (PowerShell)

1. Mở **PowerShell** tại thư mục gốc của repo (ví dụ `D:\99. New tool`).
2. Chạy lệnh:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/windows/m5-check.ps1
   ```
3. Kịch bản sẽ tự động:
   - Cài đặt/đồng bộ workspace (`pnpm install`) và đóng gói Web UI (`pnpm build`).
   - Chạy toàn bộ test Vitest (`pnpm test`), bao gồm kiểm tra bảo mật máy chủ cục bộ (chặn Host giả, chặn Origin chéo, chặn truy cập thư mục ngoài dự án, không lộ `GEMINI_API_KEY`).
   - Mở trình duyệt Playwright Chromium thật ở kích thước `1440×900` để chạy luồng E2E: mở trang trống → Tạo video mới → dán `video.md` → gõ tiếng Việt & lưu `Ctrl+S` → thử phím tắt `Space` / `→` / `Shift+→` → tạo giọng nói → bật Dark mode → chạy Kiểm tra hệ thống (`studio:doctor`) → chụp ảnh giao diện.
4. Kết quả lưu tại `docs/reports/m5.txt` và 4 ảnh chụp giao diện nằm trong `.tmp/m5-check/screenshots/`:
   - `m5-home-empty.png`
   - `m5-editor-light.png`
   - `m5-settings-dark.png`
   - `m5-editor-dark.png`

---

## Phần 2 — Tự tay kiểm tra quy trình đầy đủ trên trình duyệt

1. Khởi chạy Studio bằng 1 lệnh duy nhất (sau bước này không cần gõ thêm lệnh nào trong terminal):
   ```powershell
   pnpm studio:ui
   ```
2. Mở địa chỉ in ra trên màn hình (mặc định `http://127.0.0.1:4310`; nếu cổng bận, Studio tự tăng cổng và in địa chỉ mới).
3. Kiểm tra nhanh các mục sau trên trình duyệt:
   - **Tạo video mới:** Vào **Tạo mới** → bấm **Sao chép hướng dẫn** (hoặc bấm **Dùng ví dụ mẫu 30 giây**) → mở dự án trong **Bàn dựng**.
   - **Gõ tiếng Việt & kiểm tra lỗi trực tiếp:** Gõ vài từ tiếng Việt có dấu vào trình soạn thảo `video.md`, bấm `Ctrl+S` để lưu. Thử sửa sai một ID cảnh (ví dụ `bedrom`) để thấy dòng báo lỗi đỏ + nút **Sao chép lỗi**, rồi sửa lại cho đúng.
   - **Phím tắt bàn dựng:** Nhấn ra ngoài ô chữ rồi bấm `Space` (phát/tạm dừng), `←` / `→` (từng khung hình), `Shift+←` / `Shift+→` (nhảy theo cảnh) và kiểm tra khung xem trước 9:16 + thanh timeline bên dưới chạy khớp nhau.
   - **3 bước sản xuất không cần terminal:**
     - Bước **Kịch bản:** Bấm **Tạo giọng nói**, nghe thử câu thoại ngay trong bảng thoại.
     - Bước **Ảnh tĩnh:** Bấm **Tạo ảnh tĩnh** → xem lưới 9:16 → bấm phóng to, duyệt từng ảnh hoặc **Duyệt tất cả**.
     - Bước **Xuất video:** Bấm **Xuất video** → theo dõi tiến độ trực tiếp (khung hình, chunk, ETA, log) → thử **Hủy gọn** rồi **Chạy tiếp từ cache** → xem `out.mp4` ngay trong trình phát tích hợp.
   - **Chế độ tối (Dark mode) & Kiểm tra hệ thống:** Vào **Cài đặt** → chuyển **Sáng / Tối** (hoặc nút trên thanh trái) và bấm **Chạy kiểm tra hệ thống**.

---

## Gửi báo cáo duyệt M5

Sau khi kiểm tra xong, gửi lại:
1. Tệp `docs/reports/m5.txt`.
2. Nhận xét về giao diện (ảnh chụp / trải nghiệm dùng thực tế trên trình duyệt) để chốt M5 và chuyển sang **M6 (`stickman` skill)**.
