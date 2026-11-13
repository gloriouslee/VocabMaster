import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HAN_SCRIPT,
  REPEAT_TAP_MS,
  SLOW_RATE,
  autoSpeakEnabled,
  chineseTestText,
  detectLanguage,
  findVoice,
  isRepeatTap,
  languageForText,
  missingVoiceMessage,
  speechRate,
  summariseVoices,
  type VoiceLike,
} from '@/lib/speech';

const voice = (lang: string, name = lang, localService = true): VoiceLike => ({ lang, name, localService });

describe('detectLanguage', () => {
  it('recognises the script of a word or sentence', () => {
    expect(detectLanguage('sustainable')).toBe('en');
    expect(detectLanguage('可持续的')).toBe('zh');
    expect(detectLanguage('我今天学习了很多新单词。')).toBe('zh');
    expect(detectLanguage('持続可能な')).toBe('ja');
    expect(detectLanguage('こんにちは')).toBe('ja');
    expect(detectLanguage('지속 가능한')).toBe('ko');
  });

  it('treats mixed text with Chinese characters as Chinese and plain symbols as English', () => {
    expect(detectLanguage('iPhone 手机')).toBe('zh');
    expect(detectLanguage('123 !?')).toBe('en');
    expect(detectLanguage('')).toBe('en');
  });

  it('recognises rare characters outside the BMP (CJK Extension B and later)', () => {
    expect(detectLanguage('\u{20000}')).toBe('zh');
    expect(HAN_SCRIPT.test('\u{2a700}')).toBe(true);
    expect(HAN_SCRIPT.test('a')).toBe(false);
  });
});

describe('findVoice', () => {
  it('prefers an exact match and understands different spellings of the tag', () => {
    const voices = [voice('en-US'), voice('zh_TW'), voice('zh-CN', 'Mandarin')];
    expect(findVoice(voices, 'zh-CN')?.name).toBe('Mandarin');
    expect(findVoice(voices, 'zh-TW')?.lang).toBe('zh_TW');
  });

  it('does not let an installed fallback voice shadow an exact regional match', () => {
    const voices = [voice('zh-TW', 'Local Taiwan', true), voice('zh-CN', 'Network China', false)];
    expect(findVoice(voices, 'zh-CN')?.name).toBe('Network China');
  });

  it('understands Android and Apple style tags', () => {
    expect(findVoice([voice('cmn-CN')], 'zh-CN')).toBeDefined();
    expect(findVoice([voice('zh-Hans')], 'zh-CN')).toBeDefined();
    expect(findVoice([voice('yue-HK')], 'zh-HK')).toBeDefined();
    expect(findVoice([voice('zh-Hant')], 'zh-TW')).toBeDefined();
  });

  it('falls back to another Chinese voice rather than nothing', () => {
    expect(findVoice([voice('zh-TW')], 'zh-CN')?.lang).toBe('zh-TW');
    expect(findVoice([voice('en-GB')], 'en-US')?.lang).toBe('en-GB');
  });

  it('never returns a voice of a different language', () => {
    expect(findVoice([voice('en-US'), voice('ja-JP')], 'zh-CN')).toBeUndefined();
    expect(findVoice([], 'ko-KR')).toBeUndefined();
  });

  it('prefers voices installed on the device over network voices', () => {
    const voices = [voice('zh-CN', 'Network', false), voice('zh-CN', 'Local', true)];
    expect(findVoice(voices, 'zh-CN')?.name).toBe('Local');
  });
});

describe('languageForText', () => {
  it('uses the chosen accent for English and the chosen variant for Chinese', () => {
    expect(languageForText('hello', 'en-GB', 'zh-TW')).toBe('en-GB');
    expect(languageForText('你好', 'en-GB', 'zh-TW')).toBe('zh-TW');
    expect(languageForText('こんにちは', 'en-US', 'zh-CN')).toBe('ja-JP');
  });
});

