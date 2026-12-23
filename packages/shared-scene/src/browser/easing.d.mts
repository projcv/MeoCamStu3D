export function clamp(value: number, min: number, max: number): number;
export function lerp(a: number, b: number, t: number): number;
export function smoothstep(edge0: number, edge1: number, x: number): number;
export function easeOutBack(t: number): number;
export function easeInOutQuad(t: number): number;
export function deterministicBlink(timeSec: number, seedOffset?: number): number;
export function deterministicSpeechMouth(
  timeSec: number,
  isSpeaking: boolean,
  seedOffset?: number,
): number;
