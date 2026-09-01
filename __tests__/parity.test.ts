import { describe, expect, test } from 'vitest';
import { LOCALES, SUPPORTED_LOCALES, ToNumbers, isSupportedLocale, toNumbers } from '../src/ToNumbers';
import type { NumberResult } from '../src/types';

const ADDED_OR_CANONICALIZED_LOCALES = [
  'ar-DZ',
  'ar-EG',
  'ar-IQ',
  'ar-SD',
  'ar-YE',
  'en-IQ',
  'es-PE',
  'et-EE',
  'fr-CI',
  'fr-CM',
  'fr-DZ',
  'fr-MG',
  'lo-LA',
  'ne-NP',
] as const;

describe('to-words locale parity', () => {
  test('publishes the complete canonical 136-locale registry', () => {
    expect(Object.keys(LOCALES)).toHaveLength(136);
    expect(SUPPORTED_LOCALES).toHaveLength(136);
    expect(SUPPORTED_LOCALES).toEqual([...SUPPORTED_LOCALES].sort());

    for (const localeCode of ADDED_OR_CANONICALIZED_LOCALES) {
      expect(isSupportedLocale(localeCode)).toBe(true);
    }
    expect(Object.hasOwn(LOCALES, 'ee-EE')).toBe(false);
    expect(Object.hasOwn(LOCALES, 'np-NP')).toBe(false);
    expect(isSupportedLocale('ee-EE')).toBe(true);
    expect(isSupportedLocale('np-NP')).toBe(true);
    expect(isSupportedLocale('xx-XX')).toBe(false);
  });

  test('keeps the former Estonian and Nepali locale codes as compatibility aliases', () => {
    expect(new ToNumbers({ localeCode: 'ee-EE' }).getLocaleClass()).toBe(LOCALES['et-EE']);
    expect(new ToNumbers({ localeCode: 'np-NP' }).getLocaleClass()).toBe(LOCALES['ne-NP']);
  });

  test('parses the newly added Lao locale and functional locale API', () => {
    expect(new ToNumbers({ localeCode: 'lo-LA' }).convert('ຊາວເອັດ')).toBe(21);
    expect(toNumbers('ຊາວເອັດ', { localeCode: 'lo-LA' })).toBe(21);
  });
});

describe('exact BigInt parity', () => {
  const enUs = new ToNumbers({ localeCode: 'en-US' });

  test('returns safe integer phrases as numbers and unsafe phrases as bigint', () => {
    expect(enUs.convert('One Hundred')).toBe(100);
    expect(enUs.convert('One Quintillion')).toBe(1_000_000_000_000_000_000n);
    expect(enUs.convert('Minus One Quintillion')).toBe(-1_000_000_000_000_000_000n);
  });

  test('round-trips a multi-scale value without precision loss', () => {
    const words =
      'One Septillion Two Hundred Thirty Four Sextillion Five Hundred Sixty Seven Quintillion Eight Hundred Ninety Quadrillion One Hundred Twenty Three Trillion Four Hundred Fifty Six Billion Seven Hundred Eighty Nine Million Twelve Thousand Three Hundred Forty Five';

    expect(enUs.convert(words)).toBe(1_234_567_890_123_456_789_012_345n);
    expect(enUs.parse(words)).toMatchObject({
      value: 1_234_567_890_123_456_789_012_345n,
      isCurrency: false,
      isNegative: false,
    });
    expect(enUs.convert(`${words} Dollars Only`, { currency: true })).toBe(1_234_567_890_123_456_789_012_345n);
  });

  test('preserves huge fractional currency values in structured exact metadata', () => {
    const words =
      'Nine Quadrillion Seven Hundred Nineteen Trillion Nine Hundred Twenty Five Billion Four Hundred Seventy Four Million Ninety Nine Thousand Three Hundred Ninety Three Dollars And One Cent Only';
    const result = enUs.parse(words, { currency: true });
    expect(result.value).toBe(9_719_925_474_099_392);
    expect(result.currencyInfo).toMatchObject({
      mainAmount: 9_719_925_474_099_393n,
      fractionalAmount: 1,
      precision: 2,
      exactValue: '9719925474099393.01',
    });
  });

  test('normalizes exact negative-zero currency metadata', () => {
    expect(enUs.parse('Minus Zero Dollars Only', { currency: true }).currencyInfo?.exactValue).toBe('0');
  });

  test('parses BigInt-scale ordinals exactly', () => {
    expect(enUs.parse('One Quintillionth')).toEqual({
      value: 1_000_000_000_000_000_000n,
      isCurrency: false,
      isNegative: false,
      isOrdinal: true,
    });
  });

  test('keeps high-scale but safe ordinals on the number path', () => {
    expect(enUs.convert('One Quadrillionth')).toBe(1_000_000_000_000_000);
    expect(new ToNumbers({ localeCode: 'ja-JP' }).convert('千兆番目')).toBe(1_000_000_000_000_000);
  });
});

