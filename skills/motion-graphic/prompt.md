# Hướng dẫn viết kịch bản cho skill `motion-graphic` (Remotion)

- Viết kịch bản video 9:16 tiếng Việt giải thích dữ liệu/biểu đồ trong 25–40 giây (5 đến 6 cảnh).
- Mỗi cảnh chọn một trong 5 loại biểu đồ: `kpi_card`, `bar_chart`, `line_chart`, `donut_chart`, `comparison_split`.
- Luôn đưa số liệu cụ thể vào lời thoại bằng cú pháp `[display|spoken]`, ví dụ `[8h|tám giờ]`, `[35%|ba mươi lăm phần trăm]`, `[2x|gấp đôi]`, để hệ thống tự trích số liệu lên biểu đồ và đọc đúng bằng tiếng Việt.
- Mỗi cảnh ngắn gọn 1–2 câu thoại (dưới 18 từ/câu), tiết tấu dứt khoát.
- Dùng `actor: chart | center | highlight | calm` kèm `actor: meo | top | intro | happy` (hoặc `ban`) để hiển thị huy hiệu người dẫn chuyện ở góc trên biểu đồ.
- Dùng các action phù hợp: `intro`, `countup`, `highlight`, `compare`, `callout`, `outro`.
- Không tự bịa tên `scene`, `camera`, `slot`, `action`, `emotion`, `sfx` ngoài danh mục của `motion-graphic`.
