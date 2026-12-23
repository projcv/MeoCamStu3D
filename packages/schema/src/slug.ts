const SAFE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 64;

/**
 * Validates that a slug is a safe single-segment lowercase ASCII identifier
 * with zero path traversal or platform-reserved characters.
 */
export function isSafeSlug(slug: string): boolean {
  if (!slug || slug.length > MAX_SLUG_LENGTH) return false;
  if (slug.includes("..") || slug.includes("/") || slug.includes("\\")) return false;
  return SAFE_SLUG_PATTERN.test(slug);
}

/**
 * Converts arbitrary Vietnamese/Unicode text to a safe ASCII slug (Section 12):
 * - Maps đ/Đ -> d
 * - Strips diacritics via NFD
 * - Collapses non-alphanumeric runs to '-'
 * - Deduplicates against existingSlugs with -2, -3, ...
 */
export function toSafeSlug(input: string, existingSlugs?: Iterable<string>): string {
  const normalized = input
    .normalize("NFC")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");

  const base = normalized.length > 0 ? normalized : "video";
  if (!existingSlugs) {
    return base;
  }

  const taken = new Set(Array.from(existingSlugs, (s) => s.toLowerCase()));
  if (!taken.has(base)) {
    return base;
  }

  let suffix = 2;
  while (suffix < 10_000) {
    const suffixText = `-${suffix}`;
    const trimmedBase = base.slice(0, MAX_SLUG_LENGTH - suffixText.length).replace(/-+$/g, "");
    const candidate = `${trimmedBase || "video"}${suffixText}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
    suffix += 1;
  }

  throw new Error(`Unable to allocate unique slug for base '${base}'`);
}