describe('currency precision parity', () => {
  test('uses each locale currency precision instead of assuming two digits', () => {
    const iraq = new ToNumbers({ localeCode: 'en-IQ' });
    const oman = new ToNumbers({ localeCode: 'en-OM' });

    expect(iraq.convert('Thirty Seven Iraqi Dinars And Six Hundred Eighty Three Fils Only', { currency: true })).toBe(
      37.683,
    );
    expect(oman.convert('Thirty Seven Omani Rials And Sixty Eight Baisa Only', { currency: true })).toBe(37.068);
  });
});

describe('to-words emitted-form regressions', () => {
  test.each([
    ['en-US', 'Zero And One Tenth', 0.1],
    ['en-US', 'One Hundred Twenty Three And Forty Five Hundredths', 123.45],
    ['en-US', 'Minus Zero And One Tenth', -0.1],
    ['fa-IR', 'یک دهم', 0.1],
    ['fa-IR', 'منفی یک دهم', -0.1],
    ['fa-IR', 'صد و بیست و سه و چهل و پنج صدم', 123.45],
    ['he-IL', 'אחת מאה ו עשרים ו שלוש ו ארבעים ו חמש מאיות', 123.45],
    ['pt-BR', 'Cento E Vinte E Três E Quarenta E Cinco Centésimos', 123.45],
  ])('parses current fraction-style output for %s', (localeCode, words, expected) => {
    expect(new ToNumbers({ localeCode }).convert(words)).toBe(expected);
  });

  test('returns fraction-style metadata from parse()', () => {
    expect(new ToNumbers({ localeCode: 'en-US' }).parse('Zero And One Tenth')).toEqual({
      value: 0.1,
      isCurrency: false,
      isNegative: false,
    });
  });

  test('handles a minus marker without a fraction numerator defensively', () => {
    expect(new ToNumbers({ localeCode: 'en-US' }).convert('Minus')).toBe(-0);
  });

  test.each(['es-AR', 'es-CL', 'es-CO', 'es-ES', 'es-MX', 'es-PE', 'es-US', 'es-VE'])(
    'parses feminine ordinals for %s',
    (localeCode) => {
      const parser = new ToNumbers({ localeCode });
      expect(parser.parse('Primera')).toMatchObject({ value: 1, isOrdinal: true });
      expect(parser.parse('Segunda')).toMatchObject({ value: 2, isOrdinal: true });
      expect(parser.parse('Centésima')).toMatchObject({ value: 100, isOrdinal: true });
    },
  );

  test('parses every locale-provided number-specific currency phrase', () => {
    const failures: Array<{ localeCode: string; words: string; expected: number; actual: NumberResult }> = [];
    for (const [localeCode, LocaleClass] of Object.entries(LOCALES)) {
      const locale = new LocaleClass();
      const parser = new ToNumbers({ localeCode });
      const precision = locale.config.currency.precision ?? 2;
      const separator = locale.config.texts.and;

      for (const [amount, words] of Object.entries(locale.config.currency.numberSpecificForms ?? {})) {
        const expected = Number(amount);
        const actual = parser.convert(words, { currency: true });
        if (actual !== expected) {
          failures.push({ localeCode, words, expected, actual });
        }
      }
      for (const [amount, words] of Object.entries(locale.config.currency.fractionalUnit.numberSpecificForms ?? {})) {
        const expected = Number(amount) / 10 ** precision;
        const actual = parser.convert(words, { currency: true });
        if (actual !== expected) {
          failures.push({ localeCode, words, expected, actual });
        }
      }

      const mainOne = locale.config.currency.numberSpecificForms?.[1];
      const fractionalOne = locale.config.currency.fractionalUnit.numberSpecificForms?.[1];
      if (mainOne && fractionalOne) {
        const words = [mainOne, separator, fractionalOne].filter(Boolean).join(' ');
        const expected = 1 + 1 / 10 ** precision;
        const actual = parser.convert(words, { currency: true });
        if (actual !== expected) {
          failures.push({ localeCode, words, expected, actual });
        }
      }
    }
    expect(failures).toEqual([]);
  });

  test('parses negative number-specific currency phrases', () => {
    expect(new ToNumbers({ localeCode: 'ar-AE' }).convert('سالب درهم واحد فقط لا غير', { currency: true })).toBe(-1);
  });

  test('does not confuse bare ordinal denominator words with zero-valued fractions', () => {
    expect(new ToNumbers({ localeCode: 'fa-IR' }).parse('دهم')).toMatchObject({ value: 10, isOrdinal: true });
    expect(new ToNumbers({ localeCode: 'tr-TR' }).parse('Yüzüncü')).toMatchObject({ value: 100, isOrdinal: true });
  });
});
