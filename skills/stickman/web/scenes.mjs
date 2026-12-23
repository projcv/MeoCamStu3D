/**
 * Deterministic 3-layer Canvas2D explainer scenes for `stickman` skill.
 * Designed in virtual 1080x1920 coordinates so 360x640 preview and 1080x1920
 * production renders are geometrically identical.
 *
 * Every scene explicitly defines:
 *   - layerCount = 3 (background, mid-ground props/diagrams, foreground ground anchor)
 *   - groundY anchor for exact Section 7 foot-to-ground verification
 *   - pure deterministic drawing (zero Math.random, zero Date.now)
 */

export const STAGE_W = 1080;
export const STAGE_H = 1920;

const INK = "#1B1F27";
const ACCENT_ORANGE = "#F26B1D";
const ACCENT_BLUE = "#3B82F6";
const ACCENT_YELLOW = "#F5B82E";
const ACCENT_TEAL = "#0F766E";

export const SCENE_META = {
  whiteboard: {
    id: "whiteboard",
    layerCount: 3,
    isOutdoor: false,
    backgroundColor: "#EAECEF",
    groundY: 1450,
  },
  notebook: {
    id: "notebook",
    layerCount: 3,
    isOutdoor: false,
    backgroundColor: "#FFFDF4",
    groundY: 1450,
  },
  street: {
    id: "street",
    layerCount: 3,
    isOutdoor: true,
    backgroundColor: "#D6ECFF",
    groundY: 1450,
  },
};

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawDiagramHeader(ctx, state, boardTopY) {
  const progress = Math.min(1, Math.max(0, state.shotProgress ?? 0));
  const t = state.timeSec ?? 0;
  const activeSfx = (state.activeEvents ?? []).filter((e) => e.type === "sfx");
  const latestSfx = activeSfx[activeSfx.length - 1] ?? null;

  // Deterministic shot-indexed explainer graphic in upper board area (above character heads)
  const shotIndex = Number.parseInt(String(state.shotId || "s1").replace(/\D+/g, ""), 10) || 1;
  const cx = STAGE_W * 0.5;
  const cy = boardTopY + 175;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Subtle dashed concept frame
  ctx.strokeStyle = "rgba(27, 31, 39, 0.16)";
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  drawRoundedRect(ctx, 130, boardTopY + 35, STAGE_W - 260, 280, 24);
  ctx.stroke();
  ctx.setLineDash([]);

  // Rotate among 3 crisp explainer doodles based on shot number
  const variant = shotIndex % 3;
  if (variant === 1) {
    // Prism / light-scattering wave diagram
    // Incoming white beam
    ctx.strokeStyle = ACCENT_YELLOW;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(190, cy + 12);
    ctx.lineTo(430, cy - 22);
    ctx.stroke();

    // Prism triangle
    ctx.fillStyle = "rgba(59, 130, 246, 0.14)";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(490, cy - 95);
    ctx.lineTo(395, cy + 75);
    ctx.lineTo(585, cy + 75);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Scattered waves (short blue wave + longer orange/red wave)
    const waveLen = 290 * (0.35 + 0.65 * Math.min(1, progress * 1.4));
    const drawWave = (yOff, amp, freq, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (let x = 0; x <= waveLen; x += 6) {
        const px = 565 + x;
        const py = cy + yOff + Math.sin(x * freq - t * 5) * amp;
        if (x === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    };
    drawWave(-42, 16, 0.085, ACCENT_BLUE);
    drawWave(6, 12, 0.055, ACCENT_TEAL);
    drawWave(50, 10, 0.036, ACCENT_ORANGE);
  } else if (variant === 2) {
    // Comparison / checklist explainer boxes
    const leftX = 210;
    const rightX = 590;
    const boxY = cy - 68;
    const boxW = 280;
    const boxH = 136;

    // Left box (myth / question)
    ctx.fillStyle = "rgba(242, 107, 29, 0.10)";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    drawRoundedRect(ctx, leftX, boxY, boxW, boxH, 18);
    ctx.fill();
    ctx.stroke();

    // Right box (fact / insight)
    ctx.fillStyle = "rgba(15, 118, 110, 0.12)";
    drawRoundedRect(ctx, rightX, boxY, boxW, boxH, 18);
    ctx.fill();
    ctx.stroke();

    // Connecting arrow
    ctx.strokeStyle = ACCENT_ORANGE;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(leftX + boxW + 16, cy);
    ctx.lineTo(rightX - 18, cy);
    ctx.lineTo(rightX - 42, cy - 20);
    ctx.moveTo(rightX - 18, cy);
    ctx.lineTo(rightX - 42, cy + 20);
    ctx.stroke();

    // Red X on left, green checkmark on right
    ctx.strokeStyle = "#C8323B";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(leftX + 108, cy - 30);
    ctx.lineTo(leftX + 172, cy + 30);
    ctx.moveTo(leftX + 172, cy - 30);
    ctx.lineTo(leftX + 108, cy + 30);
    ctx.stroke();

    ctx.strokeStyle = ACCENT_TEAL;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(rightX + 98, cy + 2);
    ctx.lineTo(rightX + 132, cy + 34);
    ctx.lineTo(rightX + 188, cy - 34);
    ctx.stroke();
  } else {
    // 3-step connected nodes with glowing progress highlight
    const xs = [260, cx, 820];
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(xs[0] + 58, cy);
    ctx.lineTo(xs[1] - 58, cy);
    ctx.moveTo(xs[1] + 58, cy);
    ctx.lineTo(xs[2] - 58, cy);
    ctx.stroke();

    const colors = [ACCENT_ORANGE, ACCENT_BLUE, ACCENT_TEAL];
    xs.forEach((nx, i) => {
      const pulse = 1 + Math.sin(t * 4 + i * 1.3) * 0.04;
      ctx.save();
      ctx.translate(nx, cy);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = colors[i];
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, 54, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = INK;
      ctx.font = '800 44px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), 0, 3);
      ctx.restore();
    });
  }

  // Deterministic SFX visual callout badge on the top-right corner of the diagram frame
  if (latestSfx) {
    const dt = Math.max(0, (state.frame - latestSfx.frame) / (state.fps || 30));
    if (dt >= 0 && dt <= 2.2) {
      const pop = Math.min(1, dt / 0.14);
      const scale = 0.65 + 0.35 * pop + Math.sin(dt * 10) * 0.03;
      ctx.save();
      ctx.translate(895, boardTopY + 90);
      ctx.scale(scale, scale);

      if (latestSfx.id === "ding") {
        ctx.fillStyle = "#FFF1A8";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Radiating rays
        ctx.strokeStyle = ACCENT_ORANGE;
        ctx.lineWidth = 6;
        for (let i = 0; i < 8; i += 1) {
          const a = (i * Math.PI) / 4 + t * 0.6;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 52, Math.sin(a) * 52);
          ctx.lineTo(Math.cos(a) * 68, Math.sin(a) * 68);
          ctx.stroke();
        }
        ctx.fillStyle = INK;
        ctx.font = '800 40px "Be Vietnam Pro", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("!", 0, 2);
      } else if (latestSfx.id === "buzz") {
        ctx.fillStyle = "#FFE1E3";
        ctx.strokeStyle = "#C8323B";
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-18, -18);
        ctx.lineTo(18, 18);
        ctx.moveTo(18, -18);
        ctx.lineTo(-18, 18);
        ctx.stroke();
      } else {
        // pop / whoosh star burst
        ctx.fillStyle = "#FFE4D1";
        ctx.strokeStyle = ACCENT_ORANGE;
        ctx.lineWidth = 6;
        ctx.beginPath();
        for (let i = 0; i < 10; i += 1) {
          const r = i % 2 === 0 ? 46 : 22;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawWhiteboardScene(ctx, state) {
  const groundY = SCENE_META.whiteboard.groundY;

  // --- LAYER 1: Studio wall + matte whiteboard surface + dot grid ---
  ctx.fillStyle = "#E7EBF1";
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Subtle floor strip below wall
  ctx.fillStyle = "#DCE1E9";
  ctx.fillRect(0, groundY - 40, STAGE_W, STAGE_H - (groundY - 40));

  // Framed whiteboard panel
  ctx.save();
  ctx.shadowColor = "rgba(27, 31, 39, 0.10)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = "#FAF9F5";
  ctx.strokeStyle = "#BAC3D0";
  ctx.lineWidth = 10;
  drawRoundedRect(ctx, 56, 120, STAGE_W - 112, 1180, 26);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "#BAC3D0";
  ctx.lineWidth = 10;
  drawRoundedRect(ctx, 56, 120, STAGE_W - 112, 1180, 26);
  ctx.stroke();

  // Architectural dot grid on whiteboard
  ctx.fillStyle = "rgba(89, 96, 112, 0.18)";
  for (let gx = 110; gx <= STAGE_W - 110; gx += 54) {
    for (let gy = 175; gy <= 1250; gy += 54) {
      ctx.beginPath();
      ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // --- LAYER 2: Dynamic explainer diagram & sticky note on upper board ---
  drawDiagramHeader(ctx, state, 145);

  // --- LAYER 3: Marker rail, colored markers, and crisp ground anchor line ---
  ctx.fillStyle = "#C7D0DC";
  ctx.strokeStyle = "#8D99AA";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 180, 1292, STAGE_W - 360, 26, 8);
  ctx.fill();
  ctx.stroke();

  // Markers resting on tray
  const markers = [
    { x: 240, color: ACCENT_ORANGE },
    { x: 350, color: ACCENT_BLUE },
    { x: 460, color: INK },
  ];
  for (const m of markers) {
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, m.x, 1277, 78, 16, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = m.color;
    drawRoundedRect(ctx, m.x + 52, 1277, 26, 16, 5);
    ctx.fill();
  }

  // Ground anchor line
  ctx.strokeStyle = "rgba(27, 31, 39, 0.30)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(80, groundY);
  ctx.lineTo(STAGE_W - 80, groundY);
  ctx.stroke();
}

function drawNotebookScene(ctx, state) {
  const groundY = SCENE_META.notebook.groundY;

  // --- LAYER 1: Cream paper + ruled lines + red margin + spiral rings ---
  ctx.fillStyle = "#FFFDF4";
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Ruled horizontal notebook lines
  ctx.strokeStyle = "#D8E5F7";
  ctx.lineWidth = 3;
  for (let y = 140; y < STAGE_H - 120; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(STAGE_W, y);
    ctx.stroke();
  }

  // Red vertical margin line
  ctx.strokeStyle = "rgba(229, 98, 98, 0.55)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(118, 0);
  ctx.lineTo(118, STAGE_H);
  ctx.stroke();

  // Left-edge punched holes & spiral rings
  for (let y = 160; y < STAGE_H - 140; y += 116) {
    ctx.fillStyle = "#E4DFD1";
    ctx.beginPath();
    ctx.arc(54, y, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#4A5260";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(28, y, 28, -0.75, 0.75);
    ctx.stroke();
  }

  // --- LAYER 2: Sticky note header + concept sketch ---
  ctx.save();
  ctx.fillStyle = "#FFF3B0";
  ctx.strokeStyle = "rgba(27, 31, 39, 0.20)";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 146, 152, STAGE_W - 220, 326, 16);
  ctx.fill();
  ctx.stroke();
  // Tape strips
  ctx.fillStyle = "rgba(242, 107, 29, 0.25)";
  ctx.fillRect(STAGE_W * 0.5 - 65, 134, 130, 34);
  ctx.restore();

  drawDiagramHeader(ctx, state, 145);

  // --- LAYER 3: Inked ground baseline & pencil prop ---
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(140, groundY);
  ctx.lineTo(STAGE_W - 90, groundY);
  ctx.stroke();

  // Sketched pencil on lower right margin
  ctx.save();
  ctx.translate(820, groundY + 42);
  ctx.rotate(-0.04);
  ctx.fillStyle = ACCENT_YELLOW;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 0, 0, 150, 20, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#F7C8B6";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-26, 10);
  ctx.lineTo(0, 20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawStreetScene(ctx, state) {
  const groundY = SCENE_META.street.groundY;
  const t = state.timeSec ?? 0;

  // --- LAYER 1: Pastel sky gradient, sun, and drifting sketched clouds ---
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, "#BDE0FF");
  skyGrad.addColorStop(0.62, "#E8F4FF");
  skyGrad.addColorStop(1, "#FFFDF7");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, STAGE_W, groundY);

  // Sun with gentle deterministic ray rotation
  ctx.save();
  ctx.translate(885, 250);
  ctx.fillStyle = "#FFD75E";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4 + t * 0.25;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 78, Math.sin(a) * 78);
    ctx.lineTo(Math.cos(a) * 102, Math.sin(a) * 102);
    ctx.stroke();
  }
  ctx.restore();

  // Drifting clouds
  const drawCloud = (baseX, y, scale) => {
    const x = ((baseX + t * 18) % (STAGE_W + 260)) - 130;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = "rgba(27, 31, 39, 0.45)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-44, 12, 32, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(-10, -10, 42, Math.PI, Math.PI * 2);
    ctx.arc(38, 6, 34, Math.PI * 1.4, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  drawCloud(210, 260, 1.15);
  drawCloud(610, 345, 0.9);

  // --- LAYER 2: Sketched neighborhood houses, skyline & trees ---
  const horizonY = groundY - 95;
  const buildings = [
    { x: 40, w: 190, h: 310, fill: "#FFF2E2" },
    { x: 250, w: 165, h: 240, fill: "#E5F0FF" },
    { x: 675, w: 180, h: 270, fill: "#FFE9D6" },
    { x: 870, w: 170, h: 330, fill: "#E7F5EE" },
  ];
  for (const b of buildings) {
    ctx.fillStyle = b.fill;
    ctx.strokeStyle = "rgba(27, 31, 39, 0.65)";
    ctx.lineWidth = 5;
    drawRoundedRect(ctx, b.x, horizonY - b.h, b.w, b.h, 10);
    ctx.fill();
    ctx.stroke();

    // Simple window grid
    ctx.fillStyle = "#FFFFFF";
    for (let wy = horizonY - b.h + 36; wy < horizonY - 60; wy += 68) {
      for (let wx = b.x + 28; wx < b.x + b.w - 42; wx += 58) {
        ctx.fillRect(wx, wy, 32, 38);
        ctx.strokeRect(wx, wy, 32, 38);
      }
    }
  }

  // Sketched pastel trees framing the sidewalk
  const trees = [
    { x: 145, y: horizonY, r: 58 },
    { x: 940, y: horizonY, r: 64 },
  ];
  for (const tr of trees) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(tr.x, tr.y);
    ctx.lineTo(tr.x, tr.y - 95);
    ctx.stroke();

    ctx.fillStyle = "#A5E0B5";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(tr.x, tr.y - 125, tr.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // --- LAYER 3: Sidewalk, curb, and road foreground ---
  ctx.fillStyle = "#F2EFE9";
  ctx.fillRect(0, horizonY, STAGE_W, STAGE_H - horizonY);

  ctx.fillStyle = "#D5DCE6";
  ctx.fillRect(0, groundY + 40, STAGE_W, STAGE_H - (groundY + 40));

  // Sidewalk lines & curb
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(STAGE_W, horizonY);
  ctx.moveTo(0, groundY + 40);
  ctx.lineTo(STAGE_W, groundY + 40);
  ctx.stroke();

  // Ground anchor guide line
  ctx.strokeStyle = "rgba(27, 31, 39, 0.22)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(40, groundY);
  ctx.lineTo(STAGE_W - 40, groundY);
  ctx.stroke();
}

export function getSceneMeta(sceneId) {
  return SCENE_META[sceneId] ?? SCENE_META.whiteboard;
}

export function drawSceneBackground(ctx, sceneId, state) {
  if (sceneId === "notebook") {
    drawNotebookScene(ctx, state);
  } else if (sceneId === "street") {
    drawStreetScene(ctx, state);
  } else {
    drawWhiteboardScene(ctx, state);
  }
}
