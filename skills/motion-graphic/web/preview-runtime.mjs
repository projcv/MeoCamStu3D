import { clamp, easeOutBack } from "http://meocam.local/shared-scene/easing.mjs";
import { drawCaptionsOnCanvas, layoutCaptionsForFrame } from "http://meocam.local/shared-scene/captions.mjs";

const FONT = '"Be Vietnam Pro", "Segoe UI", sans-serif';
const EMOTION_ACCENT = {
  calm: "#F26B1D",
  happy: "#16A34A",
  surprised: "#2563EB",
  thinking: "#7C3AED",
  alert: "#DC2626",
};

function extractNumbers(text) {
  const re = /(\d+(?:[.,]\d+)?)\s*(%|h|giờ)?/gi;
  const out = [];
  let m = re.exec(text);
  while (m) {
    const val = Number.parseFloat((m[1] || "0").replace(",", "."));
    if (Number.isFinite(val)) {
      out.push({ value: val, unit: (m[2] || "").trim() });
    }
    m = re.exec(text);
  }
  return out;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrapLines(ctx, text, maxWidth, maxLines = 2) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

export function createMotionGraphicPreviewStage({ width = 1080, height = 1920 }) {
  return {
    renderToCanvas(ctx, projectData, frame) {
      const fps = projectData.fps || 30;
      const wordsJson = projectData.wordsJson;
      const shots = wordsJson?.shots || [];
      const lines = wordsJson?.lines || [];
      const activeIdx = Math.max(
        0,
        shots.findIndex((s) => frame >= s.startFrame && frame < s.endFrame),
      );
      const shot = shots[activeIdx] || shots[shots.length - 1];
      const shotFrame = shot ? Math.max(0, frame - shot.startFrame) : 0;
      const enter = easeOutBack(clamp(shotFrame / 18, 0, 1));
      const grow = clamp(shotFrame / 24, 0, 1);

      const shotLines = shot
        ? lines.filter((l) => {
            if (l.shotId) return l.shotId === shot.id;
            const mid = ((l.startSec || 0) + (l.endSec || 0)) / 2;
            return mid >= shot.startSec - 0.05 && mid <= shot.endSec + 0.05;
          })
        : [];
      const text = `${shot?.title || ""} ${shotLines.map((l) => l.text || l.displayText || "").join(" ")}`;
      const nums = extractNumbers(text);
      const pcts = nums.filter((n) => n.unit === "%");
      const chartActor = shot?.actors?.find((a) => a.id === "chart") || shot?.actors?.[0];
      const emotion = chartActor?.emotion || "calm";
      const accent = EMOTION_ACCENT[emotion] || projectData.palette?.primary || "#F26B1D";

      // Warm cream background with dot grid
      ctx.fillStyle = "#FFF8F0";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#E5D8C8";
      for (let gx = 20; gx < width; gx += 34) {
        for (let gy = 20; gy < height; gy += 34) {
          ctx.beginPath();
          ctx.arc(gx, gy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Header bar
      ctx.fillStyle = accent;
      roundRect(ctx, 64, 74, 18, 54, 9);
      ctx.fill();

      ctx.fillStyle = accent;
      ctx.font = `800 22px ${FONT}`;
      ctx.textAlign = "left";
      ctx.fillText("REMOTION MOTION GRAPHIC", 98, 96);

      ctx.fillStyle = "#475569";
      ctx.font = `700 26px ${FONT}`;
      ctx.fillText(
        `Méo Cam Studio · Cảnh ${String(activeIdx + 1).padStart(2, "0")}/${String(Math.max(1, shots.length)).padStart(2, "0")}`,
        98,
        128,
      );

      // Segmented progress bar
      const segGap = 10;
      const segCount = Math.max(1, shots.length);
      const segW = (width - 128 - (segCount - 1) * segGap) / segCount;
      for (let i = 0; i < segCount; i += 1) {
        const sx = 64 + i * (segW + segGap);
        ctx.fillStyle = "#E7DDD0";
        roundRect(ctx, sx, 172, segW, 10, 5);
        ctx.fill();
        const fill = i < activeIdx ? 1 : i > activeIdx ? 0 : clamp((frame - (shot?.startFrame || 0)) / Math.max(1, (shot?.endFrame || 1) - (shot?.startFrame || 0)), 0.08, 1);
        if (fill > 0) {
          ctx.fillStyle = accent;
          roundRect(ctx, sx, 172, segW * fill, 10, 5);
          ctx.fill();
        }
      }

      // Main card
      ctx.save();
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#EAE0D5";
      ctx.lineWidth = 3;
      roundRect(ctx, 64, 224 + (1 - enter) * 28, width - 128, 1210, 42);
      ctx.fill();
      ctx.stroke();

      // Headline
      ctx.fillStyle = "#1E2430";
      ctx.font = `800 50px ${FONT}`;
      const headlineLines = wrapLines(ctx, shot?.title || "Biểu đồ dữ liệu", width - 220, 2);
      headlineLines.forEach((hl, i) => {
        ctx.fillText(hl, 110, 324 + i * 62);
      });
      ctx.fillStyle = accent;
      roundRect(ctx, 110, 324 + headlineLines.length * 62 - 22, 120, 8, 4);
      ctx.fill();

      const scene = shot?.scene || "bar_chart";
      if (scene === "kpi_card") {
        const target = pcts[0]?.value ?? nums[0]?.value ?? 35;
        const unit = pcts[0]?.unit || nums[0]?.unit || "%";
        ctx.fillStyle = accent;
        roundRect(ctx, 120, 520, width - 240, 420, 34);
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.font = `800 150px ${FONT}`;
        ctx.fillText(`+${Math.round(target * grow)}${unit}`, width / 2, 775);
        ctx.font = `700 30px ${FONT}`;
        ctx.fillText("CHỈ SỐ NỔI BẬT", width / 2, 600);
      } else if (scene === "donut_chart") {
        const pct = clamp(pcts[0]?.value ?? 65, 20, 82);
        const cx = width / 2;
        const cy = 830;
        const r = 185;
        ctx.lineWidth = 58;
        ctx.strokeStyle = "#F1F5F9";
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = accent;
        ctx.beginPath();
        ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (pct / 100) * grow);
        ctx.stroke();
        ctx.fillStyle = "#1E2430";
        ctx.textAlign = "center";
        ctx.font = `800 94px ${FONT}`;
        ctx.fillText(`${Math.round(pct * grow)}%`, cx, cy + 32);
      } else if (scene === "line_chart") {
        const sVal = pcts[0]?.value ?? 55;
        const eVal = pcts[1]?.value ?? 92;
        const pts = [0, 0.25, 0.52, 0.78, 1].map((t, i) => ({
          x: 160 + i * 190,
          y: 1120 - ((sVal + (eVal - sVal) * t) / 100) * 480,
          v: Math.round(sVal + (eVal - sVal) * t),
        }));
        ctx.strokeStyle = accent;
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const px = idx === 0 ? p.x : pts[0].x + (p.x - pts[0].x) * grow;
          const py = idx === 0 ? p.y : pts[0].y + (p.y - pts[0].y) * grow;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        pts.forEach((p) => {
          ctx.fillStyle = "#FFFFFF";
          ctx.strokeStyle = accent;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#1E2430";
          ctx.textAlign = "center";
          ctx.font = `800 28px ${FONT}`;
          ctx.fillText(`${p.v}%`, p.x, p.y - 26);
        });
      } else if (scene === "comparison_split") {
        ctx.fillStyle = "#FEF2F2";
        ctx.strokeStyle = "#DC2626";
        ctx.lineWidth = 4;
        roundRect(ctx, 110, 540, 412, 540, 30);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ECFDF5";
        ctx.strokeStyle = "#16A34A";
        roundRect(ctx, 558, 540, 412, 540, 30);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillStyle = "#B91C1C";
        ctx.font = `800 84px ${FONT}`;
        ctx.fillText("48%", 316, 840);
        ctx.fillStyle = "#15803D";
        ctx.fillText("86%", 764, 840);
      } else {
        // bar_chart
        const low = pcts[0]?.value ?? 48;
        const high = pcts[1]?.value ?? 86;
        const vals = [low, Math.round(low + (high - low) * 0.35), Math.round(low + (high - low) * 0.7), high];
        const labels = ["5h", "6h", "7h", "8h"];
        vals.forEach((v, idx) => {
          const bx = 175 + idx * 195;
          const bh = (v / 100) * 460 * grow;
          const by = 1120 - bh;
          ctx.fillStyle = idx === 3 ? accent : "#CBD5E1";
          roundRect(ctx, bx, by, 138, Math.max(12, bh), 20);
          ctx.fill();
          ctx.fillStyle = idx === 3 ? accent : "#334155";
          ctx.textAlign = "center";
          ctx.font = `800 32px ${FONT}`;
          ctx.fillText(`${Math.round(v * grow)}%`, bx + 69, by - 16);
          ctx.fillStyle = "#1E2430";
          ctx.font = `700 28px ${FONT}`;
          ctx.fillText(labels[idx], bx + 69, 1170);
        });
      }
      ctx.restore();

      // Vietnamese word-by-word captions in bottom safe band
      const captionLayout = layoutCaptionsForFrame(
        wordsJson,
        frame / fps,
        projectData.palette?.caption,
      );
      if (captionLayout.active) {
        drawCaptionsOnCanvas(ctx, captionLayout, width, height, {
          highlightColor: projectData.palette?.caption?.highlightColor || accent,
        });
      }

      return {
        ok: true,
        frame,
        timeSec: Number((frame / fps).toFixed(4)),
        shotId: shot?.id || "s1",
        sceneId: scene,
        cameraId: shot?.camera || "wide",
        camera: { cameraId: shot?.camera || "wide", angleId: "orthographic-2d", wallPenetration: false },
        actors: [],
        anchorChecks: [],
        caption: {
          active: captionLayout.active,
          lineId: captionLayout.lineId || null,
          overlapsFace: false,
          band: "bottom",
          rows: captionLayout.rows || [],
        },
      };
    },
  };
}
