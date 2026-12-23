import type { LoadedChannel, LoadedSkillEnabled } from "./loaders.ts";

function formatCatalogTable(title: string, record: Record<string, string>): string {
  const entries = Object.entries(record);
  if (entries.length === 0) {
    return `### ${title}\n- (chưa có mục nào)\n`;
  }
  const lines = [`### ${title}`];
  for (const [id, desc] of entries) {
    lines.push(`- \`${id}\`: ${desc}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Generates the Vietnamese authoring guide directly from skill + channel data (Section 9.1).
 * Never hand-written: always stays in sync with catalog.json, skill.json, and channel files.
 */
export function generateAuthorGuide(opts: {
  skill: LoadedSkillEnabled;
  channel: LoadedChannel;
}): string {
  const { skill, channel } = opts;
  const { manifest, catalog } = skill;

  const voiceLines = Object.entries(channel.config.voices).map(
    ([speaker, voiceId]) => `  ${speaker}: ${voiceId}`,
  );

  const characterLines = Object.values(channel.characters).map((c) => {
    return `- **${c.displayName}** (\`${c.id}\`, vai trò: ${c.role}): ${c.description} Góc máy cho phép: ${c.allowedAngles.join(", ")}.`;
  });

  const exampleBlock = skill.exampleContent?.trim()
    ? skill.exampleContent.trim()
    : `---
title: Ví dụ mẫu
skill: ${manifest.id}
skillVersion: ${manifest.version}
channel: ${channel.id}
voices:
${voiceLines.join("\n")}
---

## Cảnh 1
scene: ${Object.keys(catalog.scenes)[0] ?? "bedroom"}
camera: ${Object.keys(catalog.cameras)[0] ?? "wide"}
actor: ${Object.keys(catalog.actors)[0] ?? "meo"} | center | idle | calm

> ${Object.keys(channel.config.voices)[0] ?? "meo"}: Xin chào mọi người!`;

  const sections: string[] = [
    `# Hướng dẫn tạo file \`video.md\` — ${channel.config.name} (${manifest.id})`,
    "",
    "## 1. Vai trò & yêu cầu đầu ra",
    "Bạn là biên kịch và đạo diễn phân cảnh cho kênh **" + channel.config.name + "**.",
    "**CHỈ trả về đúng nội dung file `video.md`** (không viết lời mở đầu, không giải thích thêm). Mọi ID sử dụng phải lấy chính xác từ danh mục hợp lệ bên dưới — tuyệt đối không tự bịa ID mới.",
    "",
    "## 2. Thông số kỹ thuật bắt buộc",
    `- \`skill\`: \`${manifest.id}\` (${manifest.name})`,
    `- \`skillVersion\`: \`${manifest.version}\``,
    `- \`channel\`: \`${channel.id}\``,
    `- Khung hình: \`${channel.config.aspect}\` (mặc định 1080×1920, 30 fps)`,
    `- Giới hạn thời lượng video: **${manifest.duration.min}–${manifest.duration.max} giây**`,
    "- Danh sách giọng đọc (`voices`) khai báo trong front matter:",
    "```yaml",
    "voices:",
    ...voiceLines,
    "```",
    "",
    "## 3. Ngữ pháp `video.md`",
    "- Đầu file là YAML front matter đặt giữa cặp `---` ... `---` với các khóa hợp lệ: `title`, `skill`, `skillVersion`, `channel`, `voices` (tuỳ chọn: `seed`). Không thêm khóa lạ.",
    "- Mỗi cảnh bắt đầu bằng tiêu đề `## Tên cảnh`.",
    "- `scene: <id>` và `camera: <id>` tự giữ nguyên từ cảnh trước nếu bỏ qua (cảnh đầu tiên bắt buộc phải khai báo cả hai).",
    "- `actor: id | slot | action | emotion`: nếu cảnh có ít nhất một dòng `actor:`, danh sách đó sẽ **thay thế toàn bộ** dàn nhân vật của cảnh; nếu không có dòng `actor:` nào thì giữ nguyên từ cảnh trước; dùng `actor: none` để cảnh không có nhân vật.",
    "- Lời thoại viết bằng `> speaker: Nội dung câu thoại.` — mọi `speaker` đều phải có mặt trong `voices` ở front matter (người dẫn chuyện không bắt buộc xuất hiện trên hình).",
    "- `duration: <số giây>` **bắt buộc** với cảnh không có lời thoại và **cấm** dùng cho cảnh có lời thoại.",
    "- Đánh dấu nội dòng: `{sfx: id}`, `{emotion: id}`, `{action: id}` sẽ kích hoạt tại từ hiển thị kế tiếp (hoặc từ cuối nếu đặt cuối câu). `{emotion}` và `{action}` áp dụng cho người nói; dùng `{action: meo.wave}` hoặc `{emotion: meo.happy}` để áp dụng cho nhân vật cụ thể.",
    "- Ghi đè cách đọc số/tên riêng: `[2026|hai nghìn không trăm hai mươi sáu]` (vế trái hiển thị trên phụ đề và **bắt buộc là một từ duy nhất**, không có khoảng trắng; vế phải dùng để đọc TTS).",
    "- Chèn hiệu ứng giọng đọc VieNeu (chỉ đưa vào văn bản đọc, không hiện trên phụ đề): `{tts: cười}`, `{tts: thở dài}`.",
    "",
    "## 4. Quy tắc nội dung & nhịp dựng",
    "- Nếu người dùng đã cung cấp sẵn kịch bản, **giữ nguyên từng chữ**.",
    "- Một dòng thoại = một câu, một người nói, lý tưởng **≤ 18 từ**.",
    "- Câu mở đầu là hook dễ hiểu trong khoảng **3 giây đầu**.",
    "- Ước lượng tốc độ đọc **3.3 từ/giây**.",
    "- Mỗi cảnh nên dài **2–5 giây** và **đổi góc máy (`camera`)** giữa hai cảnh liền kề.",
    "- Cảm xúc (`emotion`) và hành động (`action`) phải khớp với nội dung lời thoại.",
    "- Không bịa số liệu; đánh dấu rõ các dữ kiện cần kiểm chứng.",
    "- Không sử dụng nhân vật, kịch bản hoặc nhạc có bản quyền.",
    "",
    "## 5. Phong cách kênh & nhân vật",
    channel.styleDoc.trim() || "(Chưa có style.md)",
    "",
    "### Hồ sơ nhân vật định kỳ",
    ...(characterLines.length > 0 ? characterLines : ["- (Chưa có hồ sơ nhân vật)"]),
    "",
    "## 6. Quy tắc riêng của skill",
    skill.promptDoc.trim() || "(Không có quy tắc bổ sung)",
    "",
    "## 7. Danh mục ID hợp lệ (bắt buộc chọn đúng ID trong bảng này)",
    formatCatalogTable("Bối cảnh (`scene`)", catalog.scenes),
    formatCatalogTable("Góc máy (`camera`)", catalog.cameras),
    formatCatalogTable("Vị trí đứng (`slot`)", catalog.slots),
    formatCatalogTable("Nhân vật (`actor`)", catalog.actors),
    formatCatalogTable("Hành động (`action`)", catalog.actions),
    formatCatalogTable("Cảm xúc (`emotion`)", catalog.emotions),
    formatCatalogTable("Hiệu ứng âm thanh (`sfx`)", catalog.sfx),
    "## 8. Ví dụ `video.md` đầy đủ chạy được ngay",
    "```markdown",
    exampleBlock,
    "```",
    "",
    "---",
    "",
    "Ý tưởng của video: ",
  ];

  return sections.join("\n");
}
