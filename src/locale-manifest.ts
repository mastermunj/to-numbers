import {
  deriveLocaleCapabilities,
  deriveLocaleMetadata,
  type LocaleCapabilities,
  type LocaleMetadata,
} from './locale-contract.js';
import LOCALES from './locales/index.js';

export type LocaleCode = keyof typeof LOCALES;

export type LocaleManifestEntry<Code extends LocaleCode = LocaleCode> = Readonly<{
  localeCode: Code;
  capabilities: LocaleCapabilities;
  metadata: LocaleMetadata;
}>;

export type LocaleManifest = Readonly<{ [Code in LocaleCode]: LocaleManifestEntry<Code> }>;

export const SUPPORTED_LOCALES = Object.freeze(Object.keys(LOCALES).sort() as LocaleCode[]);

export const LOCALE_MANIFEST = Object.freeze(
  Object.fromEntries(
    SUPPORTED_LOCALES.map((localeCode) => {
      const config = new LOCALES[localeCode]().config;
      return [
        localeCode,
        Object.freeze({
          localeCode,
          capabilities: deriveLocaleCapabilities(config),
          metadata: deriveLocaleMetadata(config),
        }),
      ];
    }),
  ),
) as LocaleManifest;

export function isSupportedLocale(localeCode: string): localeCode is LocaleCode {
  return Object.hasOwn(LOCALE_MANIFEST, localeCode);
}

export function getLocaleCapabilities(localeCode: LocaleCode): LocaleCapabilities;
export function getLocaleCapabilities(localeCode: string): LocaleCapabilities | undefined;
export function getLocaleCapabilities(localeCode: string): LocaleCapabilities | undefined {
  return isSupportedLocale(localeCode) ? LOCALE_MANIFEST[localeCode].capabilities : undefined;
}

export function getLocaleMetadata(localeCode: LocaleCode): LocaleMetadata;
export function getLocaleMetadata(localeCode: string): LocaleMetadata | undefined;
export function getLocaleMetadata(localeCode: string): LocaleMetadata | undefined {
  return isSupportedLocale(localeCode) ? LOCALE_MANIFEST[localeCode].metadata : undefined;
}

export type {
  LocaleCapabilities,
  LocaleMetadata,
  LocaleNumberingMetadata,
  LocaleRangeMetadata,
  NumberingSystem,
} from './locale-contract.js';
