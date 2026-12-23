import type { CharacterRigController } from "../rig-types.ts";

export function createCharacterRig(
  characterId?: string,
  opts?: { disableTextures?: boolean },
): CharacterRigController;
