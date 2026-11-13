import { describe, expect, it } from 'vitest';
import { looseKey, matchesLoose, normalizeWord, stripDiacritics } from '@/lib/normalizeWord';

describe('stripDiacritics', () => {
  it('removes Vietnamese tone marks and accents', () => {
    expect(stripDiacritics('giảm nhẹ')).toBe('giam nhe');
    expect(stripDiacritics('Tiếng Việt')).toBe('Tieng Viet');
    expect(stripDiacritics('phát triển bền vững')).toBe('phat trien ben vung');
  });

  it('maps đ and Đ to plain d', () => {
    expect(stripDiacritics('đa dạng')).toBe('da dang');
    expect(stripDiacritics('Đồng Nai')).toBe('Dong Nai');
  });

  it('leaves ASCII and already plain text untouched', () => {
    expect(stripDiacritics('mitigate')).toBe('mitigate');
    expect(stripDiacritics('/ˈmɪt.ɪ.ɡeɪt/')).toBe('/ˈmɪt.ɪ.ɡeɪt/');
  });

  it('handles precomposed and decomposed input the same way', () => {
    const composed = 'ế'; // U+1EBF
    const decomposed = 'ế';
    expect(stripDiacritics(composed)).toBe('e');
    expect(stripDiacritics(decomposed)).toBe('e');
  });
});

describe('looseKey', () => {
  it('lowercases, trims, collapses whitespace and strips accents', () => {
    expect(looseKey('  Giảm   Nhẹ ')).toBe('giam nhe');
    expect(normalizeWord('  Giảm   Nhẹ ')).toBe('giảm nhẹ');
  });
});

describe('matchesLoose', () => {
  it('finds accented text with an unaccented query', () => {
    expect(matchesLoose('giảm nhẹ, làm dịu bớt', 'giam nhe')).toBe(true);
    expect(matchesLoose('giảm nhẹ', 'nhe')).toBe(true);
  });

  it('finds unaccented text with an accented query', () => {
    expect(matchesLoose('giam nhe', 'giảm')).toBe(true);
  });

  it('ignores case', () => {
    expect(matchesLoose('Mitigate', 'MITI')).toBe(true);
  });

  it('rejects non-matches and missing haystacks', () => {
    expect(matchesLoose('giảm nhẹ', 'tang')).toBe(false);
    expect(matchesLoose(undefined, 'a')).toBe(false);
    expect(matchesLoose(null, 'a')).toBe(false);
  });

  it('treats an empty or blank query as matching everything', () => {
    expect(matchesLoose('anything', '')).toBe(true);
    expect(matchesLoose('anything', '   ')).toBe(true);
    expect(matchesLoose(undefined, '')).toBe(true);
  });
});
