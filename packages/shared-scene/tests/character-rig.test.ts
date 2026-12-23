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
  const targetY = species === "bunny" ? 1.74 : 1.65;
  const dist = species === "bunny" ? 3.55 : 3.12;
  camera.position.set(Math.sin(yawRad) * dist, targetY + 0.04, Math.cos(yawRad) * dist);
  camera.lookAt(0, targetY, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

describe("packages/shared-scene — 2D-in-3D character rig & Section 7 invariants", () => {
  it("paints facial features directly onto head skin (zero protruding 3D eye meshes / eyelid z-fighting) and passes Section 7 across EVERY allowedAngle × emotion", () => {
    for (const charId of Object.keys(CHARACTER_PRESETS)) {
      const preset = CHARACTER_PRESETS[charId]!;
      const rig = createCharacterRig(charId, { disableTextures: true });

      try {
        expect(rig.faceState.faceMode).toBe("painted-head-texture");

        for (const angleId of preset.allowedAngles) {
          const yaw = ANGLE_PRESETS[angleId].cameraYawRad;
          const camera = makeBustCamera(yaw, preset.species);

          for (const emotion of EMOTION_LIST) {
            rig.setPose({ emotion, action: "idle", timeSec: 0, blink: 0, mouthOpen: 0 });
            const report = rig.inspectGeometry(camera);

            expect(report.faceAttachedToHead, `${charId} ${angleId} ${emotion} head attachment`).toBe(true);
            // Regression guard: eliminates 3/4 eye bulge & blink eyelid z-fighting reported in M3a Windows review
            expect(report.hasProtrudingEyeMeshes, `${charId} ${angleId} ${emotion} zero protruding eye meshes`).toBe(false);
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

  it("updates painted facial blink, speech mouth, sleep closure, and thinking lightbulb deterministically", () => {
    const rig = createCharacterRig("meo", { disableTextures: true });
    try {
      rig.setPose({ emotion: "calm", action: "idle", blink: 0, mouthOpen: 0 });
      expect(rig.faceState.blink).toBe(0);
      expect(rig.faceState.mouthOpen).toBe(0);
      expect(rig.parts.lightbulbGroup.visible).toBe(false);

      // Full blink = 1.0 updates painted closed-eye arc with zero 3D lid overlap
      rig.setPose({ emotion: "calm", action: "idle", blink: 1.0, mouthOpen: 0 });
      expect(rig.faceState.blink).toBe(1);

      // Sleep action forces blink = 1.0 even when blink parameter is 0
      rig.setPose({ emotion: "calm", action: "sleep", blink: 0, mouthOpen: 0 });
      expect(rig.faceState.blink).toBe(1);

      // Speech mouthOpen drives painted mouth opening
      rig.setPose({ emotion: "happy", action: "talk", blink: 0, mouthOpen: 0.75 });
      expect(rig.faceState.mouthOpen).toBeCloseTo(0.75, 4);
      expect(rig.parts.lightbulbGroup.visible).toBe(false);

      // Thinking emotion displays the signature idea lightbulb above beanie hat
      rig.setPose({ emotion: "thinking", action: "idle", blink: 0, mouthOpen: 0 });
      expect(rig.parts.lightbulbGroup.visible).toBe(true);
      expect(rig.faceState.lookX).toBeGreaterThan(0);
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
