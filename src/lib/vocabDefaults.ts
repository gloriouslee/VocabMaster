/**
 * Defaults shared by every place that creates a vocabulary row. The database
 * applies the same level when a row arrives without one, so the client and
 * the server never disagree about what "no level" means.
 */
export const DEFAULT_LEVEL = 'Band 6.5';

/** Rough CEFR → IELTS band midpoints (British Council comparison table). */
const CEFR_TO_BAND: Record<string, string> = {
  a1: 'Band 2.0',
  a2: 'Band 3.0',
  b1: 'Band 4.5',
  b2: 'Band 6.0',
  c1: 'Band 7.5',
  c2: 'Band 8.5',
};

/**
 * Turns the many ways people write a level ("7", "band7", "IELTS 6,5", "B2")
 * into the canonical "Band 7.0" form, so filters and distractor picking can
 * compare levels. Anything it does not recognise is kept as typed, and an
 * empty value stays empty so callers can apply DEFAULT_LEVEL themselves.
 */
export function normalizeLevel(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) return '';

  const cefr = CEFR_TO_BAND[value.toLowerCase()];
  if (cefr) return cefr;

  const band = /^(?:ielts|band)?\s*(\d(?:[.,]\d)?)\s*\+?$/i.exec(value);
  if (band) {
    const number = Number(band[1].replace(',', '.'));
    if (number >= 1 && number <= 9) {
      // IELTS bands move in half steps, so 6.7 becomes 6.5 and 6.8 becomes 7.0.
      return `Band ${(Math.round(number * 2) / 2).toFixed(1)}`;
    }
  }
  return value;
}
