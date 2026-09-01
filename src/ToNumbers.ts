/**
 * ToNumbers - Full-featured class with all bundled locales.
 *
 * This class extends ToNumbersCore and adds locale lookup by code string.
 * It imports all locales, so use this when you need dynamic locale switching
 * or don't care about bundle size.
 *
 * For tree-shaken single-locale imports, use per-locale entry points instead:
 *
 * @example
 * // Full package (all locales)
 * import { ToNumbers } from 'to-numbers';
 * const tn = new ToNumbers({ localeCode: 'en-IN' });
 *
 * // Single locale (smaller bundle) - SAME API!
 * import { ToNumbers } from 'to-numbers/en-IN';
 * const tn = new ToNumbers();
 */

import { type ConstructorOf, type ConverterOptions, type LocaleInterface, type NumberResult } from './types.js';
import { ToNumbersCore, DefaultConverterOptions, DefaultToNumbersOptions } from './ToNumbersCore.js';
import { SUPPORTED_LOCALES, type LocaleCode } from './locale-manifest.js';
import LOCALES from './locales/index.js';

// Re-export everything from ToNumbersCore for backwards compatibility
export { DefaultConverterOptions, DefaultToNumbersOptions };
export { LOCALES };
export { SUPPORTED_LOCALES };
export { UnknownTokenError } from './errors.js';
export type { LocaleCode } from './locale-manifest.js';
export type { ConverterOptions, CurrencyOptions, NumberResult, ParseResult, ToNumbersOptions } from './types.js';

const instanceCache = new Map<string, ToNumbers>();

const LEGACY_LOCALE_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'ee-EE': 'et-EE',
  'np-NP': 'ne-NP',
});

export function isSupportedLocale(localeCode: string): boolean {
  return localeCode in LOCALES || localeCode in LEGACY_LOCALE_ALIASES;
}

const DEFAULT_LOCALE_BY_LANGUAGE: Readonly<Record<string, LocaleCode>> = {
  ar: 'ar-SA',
  bn: 'bn-IN',
  de: 'de-DE',
  en: 'en-US',
  es: 'es-ES',
  fr: 'fr-FR',
  ms: 'ms-MY',
  nl: 'nl-NL',
  pt: 'pt-BR',
  sw: 'sw-KE',
  zh: 'zh-CN',
};

let localeDetector: (() => string) | null = null;

export function setLocaleDetector(detector: (() => string) | null): void {
  localeDetector = detector;
}

export function resolveLocale(input: string): LocaleCode | undefined {
  const candidate = input.trim().replaceAll('_', '-');
  if (!candidate) {
    return undefined;
  }
  const renamed = LEGACY_LOCALE_ALIASES[candidate];
  if (renamed) {
    return renamed as LocaleCode;
  }
  if (Object.hasOwn(LOCALES, candidate)) {
    return candidate as LocaleCode;
  }

  let language: string;
  let region: string | undefined;
  try {
    const locale = new Intl.Locale(candidate);
    language = locale.language.toLowerCase();
    region = locale.region?.toUpperCase();
    const canonical = locale.toString();
    if (Object.hasOwn(LOCALES, canonical)) {
      return canonical as LocaleCode;
    }
    const recognizedBaseName = [locale.language, locale.script, locale.region].filter(Boolean).join('-');
    if (locale.baseName !== recognizedBaseName) {
      return undefined;
    }
  } catch {
    const parts = candidate.split('-');
    language = parts[0].toLowerCase();
    const possibleRegion = parts.at(-1);
    if (possibleRegion && /^[a-z]{2}$/i.test(possibleRegion)) {
      region = possibleRegion.toUpperCase();
    }
  }

  if (region) {
    const languageRegion = `${language}-${region}`;
    if (Object.hasOwn(LOCALES, languageRegion)) {
      return languageRegion as LocaleCode;
    }
  }
  const languageDefault = DEFAULT_LOCALE_BY_LANGUAGE[language];
  if (languageDefault) {
    return languageDefault;
  }
  return SUPPORTED_LOCALES.find((code) => code.startsWith(`${language}-`));
}

function readRawLocale(): string {
  try {
    const language = (globalThis as { navigator?: { language?: string } }).navigator?.language;
    /* v8 ignore next -- browser navigator presence is runtime-dependent */
    if (language) {
      return language;
    }
  } catch {
    // Browser globals may be unavailable.
  }
  /* v8 ignore next 4 -- Intl is guaranteed by the supported Node/browser targets */
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    return locale || '';
  } catch {
    return '';
  }
}

export function detectLocale(fallback: LocaleCode = DefaultToNumbersOptions.localeCode as LocaleCode): LocaleCode {
  const fallbackLocale = resolveLocale(fallback) ?? (DefaultToNumbersOptions.localeCode as LocaleCode);
  return resolveLocale(localeDetector ? localeDetector() : readRawLocale()) ?? fallbackLocale;
}

function getCachedInstance(localeCode: string = DefaultToNumbersOptions.localeCode!): ToNumbers {
  let instance = instanceCache.get(localeCode);
  if (!instance) {
    instance = new ToNumbers({ localeCode });
    instanceCache.set(localeCode, instance);
  }
  return instance;
}

export class ToNumbers extends ToNumbersCore {
  /**
   * Get the locale class for the current locale code.
   * Overrides ToNumbersCore to add locale lookup by string.
   */
  public getLocaleClass(): ConstructorOf<LocaleInterface> {
    // If locale was set directly via setLocale(), use that
    if (this.localeClass !== undefined) {
      return this.localeClass;
    }

    // Otherwise, look up by locale code
    const localeCode = this.options.localeCode!;
    const resolvedLocaleCode = LEGACY_LOCALE_ALIASES[localeCode] ?? localeCode;
    if (!(resolvedLocaleCode in LOCALES)) {
      throw new Error(`Unknown Locale "${localeCode}"`);
    }
    return LOCALES[resolvedLocaleCode as LocaleCode];
  }
}

export function toNumbers(words: string, options?: ConverterOptions & { localeCode?: string }): NumberResult {
  const instance = getCachedInstance(options?.localeCode);
  const converterOptions: ConverterOptions = options
    ? {
        currency: options.currency,
        currencyOptions: options.currencyOptions,
        strict: options.strict,
      }
    : {};

  return instance.convert(words, converterOptions);
}
