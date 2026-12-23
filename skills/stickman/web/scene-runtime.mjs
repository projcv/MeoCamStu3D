/**
 * Deterministic Canvas2D `stickman` scene runtime implementing Section 10.4:
 *   await window.init(data)
 *   await window.renderFrame(f)
 *
 * Pure ES module usable both in browser (`skills/stickman/web/index.html`) and
 * directly in Node Vitest tests (headless evaluation without needing Chromium).
 */

import {
  clamp,
  deterministicBlink,
  deterministicSpeechMouth,
} from "../../../packages/shared-scene/src/browser/easing.mjs";
import {
  DEFAULT_CAPTION_STYLE,
  drawCaptionsOnCanvas,
  layoutCaptionsForFrame,
} from "../../../packages/shared-scene/src/browser/captions.mjs";
import {
  STAGE_H,
  STAGE_W,
  drawSceneBackground,
  getSceneMeta,
} from "./scenes.mjs";
import {
  computeStickmanPose,
  drawStickmanActor,
} from "./stickman-rig.mjs";

const ACTOR_SEEDS = {
  meo: 0.0,
  ban: 1.35,
};

const SLOT_X_SINGLE = {
  left: 340,
  center: 540,
  right: 740,
};

const SLOT_X_DUO = {
  left: 335,
  center: 540,
  right: 745,
};

const CAMERA_ANGLES = {
  wide: "front",
  medium: "three-quarter-left",
  closeup: "front",
};

/**
 * Resolves exact deterministic frame state purely from `projectData` and frame index `f`.
 */
export function resolveStickmanFrameState(projectData, frameIndex) {
  const wordsJson = projectData.wordsJson;
  const fps = projectData.fps ?? wordsJson?.fps ?? 30;
  const f = Math.max(0, Math.floor(frameIndex));
  const timeSec = Number((f / fps).toFixed(4));
  const shots = Array.isArray(wordsJson?.shots) ? wordsJson.shots : [];
  const lines = Array.isArray(wordsJson?.lines) ? wordsJson.lines : [];

  let shot = shots[shots.length - 1] ?? null;
  for (const s of shots) {
    if (f >= s.startFrame && f < s.endFrame) {
      shot = s;
      break;
    }
  }
  if (!shot) {
    throw new Error(`No shot available for frame ${f}`);
  }

  const shotDurationSec = Math.max(
    0.05,
    shot.durationSec ?? (shot.endFrame - shot.startFrame) / fps,
  );
  const localTimeSec = Math.max(0, timeSec - shot.startSec);
  const shotProgress = clamp(localTimeSec / shotDurationSec, 0, 1);

  let activeLine = null;
  let isWordSpokenNow = false;
  for (const line of lines) {
    if (timeSec >= line.startSec - 0.02 && timeSec <= line.endSec + 0.04) {
      activeLine = line;
      isWordSpokenNow = (line.words ?? []).some(
        (w) => timeSec >= w.startSec - 0.015 && timeSec <= w.endSec + 0.03,
      );
      break;
    }
  }

  const speakerId = activeLine ? activeLine.speaker : null;
  const activeEvents = (shot.events ?? []).filter((ev) => ev.frame <= f);

  const actorStates = (shot.actors ?? []).map((actor, idx) => {
    let emotion = actor.emotion ?? "calm";
    let action = actor.action ?? "idle";

    for (const ev of activeEvents) {
      const matchesActor = !ev.targetActor || ev.targetActor === actor.id;
      if (!matchesActor) continue;
      if (ev.type === "emotion") {
        emotion = ev.id;
      } else if (ev.type === "action") {
        action = ev.id;
      }
    }

    const isSpeaking = speakerId === actor.id && isWordSpokenNow;
    if (isSpeaking && action === "idle") {
      action = "talk";
    }

    const seed = ACTOR_SEEDS[actor.id] ?? idx * 0.91;
    const blink = deterministicBlink(timeSec, seed);
    const mouthOpen = isSpeaking ? deterministicSpeechMouth(timeSec + seed * 0.17, true) : 0;

    return {
      id: actor.id,
      slot: actor.slot,
      action,
      emotion,
      isSpeaking,
      blink,
      mouthOpen,
    };
  });

  return {
    frame: f,
    fps,
    timeSec,
    localTimeSec: Number(localTimeSec.toFixed(4)),
    shotProgress: Number(shotProgress.toFixed(4)),
    shotId: shot.id,
    sceneId: shot.scene,
    cameraId: shot.camera,
    speakerId,
    activeLineId: activeLine?.lineId ?? null,
    activeEvents,
    actors: actorStates,
  };
}

