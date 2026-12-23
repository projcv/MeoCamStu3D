import type * as THREE from "three";

export type CharacterEmotion = "calm" | "happy" | "surprised" | "scared" | "thinking";
export type CharacterAction = "idle" | "talk" | "sleep" | "jump" | "run" | "wave";
export type ViewingAngleId = "front" | "three-quarter-left" | "three-quarter-right";

export type Vec3Tuple = [number, number, number];

export interface NoodleLimbPoseOverride {
  mid?: Vec3Tuple;
  end?: Vec3Tuple;
}

export interface NoodleLimbCurveState {
  p0: Vec3Tuple;
  p1: Vec3Tuple;
  p2: Vec3Tuple;
}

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
  noodleArms?: {
    left?: NoodleLimbPoseOverride;
    right?: NoodleLimbPoseOverride;
  };
  noodleLegs?: {
    left?: NoodleLimbPoseOverride;
    right?: NoodleLimbPoseOverride;
  };
}

export interface FaceGeometryInspection {
  ok: boolean;
  faceAttachedToHead: boolean;
  hasProtrudingEyeMeshes: boolean;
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
  limbStyle: "noodle";
  preset: {
    id: string;
    displayName: string;
    subtitleVi: string;
    species: string;
    allowedAngles: ViewingAngleId[];
  };
  root: THREE.Group;
  faceState: {
    emotion: string;
    blink: number;
    mouthOpen: number;
    lookX: number;
    lookY: number;
    faceMode: string;
  };
  noodleState: {
    leftArm: NoodleLimbCurveState;
    rightArm: NoodleLimbCurveState;
    leftLeg: NoodleLimbCurveState;
    rightLeg: NoodleLimbCurveState;
  };
  parts: {
    bodyGroup: THREE.Group;
    torsoGroup: THREE.Group;
    headGroup: THREE.Group;
    headMesh: THREE.Mesh;
    hatGroup: THREE.Group;
    leftEar: THREE.Group;
    rightEar: THREE.Group;
    lightbulbGroup: THREE.Group;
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
