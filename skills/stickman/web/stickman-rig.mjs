/**
 * Expressive Canvas2D Stickman Rig for `meo` (Méo Cam) and `ban` (Bạn Nhỏ).
 *
 * Design guarantees (Section 7):
 * - Face (eyes, brows, mouth, cheeks) is drawn strictly INSIDE the circular head.
 * - Zero protruding eye meshes; smooth quadratic Bezier rubber-hose limbs.
 * - Standing feet are mathematically anchored to `groundY` (groundOffsetY = 0).
 * - Distinct silhouette per character:
 *     meo -> orange cat-ear cap (#F26B1D) + orange scarf + whiskers
 *     ban -> cream/blue bunny ears (#4EA1F3) + sunny-yellow scarf (#F5B82E)
 */

const INK = "#1B1F27";

const STICKMAN_PROFILES = {
  meo: {
    id: "meo",
    accent: "#F26B1D",
    secondary: "#FF9A56",
    headFill: "#FFFFFF",
    blush: "rgba(242, 107, 29, 0.24)",
    style: "cat",
  },
  ban: {
    id: "ban",
    accent: "#4EA1F3",
    secondary: "#F5B82E",
    headFill: "#FFFDF7",
    blush: "rgba(245, 130, 145, 0.26)",
    style: "bunny",
  },
};

export function getStickmanProfile(actorId) {
  return STICKMAN_PROFILES[actorId] ?? STICKMAN_PROFILES.meo;
}

/**
 * Computes deterministic stickman joint coordinates and normalized Section 7 bounds
 * in virtual 1080x1920 stage coordinates (transformed by camera zoom & pan).
 */
