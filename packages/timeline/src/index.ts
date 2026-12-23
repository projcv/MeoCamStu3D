// Word-to-frame timeline conversion — implemented in M2.
export function secondsToFrame(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}
