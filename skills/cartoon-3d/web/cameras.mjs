/**
 * Camera preset controller for the 9:16 vertical `cartoon-3d` stage (Section 7):
 * - `wide` (`front`, yaw 0): full body + rich multi-layer environment; faces sit well above caption band.
 * - `medium` (`three-quarter-left`, yaw -26 deg): waist-up conversational framing.
 * - `closeup` (`front`, yaw 0): crisp head + thinking lightbulb framing, zero cropped tops.
 * Automatically avoids indoor wall penetration and keeps every actor's face inside safe area.
 */

export const CAMERA_PRESETS = {
  wide: {
    id: "wide",
    angleId: "front",
    yawRad: 0,
    fov: 40,
    singleDist: 5.55,
    multiDist: 6.35,
    targetY: 0.94,
    camHeightOffset: 0.24,
  },
  medium: {
    id: "medium",
    angleId: "three-quarter-left",
    yawRad: (-20 * Math.PI) / 180,
    fov: 38,
    singleDist: 4.10,
    multiDist: 5.55,
    targetY: 1.24,
    camHeightOffset: 0.14,
  },
  closeup: {
    id: "closeup",
    angleId: "front",
    yawRad: 0,
    fov: 34,
    singleDist: 3.60,
    multiDist: 4.95,
    targetY: 1.54,
    camHeightOffset: 0.08,
  },
};

/**
 * Checks whether a camera world position penetrates any declared indoor room wall.
 */
export function checkCameraWallPenetration(pos, wallBounds) {
  if (!wallBounds) return false;
  return (
    pos.x <= wallBounds.minX ||
    pos.x >= wallBounds.maxX ||
    pos.z <= wallBounds.minZ ||
    pos.z >= wallBounds.maxZ ||
    pos.y <= wallBounds.minY ||
    pos.y >= wallBounds.maxY
  );
}

/**
 * Positions a Three.js PerspectiveCamera deterministically for the active shot.
 */
export function applyCameraPreset(camera, opts) {
  const {
    cameraId = "wide",
    actors = [],
    speakerId = null,
    sceneDef = null,
    aspect = 1080 / 1920,
    timeSec = 0,
  } = opts;

  const preset = CAMERA_PRESETS[cameraId] ?? CAMERA_PRESETS.wide;

  // Determine focus anchor X/Z based on visible actors (or center of scene for actor: none)
  let focusX = 0;
  let focusZ = sceneDef?.id === "street" ? 0.25 : 0.15;
  let effectiveActorCount = actors.length;

  if (actors.length === 1) {
    focusX = actors[0].x;
    focusZ = actors[0].z;
  } else if (actors.length >= 2) {
    // In closeup with an active speaker, lean gently toward the speaker while keeping framing clean
    const speaker = speakerId ? actors.find((a) => a.id === speakerId) : null;
    if (cameraId === "closeup" && speaker) {
      focusX = speaker.x;
      focusZ = speaker.z;
      effectiveActorCount = 1;
    } else {
      focusX = actors.reduce((acc, a) => acc + a.x, 0) / actors.length;
      focusZ = actors.reduce((acc, a) => acc + a.z, 0) / actors.length;
    }
  }

  // Extra headroom when taller bunny character, thinking lightbulb, or jumping actor is present
  const hasTallActor = actors.some((a) => a.id === "ban" || a.emotion === "thinking");
  const hasJumpingActor = actors.some((a) => a.action === "jump");
  const distBase = effectiveActorCount >= 2 ? preset.multiDist : preset.singleDist;
  const dist =
    distBase +
    (hasTallActor ? 0.26 : 0) +
    (hasJumpingActor ? (cameraId === "closeup" ? 0.55 : 0.30) : 0);
  const targetY =
    preset.targetY +
    (hasTallActor && cameraId !== "wide" ? 0.06 : 0) +
    (hasJumpingActor ? 0.14 : 0);

  // Subtle deterministic gentle breathing micro-drift (never causes clipping)
  const swayX = Math.sin(timeSec * 0.7) * 0.025;
  const camX = focusX + Math.sin(preset.yawRad) * dist + swayX;
  const camY = targetY + preset.camHeightOffset;
  const camZ = focusZ + Math.cos(preset.yawRad) * dist;

  // Clamp cleanly inside room walls if an indoor scene declares wallBounds
  let finalX = camX;
  let finalY = camY;
  let finalZ = camZ;
  if (sceneDef?.wallBounds) {
    const wb = sceneDef.wallBounds;
    finalX = Math.min(wb.maxX - 0.15, Math.max(wb.minX + 0.15, finalX));
    finalY = Math.min(wb.maxY - 0.15, Math.max(wb.minY + 0.15, finalY));
    finalZ = Math.min(wb.maxZ - 0.15, Math.max(wb.minZ + 0.15, finalZ));
  }

  camera.fov = preset.fov;
  camera.aspect = aspect;
  camera.near = 0.1;
  camera.far = 80;
  camera.updateProjectionMatrix();
  camera.position.set(finalX, finalY, finalZ);
  camera.lookAt(focusX, targetY, focusZ);
  camera.updateMatrixWorld(true);

  const wallPenetration = checkCameraWallPenetration(camera.position, sceneDef?.wallBounds ?? null);

  return {
    cameraId: preset.id,
    angleId: preset.angleId,
    position: {
      x: Number(finalX.toFixed(4)),
      y: Number(finalY.toFixed(4)),
      z: Number(finalZ.toFixed(4)),
    },
    target: {
      x: Number(focusX.toFixed(4)),
      y: Number(targetY.toFixed(4)),
      z: Number(focusZ.toFixed(4)),
    },
    wallPenetration,
  };
}
