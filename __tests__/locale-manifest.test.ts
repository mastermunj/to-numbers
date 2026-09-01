import { afterEach, describe, expect, test, vi } from 'vitest';
import { detectLocale, resolveLocale, setLocaleDetector } from '../src/ToNumbers';
import { runCli } from '../src/cli';
import {
  assertLocaleConfig,
  deriveLocaleCapabilities,
  deriveLocaleMetadata,
  deriveMaximumSupportedValues,
  validateLocaleConfig,
} from '../src/locale-contract';
import {
  getLocaleCapabilities,
  getLocaleMetadata,
  isSupportedLocale,
  LOCALE_MANIFEST,
  SUPPORTED_LOCALES,
} from '../src/locale-manifest';
import EnUsLocale from '../src/locales/en-US';
import ZhCnLocale from '../src/locales/zh-CN';
import type { LocaleConfig } from '../src/types';

describe('locale manifest', () => {
  test('describes every canonical locale', () => {
    expect(SUPPORTED_LOCALES).toHaveLength(136);
    expect(Object.keys(LOCALE_MANIFEST)).toEqual(SUPPORTED_LOCALES);
    expect(isSupportedLocale('en-US')).toBe(true);
    expect(isSupportedLocale('ee-EE')).toBe(false);
    expect(getLocaleCapabilities('missing')).toBeUndefined();
    expect(getLocaleMetadata('missing')).toBeUndefined();
    expect(getLocaleCapabilities('zh-CN')?.formal).toBe(true);
    expect(getLocaleMetadata('hi-IN')?.numbering.system).toBe('indian');
    expect(LOCALE_MANIFEST['en-US'].capabilities.decimals.fraction).toBe(true);
  });

  test('derives numbering, range, gender, and decimal capabilities', () => {
    const english = new EnUsLocale().config;
    expect(deriveLocaleMetadata(english).numbering.system).toBe('base-thousand');
    expect(deriveLocaleMetadata(new ZhCnLocale().config).numbering.system).toBe('east-asian');
    expect(deriveLocaleCapabilities(english)).toMatchObject({
      cardinal: true,
      currency: true,
      ordinal: true,
      decimals: { digit: true, fraction: true },
    });
    expect(BigInt(deriveMaximumSupportedValues(english).cardinal)).toBeGreaterThan(0n);

    const localeSpecific = {
      ...english,
      numberWordsMapping: [
        { number: 12, value: 'Dozen' },
        { number: 0, value: 'Zero' },
      ],
      maximumSupportedValues: { cardinal: 'invalid' },
    } as LocaleConfig;
    expect(deriveLocaleMetadata(localeSpecific).numbering.system).toBe('locale-specific');
    expect(deriveLocaleMetadata(localeSpecific).range.largestNamedMagnitudeExponent).toBeNull();
    expect(deriveMaximumSupportedValues(localeSpecific).cardinal).toBe('11999');
  });

  test('validates malformed locale metadata', () => {
    const base = new EnUsLocale().config;
    const invalid = {
      ...base,
      numberWordsMapping: base.numberWordsMapping.filter(({ number }) => number !== 0),
      currency: { ...base.currency, precision: -1 },
      maximumSupportedValues: { cardinal: '-1' },
      fractionDenominatorMapping: {
        0: { singular: '', plural: '' },
      },
    } as LocaleConfig;
    const issues = validateLocaleConfig(invalid, 'test');
    expect(issues).toEqual(
      expect.arrayContaining([
        'test.numberWordsMapping must contain zero',
        'test.currency.precision must be an integer between 0 and 100',
        'test.maximumSupportedValues.cardinal must be a non-negative integer',
        'test.fractionDenominatorMapping key 0 must be a positive integer',
        'test.fractionDenominatorMapping[0] values must be non-empty',
      ]),
    );
    expect(() => assertLocaleConfig(invalid, 'test')).toThrow('Invalid locale configuration');
    expect(validateLocaleConfig({ ...base, numberWordsMapping: [] })).toContain(
      'locale.numberWordsMapping must contain at least one entry',
    );
    expect(validateLocaleConfig({ ...base, maximumSupportedValues: { currency: 'invalid' } })).toContain(
      'locale.maximumSupportedValues.currency must be a non-negative integer',
    );
    expect(validateLocaleConfig(base)).toEqual([]);
    expect(
      validateLocaleConfig({
        ...base,
        maximumSupportedValues: { cardinal: '100' },
        fractionDenominatorMapping: undefined,
      }),
    ).toEqual([]);
    expect(
      validateLocaleConfig({
        ...base,
        maximumSupportedValues: undefined,
        fractionDenominatorMapping: undefined,
      }),
    ).toEqual([]);
    expect(() => assertLocaleConfig(base)).not.toThrow();
  });
});

describe('locale resolution', () => {
  afterEach(() => setLocaleDetector(null));

  test('resolves exact, canonicalized, script-tagged, renamed, and language-only inputs', () => {
    expect(resolveLocale('en-US')).toBe('en-US');
    expect(resolveLocale('EN_us')).toBe('en-US');
    expect(resolveLocale('zh-Hant-TW')).toBe('zh-TW');
    expect(resolveLocale('ee-EE')).toBe('et-EE');
    expect(resolveLocale('fr')).toBe('fr-FR');
    expect(resolveLocale('lo')).toBe('lo-LA');
    expect(resolveLocale('')).toBeUndefined();
    expect(resolveLocale('not_a_locale_variant')).toBeUndefined();
    expect(resolveLocale('x@-US')).toBeUndefined();
    expect(resolveLocale('en-US-posix')).toBeUndefined();
    expect(resolveLocale('@')).toBeUndefined();
  });

  test('supports deterministic locale detection with a fallback', () => {
    setLocaleDetector(() => 'pt-PT');
    expect(detectLocale()).toBe('pt-PT');
    setLocaleDetector(() => 'unknown');
    expect(detectLocale('fr-FR')).toBe('fr-FR');
    expect(detectLocale('missing' as 'en-IN')).toBe('en-IN');
    setLocaleDetector(null);
    expect(SUPPORTED_LOCALES).toContain(detectLocale());

    vi.stubGlobal('navigator', { language: 'de-DE' });
    expect(detectLocale()).toBe('de-DE');
    vi.unstubAllGlobals();
  });

  test('exposes detection through the CLI', () => {
    const output: string[] = [];
    const originalLog = console.log;
    console.log = (value?: unknown): void => {
      output.push(String(value));
    };
    try {
      expect(runCli(['--detect-locale'])).toBe(0);
    } finally {
      console.log = originalLog;
    }
    expect(SUPPORTED_LOCALES).toContain(output[0] as (typeof SUPPORTED_LOCALES)[number]);
  });
});