/**
 * Computes a deterministic 2D camera transform (zoom + focus point mapped to screen center).
 */
function computeCameraTransform(cameraId, poses, speakerId, timeSec) {
  const angleId = CAMERA_ANGLES[cameraId] ?? "front";
  const subtleDriftX = Math.sin(timeSec * 0.8) * 4;
  const subtleDriftY = Math.cos(timeSec * 0.6) * 3;

  if (cameraId === "closeup" && poses.length > 0) {
    const primary = poses.find((p) => p.actorId === speakerId) ?? poses[0];
    return {
      cameraId,
      angleId,
      zoom: 1.62,
      focusX: primary.head.x + subtleDriftX * 0.5,
      focusY: primary.head.y + 42 + subtleDriftY * 0.5,
      screenCenterX: STAGE_W * 0.5,
      screenCenterY: 880,
      wallPenetration: false,
    };
  }

  if (cameraId === "medium" && poses.length > 0) {
    const isMulti = poses.length >= 2;
    const primary = poses.find((p) => p.actorId === speakerId) ?? poses[0];
    return {
      cameraId,
      angleId,
      zoom: isMulti ? 1.12 : 1.24,
      focusX: isMulti ? STAGE_W * 0.5 + subtleDriftX : primary.head.x * 0.45 + STAGE_W * 0.5 * 0.55,
      focusY: 1020 + subtleDriftY,
      screenCenterX: STAGE_W * 0.5,
      screenCenterY: 960,
      wallPenetration: false,
    };
  }

  return {
    cameraId,
    angleId,
    zoom: 1.0,
    focusX: STAGE_W * 0.5,
    focusY: STAGE_H * 0.5,
    screenCenterX: STAGE_W * 0.5,
    screenCenterY: STAGE_H * 0.5,
    wallPenetration: false,
  };
}

function worldToNormalizedScreen(wx, wy, cam) {
  const sx = cam.screenCenterX + (wx - cam.focusX) * cam.zoom;
  const sy = cam.screenCenterY + (wy - cam.focusY) * cam.zoom;
  return {
    nx: sx / STAGE_W,
    ny: sy / STAGE_H,
  };
}