export function computeStickmanPose({
  actorId,
  slotX,
  groundY,
  facing = 1,
  action = "idle",
  emotion = "calm",
  timeSec = 0,
  blink = 0,
  mouthOpen = 0,
  stageScale = 1,
}) {
  const s = stageScale;
  const breath = Math.sin(timeSec * 3.2) * 5 * s;

  const legLen = 195 * s;
  const torsoLen = 195 * s;
  const headRadius = 86 * s;

  // Vertical jump/run bounce (feet remain anchored on groundY for standing poses)
  let bounceY = 0;
  let groundOffsetY = 0;
  if (action === "run") {
    const runHop = Math.abs(Math.sin(timeSec * 12)) * 28 * s;
    bounceY = -runHop;
    groundOffsetY = Number((runHop / (195 * s)).toFixed(4));
  } else if (action === "celebrate") {
    const hop = Math.max(0, Math.sin(timeSec * 7.5)) * 14 * s;
    bounceY = -hop;
    groundOffsetY = 0;
  }

  const hipX = slotX;
  const hipY = groundY - legLen + bounceY;
  const leanX =
    action === "run"
      ? facing * 28 * s
      : action === "point"
        ? facing * 14 * s
        : action === "think"
          ? -facing * 8 * s
          : Math.sin(timeSec * 2.1) * 4 * s;

  const shoulderX = hipX + leanX;
  const shoulderY = hipY - torsoLen + breath;

  const headX = shoulderX + leanX * 0.2;
  const headY = shoulderY - headRadius - 12 * s;

  // Feet anchors (exact groundY for standing actions!)
  let leftFootX = hipX - 42 * s;
  let leftFootY = groundY;
  let rightFootX = hipX + 42 * s;
  let rightFootY = groundY;

  if (action === "run") {
    const stride = Math.sin(timeSec * 12);
    leftFootX = hipX + stride * 78 * s;
    leftFootY = groundY - Math.max(0, -stride) * 46 * s;
    rightFootX = hipX - stride * 78 * s;
    rightFootY = groundY - Math.max(0, stride) * 46 * s;
  }

  // Arms (left & right hand target + quadratic elbow control point)
  let leftHandX = shoulderX - 78 * s;
  let leftHandY = shoulderY + 128 * s + Math.sin(timeSec * 2.8) * 6 * s;
  let rightHandX = shoulderX + 78 * s;
  let rightHandY = shoulderY + 128 * s - Math.sin(timeSec * 2.8) * 6 * s;

  if (action === "talk") {
    const g1 = Math.sin(timeSec * 7.2);
    const g2 = Math.cos(timeSec * 5.6);
    leftHandX = shoulderX - (92 + g1 * 18) * s;
    leftHandY = shoulderY + (52 - Math.abs(g1) * 32) * s;
    rightHandX = shoulderX + (96 + g2 * 22) * s;
    rightHandY = shoulderY + (44 - Math.abs(g2) * 36) * s;
  } else if (action === "point") {
    // Pointing hand reaches up toward whiteboard/diagram
    const dir = facing;
    if (dir >= 0) {
      rightHandX = shoulderX + 125 * s;
      rightHandY = shoulderY - 98 * s + Math.sin(timeSec * 5) * 8 * s;
      leftHandX = shoulderX - 66 * s;
      leftHandY = shoulderY + 110 * s;
    } else {
      leftHandX = shoulderX - 125 * s;
      leftHandY = shoulderY - 98 * s + Math.sin(timeSec * 5) * 8 * s;
      rightHandX = shoulderX + 66 * s;
      rightHandY = shoulderY + 110 * s;
    }
  } else if (action === "think") {
    // One hand on chin, other resting on hip
    rightHandX = headX + facing * 34 * s;
    rightHandY = headY + headRadius * 0.72;
    leftHandX = hipX - facing * 58 * s;
    leftHandY = hipY - 12 * s;
  } else if (action === "celebrate") {
    const wave = Math.sin(timeSec * 10) * 18 * s;
    leftHandX = shoulderX - 110 * s;
    leftHandY = shoulderY - 125 * s + wave;
    rightHandX = shoulderX + 110 * s;
    rightHandY = shoulderY - 125 * s - wave;
  } else if (action === "shrug") {
    const bob = Math.sin(timeSec * 5) * 8 * s;
    leftHandX = shoulderX - 122 * s;
    leftHandY = shoulderY + 18 * s + bob;
    rightHandX = shoulderX + 122 * s;
    rightHandY = shoulderY + 18 * s + bob;
  } else if (action === "wave") {
    const wave = Math.sin(timeSec * 11) * 28 * s;
    rightHandX = shoulderX + 108 * s + wave;
    rightHandY = shoulderY - 112 * s;
    leftHandX = shoulderX - 68 * s;
    leftHandY = shoulderY + 124 * s;
  } else if (action === "run") {
    const swing = Math.sin(timeSec * 12);
    leftHandX = shoulderX - swing * 90 * s;
    leftHandY = shoulderY + 62 * s;
    rightHandX = shoulderX + swing * 90 * s;
    rightHandY = shoulderY + 62 * s;
  }

  return {
    actorId,
    facing,
    action,
    emotion,
    timeSec,
    blink,
    mouthOpen,
    stageScale: s,
    groundY,
    groundOffsetY,
    head: { x: headX, y: headY, r: headRadius },
    shoulder: { x: shoulderX, y: shoulderY },
    hip: { x: hipX, y: hipY },
    leftFoot: { x: leftFootX, y: leftFootY },
    rightFoot: { x: rightFootX, y: rightFootY },
    leftHand: { x: leftHandX, y: leftHandY },
    rightHand: { x: rightHandX, y: rightHandY },
  };
}

function drawCurvedLimb(ctx, x0, y0, cx, cy, x1, y1, strokeWidth) {
  // Subtle white paper-halo stroke for crisp legibility over grid/lines
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = strokeWidth + 8;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();

  ctx.strokeStyle = INK;
  ctx.lineWidth = strokeWidth;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();
}

