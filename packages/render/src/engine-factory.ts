import type { SkillManifest } from "@meocam/schema";
import { PlaywrightRenderEngine } from "./playwright-engine.ts";
import { RemotionRenderEngine } from "./remotion-engine.ts";
import type { RenderEngine } from "./types.ts";

/**
 * Selects the appropriate RenderEngine implementation for a skill's declared `engine` field
 * in `skills/<id>/skill.json` (PLAN.md Sections 6 & 10.4).
 */
export function createRenderEngineForSkill(engine: SkillManifest["engine"]): RenderEngine {
  switch (engine) {
    case "remotion":
      return new RemotionRenderEngine();
    case "playwright":
    case "hyperframes":
    default:
      return new PlaywrightRenderEngine();
  }
}
