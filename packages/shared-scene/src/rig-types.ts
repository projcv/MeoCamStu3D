import type * as THREE from "three";

export type CharacterEmotion = "calm" | "happy" | "surprised" | "scared" | "thinking";
export type CharacterAction = "idle" | "talk" | "sleep" | "jump" | "run" | "wave";
export type ViewingAngleId = "front" | "three-quarter-left" | "three-quarter-right";

export interface CharacterPoseOptions {
  emotion?: CharacterEmotion;
  action?: CharacterAction;
  timeSec?: number;
  blink?: number;
  mouthOpen?: number;
  headYaw?: number;
  headPitch?: number;
  lookX?: number;
  lookY?: number;
}

export interface FaceGeometryInspection {
  ok: boolean;
  faceAttachedToHead: boolean;
  allFeaturesFacingCamera: boolean;
  featuresInFront: {
    leftEye: boolean;
    rightEye: boolean;
    nose: boolean;
    mouth: boolean;
  };
  faceBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  insideSafeArea: boolean;
  groundOffsetY: number;
  worldHeight: number;
}

export interface CharacterRigController {
  id: string;
  preset: {
    id: string;
    displayName: string;
    subtitleVi: string;
    species: string;
    allowedAngles: ViewingAngleId[];
  };
  root: THREE.Group;
  parts: {
    bodyGroup: THREE.Group;
    torsoGroup: THREE.Group;
    headGroup: THREE.Group;
    leftEar: THREE.Group;
    rightEar: THREE.Group;
    muzzleGroup: THREE.Group;
    leftEye: {
      group: THREE.Group;
      upperLidPivot: THREE.Group;
      lowerLidPivot: THREE.Group;
      anchor: THREE.Object3D;
    };
    rightEye: {
      group: THREE.Group;
      upperLidPivot: THREE.Group;
      lowerLidPivot: THREE.Group;
      anchor: THREE.Object3D;
    };
    leftBrow: THREE.Mesh;
    rightBrow: THREE.Mesh;
    nose: THREE.Mesh;
    mouthGroup: THREE.Group;
    openMouthGroup: THREE.Group;
    closedLipGroup: THREE.Group;
    mouthCavity: THREE.Mesh;
    tongue: THREE.Mesh;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    tailGroup: THREE.Group;
  };
  anchors: {
    leftHand: THREE.Object3D;
    rightHand: THREE.Object3D;
    leftFoot: THREE.Object3D;
    rightFoot: THREE.Object3D;
    headTop: THREE.Object3D;
    chinBottom: THREE.Object3D;
    faceCenter: THREE.Object3D;
    leftEye: THREE.Object3D;
    rightEye: THREE.Object3D;
    nose: THREE.Object3D;
    mouth: THREE.Object3D;
  };
  setPose(pose?: CharacterPoseOptions): void;
  inspectGeometry(camera: THREE.Camera): FaceGeometryInspection;
  dispose(): void;
}
