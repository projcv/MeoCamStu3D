# Hướng dẫn kiểm tra M6 trên Windows — Skill `stickman` (không sửa phần lõi)

Mục tiêu của M6: bổ sung hoàn chỉnh skill **`stickman`** (người que 2D giải thích bằng Canvas2D) **mà không thay đổi bất kỳ tệp nào trong lõi (`packages/*`, `apps/*`)**, đồng thời dựng ra video MP4 30 giây hoàn chỉnh với 3 bối cảnh (`whiteboard`, `notebook`, `street`), 2 nhân vật (`meo`, `ban`) và phụ đề tiếng Việt chuẩn dấu.

---

## Phần 1 — Chạy kiểm tra tự động (PowerShell)

1. Mở **PowerShell** tại thư mục gốc của repo (ví dụ `D:\99. New tool`).
2. Chạy lệnh:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/windows/m6-check.ps1
   ```
   *(Nếu muốn dùng giọng VieNeu riêng, thêm `-Voice "<id>"` hoặc `-RefAudio "<đường dẫn file wav>"`.)*
3. Kịch bản sẽ tự động kiểm tra 4 mục:
   - **Mục 1:** Xác nhận `git status --short packages apps` trống (phần lõi không đổi).
   - **Mục 2:** Chạy `pnpm typecheck` và `pnpm test` (gồm bộ kiểm tra khám phá skill `stickman`, kiểm tra Section 7 trên toàn bộ cảnh và tính tất định).
   - **Mục 3:** Kiểm tra `studio:validate` trên kịch bản mẫu `skills/stickman/examples/vi-sao-troi-xanh-30s.md` và xuất hướng dẫn `.tmp/m6-check/guide-stickman.md`.
   - **Mục 4:** Chạy trọn luồng `studio:build` (VieNeu-TTS + faster-whisper + Playwright Canvas2D + FFmpeg) để tạo ảnh tĩnh `.tmp/m6-check/project/stills/` và video `.tmp/m6-check/project/out.mp4`.
4. Kết quả ghi tại `docs/reports/m6.txt`.

---

## Phần 2 — Kiểm tra nhanh trên giao diện Web UI (tùy chọn)

1. Chạy `pnpm studio:ui` và mở trình duyệt tại `http://127.0.0.1:4310`.
2. Vào **Kỹ năng** → xác nhận thấy cả `cartoon-3d` và **`stickman` (Người que giải thích)** đều ở trạng thái **Sẵn sàng**.
3. Vào **Tạo mới** → chọn skill **`Người que giải thích (Stickman 2D)`** → bấm **Dùng ví dụ mẫu 30 giây** để xem trước trực tiếp nhân vật người que Méo Cam & Bạn Nhỏ trên khung xem trước 9:16.

---

## Gửi báo cáo duyệt M6

Sau khi xem video `.tmp/m6-check/project/out.mp4` và ảnh trong `.tmp/m6-check/project/stills/`, gửi lại:
1. Tệp `docs/reports/m6.txt`.
2. Nhận xét trực quan về tạo hình người que, bảng minh họa, biểu cảm và phụ đề để chốt M6 và chuyển sang **M7 (chế độ Gemini tùy chọn)**.