describe('Chinese voice test phrase', () => {
  it('uses script appropriate for the selected variant', () => {
    expect(detectLanguage(chineseTestText('zh-CN'))).toBe('zh');
    expect(chineseTestText('zh-CN')).toContain('欢迎');
    expect(chineseTestText('zh-TW')).toContain('歡迎');
    expect(chineseTestText('zh-HK')).toContain('歡迎');
  });
});

describe('device voice help', () => {
  it('counts voices per language', () => {
    const summary = summariseVoices([voice('en-US'), voice('en-GB'), voice('zh-CN'), voice('cmn-TW'), voice('yue-HK'), voice('ja-JP')]);
    expect(summary).toEqual({ english: 2, chinese: 3, japanese: 1, korean: 0, total: 6 });
  });

  it('names the missing language in the help message', () => {
    expect(missingVoiceMessage('zh-CN')).toContain('Chinese');
    expect(missingVoiceMessage('ko-KR')).toContain('Korean');
  });
});

describe('speaking rate', () => {
  it('reads Chinese a little slower by default and honours an explicit rate', () => {
    expect(speechRate('en-US')).toBe(1);
    expect(speechRate('zh-CN')).toBe(0.9);
    expect(speechRate('en-GB', SLOW_RATE)).toBe(SLOW_RATE);
    expect(speechRate('zh-TW', SLOW_RATE)).toBe(SLOW_RATE);
  });

  it('keeps the rate inside what browsers accept', () => {
    expect(speechRate('en-US', 0)).toBe(0.1);
    expect(speechRate('en-US', 9)).toBe(2);
  });
});

describe('isRepeatTap', () => {
  it('is a repeat only for the same text inside the window', () => {
    const previous = { text: 'mitigate', at: 1000 };
    expect(isRepeatTap(previous, 'mitigate', 1000 + REPEAT_TAP_MS - 1)).toBe(true);
    expect(isRepeatTap(previous, 'mitigate', 1000 + REPEAT_TAP_MS)).toBe(false);
    expect(isRepeatTap(previous, 'other', 1500)).toBe(false);
    expect(isRepeatTap(null, 'mitigate', 1500)).toBe(false);
  });
});

describe('auto speak preference', () => {
  it('is on unless it was explicitly turned off', () => {
    expect(autoSpeakEnabled(null)).toBe(true);
    expect(autoSpeakEnabled('true')).toBe(true);
    expect(autoSpeakEnabled('false')).toBe(false);
  });
});

describe('canSpeak', () => {
  // Each case gets a fresh module, since "voices have settled" is remembered per page load.
  const freshModule = async () => {
    vi.resetModules();
    return import('@/lib/speech');
  };

  /** A stand-in for window.speechSynthesis whose voice list can change after a voiceschanged event. */
  const fakeSynth = (voices: VoiceLike[]) => {
    const listeners = new Set<() => void>();
    return {
      synth: {
        getVoices: () => voices,
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      },
      setVoices(next: VoiceLike[]) {
        voices = next;
        listeners.forEach((listener) => listener());
      },
    };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('is false without a window or without speech synthesis', async () => {
    const { canSpeak } = await freshModule();
    expect(canSpeak()).toBe(false);
    vi.stubGlobal('window', {});
    expect(canSpeak()).toBe(false);
  });

  it('is true as soon as the device reports a voice', async () => {
    vi.stubGlobal('window', { speechSynthesis: fakeSynth([voice('en-US')]).synth });
    const { canSpeak } = await freshModule();
    expect(canSpeak()).toBe(true);
  });

  it('stays optimistic while voices load and turns false once the list settles empty', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { speechSynthesis: fakeSynth([]).synth });
    const { canSpeak } = await freshModule();
    expect(canSpeak()).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(canSpeak()).toBe(false);
  });

  it('turns true when voices arrive after the first check', async () => {
    const fake = fakeSynth([]);
    vi.stubGlobal('window', { speechSynthesis: fake.synth });
    const { canSpeak, loadVoices } = await freshModule();
    expect(canSpeak()).toBe(true);
    const loading = loadVoices();
    fake.setVoices([voice('en-GB')]);
    expect(await loading).toHaveLength(1);
    expect(canSpeak()).toBe(true);
  });
});
