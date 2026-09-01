import type { ConversionForm, LocaleConfig, NumberInput, NumberWordMap } from './types.js';

const DEFAULT_CURRENCY_PRECISION = 2;

export type LocaleCapabilities = Readonly<{
  cardinal: true;
  currency: true;
  ordinal: boolean;
  formal: boolean;
  gender: Readonly<{ cardinal: boolean; ordinal: boolean }>;
  decimals: Readonly<{ digit: true; fraction: boolean; fractionDigits: readonly number[] }>;
  currencyPrecision: number;
}>;

export type NumberingSystem = 'base-thousand' | 'indian' | 'east-asian' | 'locale-specific';

export type LocaleNumberingMetadata = Readonly<{
  system: NumberingSystem;
  grouping: readonly number[];
  largeUnitExponents: readonly number[];
}>;

export type LocaleRangeMetadata = Readonly<{
  largestNamedMagnitude: string;
  largestNamedMagnitudeExponent: number | null;
  maximumSupported: Readonly<Record<ConversionForm, string>>;
}>;

export type LocaleMetadata = Readonly<{
  numbering: LocaleNumberingMetadata;
  range: LocaleRangeMetadata;
}>;

function hasGenderedEntries(entries: readonly NumberWordMap[] | undefined): boolean {
  return Boolean(entries?.some((entry) => entry.feminineValue || entry.masculineValue));
}

function getPowerOfTenExponent(number: bigint): number | null {
  const digits = number.toString();
  return /^10*$/.test(digits) ? digits.length - 1 : null;
}

function getNumberingSystem(magnitudes: readonly bigint[], exponents: readonly number[]): NumberingSystem {
  const magnitudeSet = new Set(magnitudes);
  if (magnitudeSet.has(10_000n) && magnitudeSet.has(100_000_000n)) {
    return 'east-asian';
  }
  if (magnitudeSet.has(100_000n) && magnitudeSet.has(10_000_000n)) {
    return 'indian';
  }
  if (magnitudes.length > 0 && magnitudes.length === exponents.length && exponents.every((value) => value % 3 === 0)) {
    return 'base-thousand';
  }
  return 'locale-specific';
}

function getGrouping(system: NumberingSystem): readonly number[] {
  switch (system) {
    case 'base-thousand':
      return Object.freeze([3]);
    case 'indian':
      return Object.freeze([3, 2]);
    case 'east-asian':
      return Object.freeze([4]);
    case 'locale-specific':
      return Object.freeze([]);
  }
}

function parsePositiveInteger(value: NumberInput): bigint | undefined {
  try {
    const parsed = BigInt(value);
    return parsed >= 0n ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function deriveMaximumSupportedValues(config: LocaleConfig): Readonly<Record<ConversionForm, string>> {
  const magnitudes = config.numberWordsMapping.map(({ number }) => BigInt(number));
  const largeMagnitudes = magnitudes.filter((number) => number >= 1000n);
  const exponents = [
    ...new Set(largeMagnitudes.map(getPowerOfTenExponent).filter((value): value is number => value !== null)),
  ].sort((left, right) => left - right);
  const system = getNumberingSystem(largeMagnitudes, exponents);
  const largest = magnitudes.reduce((current, value) => (value > current ? value : current), 0n);
  const grouping = getGrouping(system);
  const outerWidth = grouping.at(-1) ?? (exponents.length > 1 ? exponents.at(-1)! - exponents.at(-2)! : 3);
  const derived = largest * 10n ** BigInt(outerWidth) - 1n;
  const resolve = (form: ConversionForm): string => {
    const override = config.maximumSupportedValues?.[form];
    return (override === undefined ? derived : (parsePositiveInteger(override) ?? derived)).toString();
  };
  return Object.freeze({ cardinal: resolve('cardinal'), ordinal: resolve('ordinal'), currency: resolve('currency') });
}

export function deriveLocaleCapabilities(config: LocaleConfig): LocaleCapabilities {
  const fractionDigits = Object.freeze(
    Object.keys(config.fractionDenominatorMapping ?? {})
      .map(Number)
      .sort((a, b) => a - b),
  );
  return Object.freeze({
    cardinal: true as const,
    currency: true as const,
    ordinal: Boolean(
      config.ordinalWordsMapping?.length ||
      config.ordinalExactWordsMapping?.length ||
      config.ordinalSuffix ||
      config.ordinalPrefix,
    ),
    formal: Boolean(config.formalConfig),
    gender: Object.freeze({
      cardinal: hasGenderedEntries(config.numberWordsMapping) || hasGenderedEntries(config.exactWordsMapping),
      ordinal:
        hasGenderedEntries(config.ordinalWordsMapping) ||
        hasGenderedEntries(config.ordinalExactWordsMapping) ||
        Boolean(config.ordinalGenderSuffixMapping),
    }),
    decimals: Object.freeze({ digit: true as const, fraction: fractionDigits.length > 0, fractionDigits }),
    currencyPrecision: config.currency.precision ?? DEFAULT_CURRENCY_PRECISION,
  });
}

export function deriveLocaleMetadata(config: LocaleConfig): LocaleMetadata {
  const magnitudes = config.numberWordsMapping.map(({ number }) => BigInt(number));
  const largeMagnitudes = magnitudes.filter((number) => number >= 1000n);
  const exponents = Object.freeze(
    [...new Set(largeMagnitudes.map(getPowerOfTenExponent).filter((value): value is number => value !== null))].sort(
      (a, b) => a - b,
    ),
  );
  const system = getNumberingSystem(largeMagnitudes, exponents);
  const largest = magnitudes.reduce((current, value) => (value > current ? value : current), 0n);
  return Object.freeze({
    numbering: Object.freeze({ system, grouping: getGrouping(system), largeUnitExponents: exponents }),
    range: Object.freeze({
      largestNamedMagnitude: largest.toString(),
      largestNamedMagnitudeExponent: getPowerOfTenExponent(largest),
      maximumSupported: deriveMaximumSupportedValues(config),
    }),
  });
}

export function validateLocaleConfig(config: LocaleConfig, name = 'locale'): string[] {
  const issues: string[] = [];
  if (!config.numberWordsMapping.length) {
    issues.push(`${name}.numberWordsMapping must contain at least one entry`);
  }
  if (!config.numberWordsMapping.some(({ number }) => BigInt(number) === 0n)) {
    issues.push(`${name}.numberWordsMapping must contain zero`);
  }
  const precision = config.currency.precision ?? DEFAULT_CURRENCY_PRECISION;
  if (!Number.isInteger(precision) || precision < 0 || precision > 100) {
    issues.push(`${name}.currency.precision must be an integer between 0 and 100`);
  }
  for (const [form, value] of Object.entries(config.maximumSupportedValues ?? {})) {
    if (parsePositiveInteger(value) === undefined) {
      issues.push(`${name}.maximumSupportedValues.${form} must be a non-negative integer`);
    }
  }
  for (const [digits, denominator] of Object.entries(config.fractionDenominatorMapping ?? {})) {
    if (!Number.isInteger(Number(digits)) || Number(digits) <= 0) {
      issues.push(`${name}.fractionDenominatorMapping key ${digits} must be a positive integer`);
    }
    if (!denominator.singular || !denominator.plural) {
      issues.push(`${name}.fractionDenominatorMapping[${digits}] values must be non-empty`);
    }
  }
  return issues;
}

export function assertLocaleConfig(config: LocaleConfig, name = 'locale'): void {
  const issues = validateLocaleConfig(config, name);
  if (issues.length) {
    throw new TypeError(`Invalid locale configuration:\n- ${issues.join('\n- ')}`);
  }
}
