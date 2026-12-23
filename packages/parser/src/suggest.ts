function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const chA = a[i - 1];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = chA === b[j - 1] ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j] ?? 0;
    }
  }

  return prev[b.length] ?? Math.max(a.length, b.length);
}

/**
 * Returns the nearest valid candidate to badValue using Levenshtein distance.
 * Never guesses silently; intended solely for diagnostic hints (Section 9.3).
 */
export function findNearestValid(badValue: string, validValues: Iterable<string>): string | undefined {
  const candidates = Array.from(validValues);
  if (candidates.length === 0) return undefined;

  const needle = badValue.trim().toLowerCase();
  let bestCandidate: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const dist = levenshtein(needle, candidate.toLowerCase());
    if (dist < bestDistance) {
      bestDistance = dist;
      bestCandidate = candidate;
    }
  }

  const maxAllowed = Math.max(3, Math.ceil(Math.max(needle.length, bestCandidate?.length ?? 0) * 0.6));
  if (bestDistance <= maxAllowed) {
    return bestCandidate;
  }
  return candidates[0];
}