function drawFaceInsideHead(ctx, pose, profile) {
  const { x: hx, y: hy, r } = pose.head;
  const f = pose.facing >= 0 ? 1 : -1;
  const gazeX = f * r * 0.08;
  const eyeY = hy - r * 0.04;
  const eyeSpacing = r * 0.34;
  const eyeR = r * 0.14;
  const blinkAmt = Math.min(1, Math.max(0, pose.blink));

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Soft rosy cheeks strictly inside head
  ctx.fillStyle = profile.blush;
  ctx.beginPath();
  ctx.ellipse(hx + gazeX - eyeSpacing * 1.15, hy + r * 0.24, r * 0.14, r * 0.08, 0, 0, Math.PI * 2);
  ctx.ellipse(hx + gazeX + eyeSpacing * 1.15, hy + r * 0.24, r * 0.14, r * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();

  // Whiskers for Méo Cam (strictly inside head circle)
  if (profile.style === "cat") {
    ctx.strokeStyle = "rgba(27, 31, 39, 0.45)";
    ctx.lineWidth = Math.max(2.5, r * 0.032);
    for (const side of [-1, 1]) {
      const wx = hx + gazeX + side * r * 0.52;
      ctx.beginPath();
      ctx.moveTo(wx, hy + r * 0.18);
      ctx.lineTo(wx + side * r * 0.24, hy + r * 0.13);
      ctx.moveTo(wx, hy + r * 0.29);
      ctx.lineTo(wx + side * r * 0.24, hy + r * 0.32);
      ctx.stroke();
    }
  }

  // Eyes (with deterministic blinking)
  for (const side of [-1, 1]) {
    const ex = hx + gazeX + side * eyeSpacing;
    if (blinkAmt > 0.72) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(4, r * 0.065);
      ctx.beginPath();
      ctx.arc(ex, eyeY + r * 0.03, eyeR * 0.9, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      const scaleY = 1 - blinkAmt * 0.85;
      const eRad = pose.emotion === "surprised" || pose.emotion === "scared" ? eyeR * 1.25 : eyeR;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, eRad * 0.85, eRad * scaleY, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cute eye specular highlight
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(ex - eRad * 0.24, eyeY - eRad * 0.28 * scaleY, eRad * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expressive eyebrows
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(4, r * 0.06);
    const by = eyeY - eyeR * 1.85;
    ctx.beginPath();
    if (pose.emotion === "surprised") {
      ctx.arc(ex, by + r * 0.04, eyeR * 1.1, Math.PI * 1.15, Math.PI * 1.85);
    } else if (pose.emotion === "scared") {
      ctx.moveTo(ex - eyeR, by + (side === -1 ? 8 : -5));
      ctx.lineTo(ex + eyeR, by + (side === -1 ? -5 : 8));
    } else if (pose.emotion === "thinking") {
      const lift = side === 1 ? -10 : 3;
      ctx.moveTo(ex - eyeR, by + lift);
      ctx.lineTo(ex + eyeR, by + lift - side * 4);
    } else if (pose.emotion === "happy") {
      ctx.arc(ex, by + r * 0.08, eyeR * 0.95, Math.PI * 1.15, Math.PI * 1.85);
    } else {
      ctx.moveTo(ex - eyeR * 0.85, by);
      ctx.lineTo(ex + eyeR * 0.85, by);
    }
    ctx.stroke();
  }

  // Cute cat nose for Méo Cam
  if (profile.style === "cat") {
    ctx.fillStyle = "#E86F51";
    ctx.beginPath();
    ctx.moveTo(hx + gazeX - r * 0.06, hy + r * 0.14);
    ctx.lineTo(hx + gazeX + r * 0.06, hy + r * 0.14);
    ctx.lineTo(hx + gazeX, hy + r * 0.22);
    ctx.closePath();
    ctx.fill();
  }

  // Mouth with deterministic speech lip-sync
  const mx = hx + gazeX;
  const my = hy + r * 0.38;
  const open = Math.min(1, Math.max(0, pose.mouthOpen));
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(4, r * 0.062);

  if (open > 0.14) {
    const mh = r * (0.12 + open * 0.20);
    const mw = r * (0.18 + open * 0.10);
    ctx.fillStyle = "#C83E4D";
    ctx.beginPath();
    ctx.ellipse(mx, my + mh * 0.15, mw, mh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (pose.emotion === "happy") {
    ctx.beginPath();
    ctx.arc(mx, my - r * 0.06, r * 0.22, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (pose.emotion === "surprised" || pose.emotion === "scared") {
    ctx.fillStyle = "#C83E4D";
    ctx.beginPath();
    ctx.ellipse(mx, my + r * 0.04, r * 0.12, r * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (pose.emotion === "thinking") {
    ctx.beginPath();
    ctx.moveTo(mx - r * 0.14, my + r * 0.02);
    ctx.quadraticCurveTo(mx, my - r * 0.06, mx + r * 0.15, my + r * 0.02);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(mx, my - r * 0.10, r * 0.18, 0.22 * Math.PI, 0.78 * Math.PI);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawStickmanActor(ctx, pose) {
  const profile = getStickmanProfile(pose.actorId);
  const s = pose.stageScale;
  const strokeW = Math.max(7, 13 * s);

  ctx.save();

  // 1. Soft contact shadow on groundY
  const shadowScale = Math.max(0.55, 1 - pose.groundOffsetY * 0.8);
  ctx.fillStyle = "rgba(27, 31, 39, 0.13)";
  ctx.beginPath();
  ctx.ellipse(pose.hip.x, pose.groundY + 6 * s, 72 * s * shadowScale, 15 * s * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Legs (curved rubber-hose strokes)
  const leftKneeX = (pose.hip.x + pose.leftFoot.x) * 0.5 - 12 * s;
  const leftKneeY = (pose.hip.y + pose.leftFoot.y) * 0.5 - 6 * s;
  const rightKneeX = (pose.hip.x + pose.rightFoot.x) * 0.5 + 12 * s;
  const rightKneeY = (pose.hip.y + pose.rightFoot.y) * 0.5 - 6 * s;
  drawCurvedLimb(ctx, pose.hip.x, pose.hip.y, leftKneeX, leftKneeY, pose.leftFoot.x, pose.leftFoot.y, strokeW);
  drawCurvedLimb(ctx, pose.hip.x, pose.hip.y, rightKneeX, rightKneeY, pose.rightFoot.x, pose.rightFoot.y, strokeW);

  // Cute grounded shoes planted on foot anchor
  const drawShoe = (fx, fy, dir) => {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(fx + dir * 10 * s, fy - 4 * s, 20 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  drawShoe(pose.leftFoot.x, pose.leftFoot.y, -1);
  drawShoe(pose.rightFoot.x, pose.rightFoot.y, 1);

  // 3. Torso (clean slightly-curved spine)
  const midSpineX = (pose.hip.x + pose.shoulder.x) * 0.5 + pose.facing * 4 * s;
  const midSpineY = (pose.hip.y + pose.shoulder.y) * 0.5;
  drawCurvedLimb(ctx, pose.hip.x, pose.hip.y, midSpineX, midSpineY, pose.shoulder.x, pose.shoulder.y, strokeW + 2);

  // 4. Arms
  const leftElbowX = (pose.shoulder.x + pose.leftHand.x) * 0.5 - 18 * s;
  const leftElbowY = (pose.shoulder.y + pose.leftHand.y) * 0.5 + 22 * s;
  const rightElbowX = (pose.shoulder.x + pose.rightHand.x) * 0.5 + 18 * s;
  const rightElbowY = (pose.shoulder.y + pose.rightHand.y) * 0.5 + 22 * s;
  drawCurvedLimb(ctx, pose.shoulder.x, pose.shoulder.y + 12 * s, leftElbowX, leftElbowY, pose.leftHand.x, pose.leftHand.y, strokeW - 1);
  drawCurvedLimb(ctx, pose.shoulder.x, pose.shoulder.y + 12 * s, rightElbowX, rightElbowY, pose.rightHand.x, pose.rightHand.y, strokeW - 1);

  // Expressive round cartoon hands
  for (const h of [pose.leftHand, pose.rightHand]) {
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(4, 6 * s);
    ctx.beginPath();
    ctx.arc(h.x, h.y, 13 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 5. Channel signature scarf at neck/shoulder
  const scarfColor = profile.style === "cat" ? profile.accent : profile.secondary;
  const flutter = Math.sin(pose.timeSec * 5.2 + (profile.style === "cat" ? 0 : 1.7)) * 10 * s;
  ctx.fillStyle = scarfColor;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(4, 6 * s);
  // Scarf tail
  ctx.beginPath();
  ctx.moveTo(pose.shoulder.x - pose.facing * 12 * s, pose.shoulder.y + 10 * s);
  ctx.quadraticCurveTo(
    pose.shoulder.x - pose.facing * 52 * s,
    pose.shoulder.y + 42 * s + flutter,
    pose.shoulder.x - pose.facing * 72 * s,
    pose.shoulder.y + 74 * s + flutter,
  );
  ctx.lineTo(pose.shoulder.x - pose.facing * 42 * s, pose.shoulder.y + 82 * s + flutter);
  ctx.quadraticCurveTo(
    pose.shoulder.x - pose.facing * 24 * s,
    pose.shoulder.y + 44 * s,
    pose.shoulder.x + pose.facing * 8 * s,
    pose.shoulder.y + 14 * s,
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Scarf collar wrap
  ctx.beginPath();
  ctx.ellipse(pose.shoulder.x, pose.shoulder.y + 8 * s, 32 * s, 14 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 6. Head circle + signature headgear (drawn attached to head)
  const { x: hx, y: hy, r } = pose.head;

  // Bunny ears behind head for Bạn Nhỏ (spaced widely so callouts stay clear!)
  if (profile.style === "bunny") {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(hx + side * r * 0.56, hy - r * 0.72);
      ctx.rotate(side * 0.24 + Math.sin(pose.timeSec * 3.5 + side) * 0.04);
      ctx.fillStyle = "#FFFDF7";
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(5, 8 * s);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.42, r * 0.21, r * 0.54, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = profile.accent;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.40, r * 0.10, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Head circle
  ctx.fillStyle = profile.headFill;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(6, 9 * s);
  ctx.beginPath();
  ctx.arc(hx, hy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Orange cat-ear beanie cap for Méo Cam (cleanly hugging top arc of head)
  if (profile.style === "cat") {
    ctx.save();
    ctx.fillStyle = profile.accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(5, 8 * s);
    ctx.beginPath();
    ctx.arc(hx, hy, r * 1.03, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(hx, hy - r * 0.42, hx - r * 0.99, hy - r * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Two pointed cat ears on cap
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx + side * r * 0.32, hy - r * 0.92);
      ctx.lineTo(hx + side * r * 0.76, hy - r * 1.38);
      ctx.lineTo(hx + side * r * 0.86, hy - r * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Face strictly inside head
  drawFaceInsideHead(ctx, pose, profile);

  // 7. Action micro-effects (speed lines on run, sparkles on celebrate, ? on think)
  if (pose.action === "run") {
    ctx.strokeStyle = "rgba(27, 31, 39, 0.35)";
    ctx.lineWidth = 5 * s;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i += 1) {
      const ly = pose.shoulder.y + i * 52 * s;
      const lx = pose.shoulder.x - pose.facing * (95 + i * 24) * s;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - pose.facing * 65 * s, ly);
      ctx.stroke();
    }
  } else if (pose.action === "think") {
    const isBunny = profile.style === "bunny";
    const qx = hx + pose.facing * r * (isBunny ? 1.18 : 0.82);
    const qy = hy - r * (isBunny ? 1.96 : 1.62) + Math.sin(pose.timeSec * 4) * 6 * s;
    ctx.fillStyle = profile.accent;
    ctx.font = `800 ${Math.round(52 * s)}px "Be Vietnam Pro", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("?", qx, qy);
  } else if (pose.action === "celebrate") {
    ctx.strokeStyle = "#F5B82E";
    ctx.lineWidth = 6 * s;
    ctx.lineCap = "round";
    const sx = hx;
    const sy = hy - r * 1.52;
    for (let i = -1; i <= 1; i += 1) {
      const a = -Math.PI / 2 + i * 0.55;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 18 * s, sy + Math.sin(a) * 18 * s);
      ctx.lineTo(sx + Math.cos(a) * 44 * s, sy + Math.sin(a) * 44 * s);
      ctx.stroke();
    }
  }

  ctx.restore();
}