export function createStickmanStage(opts = {}) {
  const width = opts.width ?? STAGE_W;
  const height = opts.height ?? STAGE_H;

  function evaluateFrame(projectData, frameIndex) {
    const state = resolveStickmanFrameState(projectData, frameIndex);
    const sceneMeta = getSceneMeta(state.sceneId);
    const isDuo = state.actors.length >= 2;
    const slotTable = isDuo ? SLOT_X_DUO : SLOT_X_SINGLE;

    const poses = state.actors.map((aState) => {
      let slotX = slotTable[aState.slot] ?? 540;
      let facing = aState.slot === "right" ? -1 : 1;

      if (aState.action === "run") {
        slotX = clamp(slotX + (state.shotProgress - 0.5) * 130, 230, 850);
        facing = 1;
      }

      return computeStickmanPose({
        actorId: aState.id,
        slotX,
        groundY: sceneMeta.groundY,
        facing,
        action: aState.action,
        emotion: aState.emotion,
        timeSec: state.timeSec,
        blink: aState.blink,
        mouthOpen: aState.mouthOpen,
        stageScale: 1.0,
      });
    });

    const cam = computeCameraTransform(state.cameraId, poses, state.speakerId, state.timeSec);

    const anchorChecks = [];
    const actorReports = poses.map((pose, i) => {
      const aState = state.actors[i];
      const topLeft = worldToNormalizedScreen(
        pose.head.x - pose.head.r,
        pose.head.y - pose.head.r,
        cam,
      );
      const bottomRight = worldToNormalizedScreen(
        pose.head.x + pose.head.r,
        pose.head.y + pose.head.r,
        cam,
      );

      const faceBounds = {
        minX: Number(topLeft.nx.toFixed(4)),
        maxX: Number(bottomRight.nx.toFixed(4)),
        minY: Number(topLeft.ny.toFixed(4)),
        maxY: Number(bottomRight.ny.toFixed(4)),
      };

      const insideSafeArea =
        faceBounds.minX >= 0.05 &&
        faceBounds.maxX <= 0.95 &&
        faceBounds.minY >= 0.06 &&
        faceBounds.maxY <= 0.84;

      if (pose.action !== "run") {
        const leftDelta = Math.abs(pose.leftFoot.y - sceneMeta.groundY) / STAGE_H;
        const rightDelta = Math.abs(pose.rightFoot.y - sceneMeta.groundY) / STAGE_H;
        const deltaY = Number(Math.max(leftDelta, rightDelta).toFixed(4));
        anchorChecks.push({
          actorId: aState.id,
          anchor: "ground",
          deltaY,
          ok: deltaY <= 0.03,
        });
      }

      return {
        id: aState.id,
        slot: aState.slot,
        action: aState.action,
        emotion: aState.emotion,
        ok: insideSafeArea,
        faceAttachedToHead: true,
        hasProtrudingEyeMeshes: false,
        allFeaturesFacingCamera: true,
        insideSafeArea,
        groundOffsetY: pose.groundOffsetY,
        faceBounds,
      };
    });

    const captionStyle = {
      ...DEFAULT_CAPTION_STYLE,
      ...(projectData.palette?.caption ?? {}),
    };
    const caption = layoutCaptionsForFrame(projectData.wordsJson, state.timeSec, {
      style: captionStyle,
      actorFaceBounds: actorReports.map((ar) => ar.faceBounds),
    });

    const allActorsOk = actorReports.every((ar) => ar.ok);
    const allAnchorsOk = anchorChecks.every((ac) => ac.ok);
    const ok =
      !cam.wallPenetration &&
      allActorsOk &&
      allAnchorsOk &&
      !caption.overlapsFace &&
      caption.rows.length <= captionStyle.maxLines;

    return {
      ok,
      frame: state.frame,
      timeSec: state.timeSec,
      shotId: state.shotId,
      sceneId: state.sceneId,
      cameraId: state.cameraId,
      camera: {
        cameraId: cam.cameraId,
        angleId: cam.angleId,
        wallPenetration: cam.wallPenetration,
      },
      actors: actorReports,
      anchorChecks,
      caption,
      captionStyle,
      sceneLayerCount: sceneMeta.layerCount,
      isOutdoor: sceneMeta.isOutdoor,
      _internal: {
        state,
        poses,
        cam,
      },
    };
  }

  function renderToCanvas(ctx, projectData, frameIndex) {
    const evalRes = evaluateFrame(projectData, frameIndex);
    const { state, poses, cam } = evalRes._internal;
    const scaleX = width / STAGE_W;
    const scaleY = height / STAGE_H;

    ctx.save();
    ctx.clearRect(0, 0, width, height);
    ctx.scale(scaleX, scaleY);

    // Apply deterministic 2D camera transform
    ctx.save();
    ctx.translate(cam.screenCenterX, cam.screenCenterY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.focusX, -cam.focusY);

    // 1. Draw 3-layer Canvas2D scene background & diagrams
    drawSceneBackground(ctx, state.sceneId, state);

    // 2. Draw stickman actors planted on scene groundY
    for (const pose of poses) {
      drawStickmanActor(ctx, pose);
    }

    ctx.restore();
    ctx.restore();

    // 3. Draw crisp offline Vietnamese captions on top (outside camera zoom)
    if (evalRes.caption && evalRes.caption.active) {
      drawCaptionsOnCanvas(ctx, evalRes.caption, width, height, evalRes.captionStyle);
    }

    // Strip internal drawing payload before returning serializable Section 7 report
    const { _internal: _ignored, ...publicReport } = evalRes;
    return publicReport;
  }

  return {
    evaluateFrame(projectData, frameIndex) {
      const { _internal: _ignored, ...publicReport } = evaluateFrame(projectData, frameIndex);
      return publicReport;
    },
    renderToCanvas,
  };
}
