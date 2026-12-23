/**
 * Deterministic `cartoon-3d` scene runtime implementing Section 10.4:
 *   await window.init(data)
 *   await window.renderFrame(f)
 *
 * Also exports pure helpers (`resolveFrameState`, `createHeadlessStage`) so Vitest
 * can verify multi-character shots, anchor proximity, camera safety, and zero caption
 * overlap directly in Node without needing a headless browser.
 */

import * as THREE from "three";
import { createCharacterRig } from "../../../packages/shared-scene/src/browser/character-rig.mjs";
import {
  deterministicBlink,
  deterministicSpeechMouth,
} from "../../../packages/shared-scene/src/browser/easing.mjs";
import {
  DEFAULT_CAPTION_STYLE,
  drawCaptionsOnCanvas,
  layoutCaptionsForFrame,
} from "../../../packages/shared-scene/src/browser/captions.mjs";
import { buildSceneById } from "./scenes.mjs";
import { applyCameraPreset } from "./cameras.mjs";

const ACTOR_SEEDS = {
  meo: 0.0,
  ban: 1.35,
};

/**
 * Resolves the exact deterministic state for frame `f` purely from `projectData` and `f`.
 */
export function resolveFrameState(projectData, frameIndex) {
  const wordsJson = projectData.wordsJson;
  const fps = projectData.fps ?? wordsJson?.fps ?? 30;
  const f = Math.max(0, Math.floor(frameIndex));
  const timeSec = Number((f / fps).toFixed(4));
  const shots = Array.isArray(wordsJson?.shots) ? wordsJson.shots : [];
  const lines = Array.isArray(wordsJson?.lines) ? wordsJson.lines : [];

  // Locate active shot (last shot if f >= endFrame)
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

  const shotDurationSec = Math.max(0.05, shot.durationSec ?? (shot.endFrame - shot.startFrame) / fps);
  const localTimeSec = Math.max(0, timeSec - shot.startSec);
  const shotProgress = Math.min(1, Math.max(0, localTimeSec / shotDurationSec));

  // Locate active dialogue line and speaking status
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

  // Apply cumulative shot events up to current frame `f`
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
    // Upgrade passive `idle` to animated `talk` while the character is actively speaking
    if (isSpeaking && action === "idle") {
      action = "talk";
    }

    const seed = ACTOR_SEEDS[actor.id] ?? idx * 0.91;
    const blink = action === "sleep" ? 1.0 : deterministicBlink(timeSec, seed);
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
 * Places each actor rig deterministically onto its scene slot / anchor, applies pose,
 * positions camera, computes Section 7 QA + anchor distance + caption layout.
 */
export function createCartoon3dStage(opts = {}) {
  const disableTextures = Boolean(opts.disableTextures);
  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const aspect = width / height;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 80);

  const scenes = {
    bedroom: buildSceneById(THREE, "bedroom", { disableTextures }),
    street: buildSceneById(THREE, "street", { disableTextures }),
  };

  for (const s of Object.values(scenes)) {
    s.group.visible = false;
    scene.add(s.group);
  }

  const rigs = {
    meo: createCharacterRig("meo", { disableTextures }),
    ban: createCharacterRig("ban", { disableTextures }),
  };

  for (const r of Object.values(rigs)) {
    r.root.visible = false;
    scene.add(r.root);
  }

  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();

  function evaluateFrame(projectData, frameIndex) {
    const state = resolveFrameState(projectData, frameIndex);
    const activeScene = scenes[state.sceneId];
    if (!activeScene) {
      throw new Error(`Unknown scene '${state.sceneId}' in shot '${state.shotId}'`);
    }

    // Activate selected scene & background/fog
    for (const [sid, sObj] of Object.entries(scenes)) {
      sObj.group.visible = sid === state.sceneId;
    }
    scene.background = new THREE.Color(activeScene.backgroundColor);
    scene.fog = activeScene.fog;
    activeScene.update(state.timeSec, state.activeEvents);

    // Hide all rigs first
    for (const r of Object.values(rigs)) {
      r.root.visible = false;
    }

    const placedActors = [];
    const anchorChecks = [];

    for (const aState of state.actors) {
      const rig = rigs[aState.id];
      if (!rig) {
        throw new Error(`Unknown actor '${aState.id}' in shot '${state.shotId}'`);
      }

      const slotCoord = activeScene.anchors.slots[aState.slot] ?? activeScene.anchors.slots.center;
      let posX = slotCoord.x;
      let posY = slotCoord.y;
      let posZ = slotCoord.z;
      let yawY = 0;

      // In 2-actor scenes, gently angle actors inward toward each other (within safe 3/4 visibility)
      if (state.actors.length >= 2) {
        if (aState.slot === "left") yawY = 0.14;
        if (aState.slot === "right") yawY = -0.14;
      }

      // Deterministic run traversal along the sidewalk/floor across the shot
      if (aState.action === "run") {
        posX = slotCoord.x + (state.shotProgress - 0.35) * 1.1;
        yawY = 0.22;
      }

      rig.root.visible = true;
      rig.root.position.set(posX, posY, posZ);
      rig.root.rotation.set(0, yawY, 0);
      rig.setPose({
        emotion: aState.emotion,
        action: aState.action,
        timeSec: state.timeSec,
        blink: aState.blink,
        mouthOpen: aState.mouthOpen,
      });
      rig.root.updateMatrixWorld(true);

      placedActors.push({
        id: aState.id,
        slot: aState.slot,
        action: aState.action,
        emotion: aState.emotion,
        x: posX,
        y: posY,
        z: posZ,
        rig,
      });

      // Verify standing foot-to-ground anchor contact (Section 7 anchor check)
      if (aState.action !== "jump" && aState.action !== "run") {
        rig.anchors.leftFoot.getWorldPosition(_vA);
        activeScene.anchors.ground.getWorldPosition(_vB);
        const footGroundDelta = Number(Math.abs(_vA.y - _vB.y).toFixed(4));
        anchorChecks.push({
          actorId: aState.id,
          anchor: "ground",
          deltaY: footGroundDelta,
          ok: footGroundDelta <= 0.03,
        });
      }
    }

    // Apply deterministic camera preset
    const camReport = applyCameraPreset(camera, {
      cameraId: state.cameraId,
      actors: placedActors,
      speakerId: state.speakerId,
      sceneDef: activeScene,
      aspect,
      timeSec: state.timeSec,
    });

    // Run Section 7 geometry inspection on every visible actor
    const actorReports = placedActors.map((pa) => {
      const geom = pa.rig.inspectGeometry(camera);
      return {
        id: pa.id,
        slot: pa.slot,
        action: pa.action,
        emotion: pa.emotion,
        ...geom,
      };
    });

    // Resolve Vietnamese captions avoiding all actor faces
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
      !camReport.wallPenetration &&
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
      camera: camReport,
      actors: actorReports,
      anchorChecks,
      caption,
      captionStyle,
      sceneLayerCount: activeScene.layerCount,
      isOutdoor: activeScene.isOutdoor,
    };
  }

  function dispose() {
    for (const s of Object.values(scenes)) s.dispose();
    for (const r of Object.values(rigs)) r.dispose();
  }

  return {
    scene,
    camera,
    scenes,
    rigs,
    evaluateFrame,
    dispose,
  };
}
