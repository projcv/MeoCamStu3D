# Skill: Đồ họa chuyển động & Biểu đồ (`motion-graphic`)

Skill chuyên sản xuất video ngắn 9:16 dạng **motion graphic & biểu đồ dữ liệu** chạy bằng **Remotion** (`engine: "remotion"`), sử dụng **cùng định dạng dự án `video.md`** như `cartoon-3d` và `stickman`.

## Khi nào nên dùng
- Giải thích số liệu, thống kê, so sánh trước/sau, tỷ lệ phần trăm, xu hướng học tập hoặc thói quen sống.
- Video kiến thức 20–45 giây cần nhịp dựng sắc nét, chữ tiếng Việt rõ ràng và biểu đồ chuyển động mượt mà.

## 5 loại cảnh biểu đồ hỗ trợ
1. `kpi_card` — Thẻ chỉ số nổi bật lớn (tự động nhận con số `%`, `h`, `x`, hoặc số nguyên trong lời thoại để chạy hiệu ứng đếm số).
2. `bar_chart` — Biểu đồ cột so sánh nhiều hạng mục.
3. `line_chart` — Biểu đồ đường thể hiện xu hướng tăng/giảm.
4. `donut_chart` — Biểu đồ tròn phân bổ tỷ lệ phần trăm (tự động bám theo `%` nhắc tới trong lời thoại).
5. `comparison_split` — Thẻ so sánh 2 cột trực quan.

## Mẹo viết kịch bản hay
- Dùng cú pháp `[8h|tám giờ]`, `[35%|ba mươi lăm phần trăm]`, `[92%|chín mươi hai phần trăm]` để vừa hiển thị con số gọn đẹp trên biểu đồ & phụ đề, vừa giúp giọng đọc VieNeu-TTS phát âm tự nhiên.
- Kết hợp `{sfx: pop}` hoặc `{sfx: ding}` ở cuối dòng thoại công bố con số chốt để bật hiệu ứng vòng sáng trên biểu đồ.
