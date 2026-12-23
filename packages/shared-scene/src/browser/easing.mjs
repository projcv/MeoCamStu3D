export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1);
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function easeInOutQuad(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Pure deterministic natural blink curve (0 = open, 1 = fully closed) computed
 * solely from timeSec so any frame f can be rendered independently.
 */
export function deterministicBlink(timeSec, seedOffset = 0) {
  const cycle = 3.4;
  const local = ((timeSec + seedOffset * 1.17) % cycle + cycle) % cycle;
  const blinkDur = 0.16;
  const blinkStart = cycle - blinkDur - 0.12;
  if (local < blinkStart || local > blinkStart + blinkDur) {
    return 0;
  }
  const u = (local - blinkStart) / blinkDur;
  return Math.sin(u * Math.PI);
}

/**
 * Pure deterministic speech mouth-open value (0..1) when speaking at timeSec.
 */
export function deterministicSpeechMouth(timeSec, isSpeaking, seedOffset = 0) {
  if (!isSpeaking) return 0;
  const t = timeSec + seedOffset * 0.37;
  const primary = Math.abs(Math.sin(t * 14.5));
  const secondary = 0.5 + 0.5 * Math.sin(t * 23.2 + 0.9);
  return clamp(0.18 + primary * 0.58 + secondary * 0.2, 0, 0.95);
}
