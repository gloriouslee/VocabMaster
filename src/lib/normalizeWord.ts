export function normalizeWord(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * Removes accents and tone marks so "giảm nhẹ" and "giam nhe" compare equal.
 * NFD splits each letter from its marks; đ/Đ are separate letters, not marked
 * d's, so they are mapped by hand.
 */
export function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/** Lowercased, accent-free, whitespace-collapsed form used for loose matching. */
export function looseKey(value: string): string {
  return stripDiacritics(normalizeWord(value));
}

/**
 * Accent-insensitive, case-insensitive "contains" check. An empty needle
 * matches everything, so callers can pass the raw search box value.
 */
export function matchesLoose(haystack: string | null | undefined, needle: string): boolean {
  const query = looseKey(needle);
  if (!query) return true;
  if (!haystack) return false;
  return looseKey(haystack).includes(query);
}
