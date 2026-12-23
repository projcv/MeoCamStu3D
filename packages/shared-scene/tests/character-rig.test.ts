import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  ANGLE_PRESETS,
  CHARACTER_PRESETS,
  EMOTION_LIST,
  createCharacterRig,
  deterministicBlink,
  deterministicSpeechMouth,
  resolveSharedSceneAsset,
} from "../src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..", "..", "..");

function makeBustCamera(yawRad: number, species: string): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
  const targetY = species === "bunny" ? 1.70 : 1.60;
  const dist = species === "bunny" ? 3.35 : 2.85;
  camera.position.set(Math.sin(yawRad) * dist, targetY + 0.04, Math.cos(yawRad) * dist);
  camera.lookAt(0, targetY, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

describe("packages/shared-scene — 3D character rig & Section 7 invariants", () => {
  it("attaches all face parts to headGroup, grounds feet at y=0, and passes face-bounds checks across EVERY allowedAngle × emotion for both meo and ban", () => {
    for (const charId of Object.keys(CHARACTER_PRESETS)) {
      const preset = CHARACTER_PRESETS[charId]!;
      const rig = createCharacterRig(charId, { disableTextures: true });

      try {
        for (const angleId of preset.allowedAngles) {
          const yaw = ANGLE_PRESETS[angleId].cameraYawRad;
          const camera = makeBustCamera(yaw, preset.species);

          for (const emotion of EMOTION_LIST) {
            rig.setPose({ emotion, action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });
            const report = rig.inspectGeometry(camera);

            expect(report.faceAttachedToHead, `${charId} ${angleId} ${emotion} head attachment`).toBe(true);
            expect(report.allFeaturesFacingCamera, `${charId} ${angleId} ${emotion} facing camera`).toBe(true);
            expect(report.insideSafeArea, `${charId} ${angleId} ${emotion} safe area`).toBe(true);
            expect(report.ok, `${charId} ${angleId} ${emotion} overall`).toBe(true);
            expect(Math.abs(report.groundOffsetY)).toBeLessThanOrEqual(0.015);
          }
        }
      } finally {
        rig.dispose();
      }
    }
  });

  it("closes eyelids smoothly on blink and opens mouth cavity + tongue smoothly on speech mouthOpen", () => {
    const rig = createCharacterRig("meo", { disableTextures: true });
    try {
      rig.setPose({ emotion: "calm", blink: 0, mouthOpen: 0 });
      const openUpperRot = rig.parts.leftEye.upperLidPivot.rotation.x;
      expect(rig.parts.openMouthGroup.visible).toBe(false);

      rig.setPose({ emotion: "calm", blink: 1, mouthOpen: 0 });
      const closedUpperRot = rig.parts.leftEye.upperLidPivot.rotation.x;
      expect(closedUpperRot).toBeGreaterThan(openUpperRot + 0.5);

      rig.setPose({ emotion: "calm", blink: 0, mouthOpen: 0.75 });
      expect(rig.parts.openMouthGroup.visible).toBe(true);
      expect(rig.parts.openMouthGroup.scale.y).toBeGreaterThan(0.7);
    } finally {
      rig.dispose();
    }
  });

  it("supports all 6 catalog actions deterministically and exposes world-space hand/foot anchors", () => {
    const rig = createCharacterRig("meo", { disableTextures: true });
    const actions = ["idle", "talk", "sleep", "jump", "run", "wave"] as const;
    try {
      for (const action of actions) {
        rig.setPose({ emotion: "happy", action, timeSec: 0.35 });
        rig.root.updateMatrixWorld(true);
        const handPos1 = new THREE.Vector3();
        const footPos1 = new THREE.Vector3();
        rig.anchors.rightHand.getWorldPosition(handPos1);
        rig.anchors.leftFoot.getWorldPosition(footPos1);

        // Re-applying exact same pose must yield identical world coordinates (determinism)
        rig.setPose({ emotion: "happy", action, timeSec: 0.35 });
        rig.root.updateMatrixWorld(true);
        const handPos2 = new THREE.Vector3();
        rig.anchors.rightHand.getWorldPosition(handPos2);
        expect(handPos2.distanceTo(handPos1)).toBeLessThan(1e-6);

        if (action === "wave") {
          // Right hand raised above shoulder when waving
          expect(handPos1.y).toBeGreaterThan(1.0);
        }
        if (action === "idle") {
          expect(Math.abs(footPos1.y)).toBeLessThan(0.015);
        }
      }
    } finally {
      rig.dispose();
    }
  });

  it("computes deterministic blink and speech mouth curves solely from timeSec", () => {
    expect(deterministicBlink(0)).toBe(0);
    // Peak of blink around 3.4 - 0.12 - 0.08 = 3.20s
    expect(deterministicBlink(3.2)).toBeGreaterThan(0.9);
    expect(deterministicBlink(3.2)).toBe(deterministicBlink(3.2));

    expect(deterministicSpeechMouth(0.5, false)).toBe(0);
    expect(deterministicSpeechMouth(0.5, true)).toBeGreaterThan(0.15);
    expect(deterministicSpeechMouth(0.5, true)).toBeLessThanOrEqual(0.95);
  });

  it("strictly whitelists only local http://meocam.local assets and blocks external URLs or path traversal", () => {
    expect(resolveSharedSceneAsset("http://meocam.local/three.module.js", workspaceRoot).allowed).toBe(true);
    expect(resolveSharedSceneAsset("http://meocam.local/three.core.js", workspaceRoot).allowed).toBe(true);
    expect(resolveSharedSceneAsset("http://meocam.local/three-addons/RoomEnvironment.js", workspaceRoot).allowed).toBe(true);
    expect(resolveSharedSceneAsset("http://meocam.local/shared-scene/character-rig.mjs", workspaceRoot).allowed).toBe(true);

    // Must block external hosts, unknown files, and traversal attempts
    expect(resolveSharedSceneAsset("https://cdn.jsdelivr.net/npm/three/build/three.module.js", workspaceRoot).allowed).toBe(false);
    expect(resolveSharedSceneAsset("http://meocam.local/shared-scene/../../package.json", workspaceRoot).allowed).toBe(false);
    expect(resolveSharedSceneAsset("http://meocam.local/unknown.js", workspaceRoot).allowed).toBe(false);
  });
});
