# Hướng dẫn kiểm thử Mốc M7 trên Windows (Chế độ Gemini tùy chọn)

Mốc **M7** bổ sung chế độ **Gemini tùy chọn** giúp tạo kịch bản `video.md` hợp lệ từ 1 dòng ý tưởng (kèm tự sửa tối đa 2 vòng theo đúng danh mục skill, lưu bộ nhớ đệm `.cache/llm/`, và chống quá tải 429). Chế độ **không cần API key** (Sao chép hướng dẫn) vẫn hoạt động nguyên vẹn.

---

## Bước 1. Cấu hình khóa Gemini (tùy chọn, không commit lên git)

1. Mở PowerShell tại thư mục dự án (ví dụ `D:\99. New tool`).
2. Sao chép file mẫu thành `.env` (file `.env` đã nằm trong `.gitignore`):

```powershell
Copy-Item .env.example .env
notepad .env
```

3. Điền khóa API của bạn vào dòng `GEMINI_API_KEY=` (giữ nguyên `GEMINI_MODEL_MAIN=gemini-helium` hoặc đổi tên model bạn muốn dùng), rồi lưu lại.

> **Lưu ý gói miễn phí (Mục 13):** Hạn mức gói miễn phí tính theo dự án AI Studio và nội dung gửi qua gói miễn phí có thể được dùng để cải thiện dịch vụ — không gửi thông tin riêng tư.

---

## Bước 2. Chạy bộ kiểm thử tự động M7

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows/m7-check.ps1
```

Script sẽ tự động:
1. Cài gói mới nếu thiếu (`@google/genai`), build Web UI, kiểm tra TypeScript và chạy toàn bộ Vitest (bao gồm bài test 5 ý tưởng, vòng sửa lỗi, cache và route `/api/gemini/generate`).
2. Kiểm tra sự hiện diện của `GEMINI_API_KEY` (tuyệt đối không in khóa ra màn hình hay file báo cáo).
3. Chạy **5 ý tưởng tiếng Việt thật** qua Gemini (`pnpm studio:idea --batch-test`) để xác nhận cả **5/5** đều ra dự án hợp lệ trong tối đa **2 vòng sửa**, sau đó chạy lại để xác nhận **cache hit 5/5** (tốn 0 quota).
4. Chạy trọn luồng **Ý tưởng -> Video MP4 hoàn chỉnh** (`stickman` mặc định, hoặc truyền `-Skill cartoon-3d`) kèm VieNeu-TTS, faster-whisper, render Playwright và kiểm định FFprobe.
5. Ghi toàn bộ báo cáo vào `docs/reports/m7.txt`.

---

## Bước 3. Kiểm tra nhanh trên giao diện Web (không bắt buộc nhưng khuyến nghị)

```powershell
pnpm studio:ui --open
```

1. Vào mục **Tạo mới** → thấy khung **Tùy chọn: Tạo kịch bản từ 1 dòng ý tưởng (Gemini)** hiển thị model đang dùng (`gemini-helium`).
2. Nhập 1 ý tưởng bất kỳ (ví dụ: *"Vì sao mèo hay giấu đồ chơi dưới gầm giường?"*) rồi bấm **Tạo kịch bản từ ý tưởng**.
3. Kịch bản sẽ tự đổ vào ô `video.md`, hiện trạng thái **Hợp lệ — sẵn sàng dựng video**, sau đó bấm **Mở trong bàn dựng** để dựng video như bình thường.

---

## Kết quả mong đợi

- Trong `docs/reports/m7.txt`: **4/4 PASS, 0 FAIL, 0 NOT RUN** (khi đã điền `GEMINI_API_KEY`).
- Mở xem file `.tmp/m7-check/project/out.mp4`: hình ảnh, giọng đọc VieNeu và phụ đề khớp nhau, không che mặt nhân vật (kể cả dấu `?` của `ban` ở `stickman` đã được đẩy cao thoát hoàn toàn khỏi tai thỏ).

---

## Cần gửi lại gì sau khi chạy?

- Gửi file `docs/reports/m7.txt` (không chứa API key).
- Nếu có bước FAIL, kèm thêm ảnh chụp hoặc đoạn log lỗi ngay bên dưới bước đó.
- Khi mọi thứ đạt, xác nhận duyệt **M7** để chuyển sang mốc cuối **M8** (`Remotion` + skill `motion-graphic`).
