import type { CharacterEmotion, CharacterRigController, ViewingAngleId } from "../rig-types.ts";

export const EMOTION_LIST: readonly CharacterEmotion[];
export const EMOTION_LABELS_VI: Record<CharacterEmotion, string>;
export const ANGLE_PRESETS: Record<
  ViewingAngleId,
  { id: ViewingAngleId; labelVi: string; cameraYawRad: number }
>;
export const CHARACTER_PRESETS: Record<string, CharacterRigController["preset"]>;
export function getCharacterPreset(characterId: string): CharacterRigController["preset"];
