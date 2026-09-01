/**
 * Locale Adapter - Builds parser locale config from original to-words locale
 */

import {
  type OriginalLocaleConfig,
  type ParserLocaleConfig,
  type PluralFormVariants,
  type WordNumberMap,
} from './types.js';
import { normalizeWord } from './tokenizer.js';

/**
 * Scale values that represent multipliers (hundred and above)
 */
const SCALE_VALUES = new Set([
  100, // Hundred
  1000, // Thousand
  10000, // Wan (Korean/Chinese)
  100000, // Lakh
  1000000, // Million
  10000000, // Crore
  100000000, // Yi (Korean)
  1000000000, // Billion / Arab
  10000000000, // Ten Billion
  100000000000, // Hundred Billion / Kharab
  1000000000000, // Trillion
  10000000000000, // Ten Trillion / Neel
  100000000000000, // Hundred Trillion / Padma
  1000000000000000, // Quadrillion / Shankh
  10000000000000000, // Ten Quadrillion
]);

/**
 * Extract the word value from a NumberWordMap entry
 */
function extractWordValue(value: string | [string, string]): string[] {
  if (Array.isArray(value)) {
    // Return both forms (e.g., trailing and non-trailing forms)
    return value.filter((v) => v.length > 0);
  }
  return [value];
}

/**
 * Convert bigint to number safely (for extremely large numbers, uses MAX_SAFE_INTEGER)
 */
function toNumber(value: number | bigint): number {
  if (typeof value === 'bigint') {
    // For bigints beyond safe integer range, use the value as-is (may lose precision)
    // This is acceptable for word-to-number conversion as we mainly care about the mapping
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      return Number.MAX_SAFE_INTEGER;
    }
    return Number(value);
  }
  return value;
}

/**
 * Build a reverse word-to-number mapping from the original locale config
 */
export function buildWordToNumberMap(config: OriginalLocaleConfig, caseSensitive: boolean = false): WordNumberMap {
  const wordToNumber: WordNumberMap = new Map();

  // Process numberWordsMapping
  for (const mapping of config.numberWordsMapping) {
    const words = extractWordValue(mapping.value);
    for (const word of words) {
      const normalized = normalizeWord(word, caseSensitive);
      // Handle multi-word values (e.g., "Twenty One")
      wordToNumber.set(normalized, toNumber(mapping.number));
    }

    // Also add singularValue if present
    if (mapping.singularValue) {
      const normalized = normalizeWord(mapping.singularValue, caseSensitive);
      wordToNumber.set(normalized, toNumber(mapping.number));
    }

    // Add feminineValue if present (gender-aware locales: Spanish, Portuguese, Arabic, Slavic…)
    if (mapping.feminineValue) {
      const normalized = normalizeWord(mapping.feminineValue, caseSensitive);
      wordToNumber.set(normalized, toNumber(mapping.number));
    }

    // Add masculineValue if present (Arabic, Hebrew…)
    if (mapping.masculineValue) {
      const normalized = normalizeWord(mapping.masculineValue, caseSensitive);
      wordToNumber.set(normalized, toNumber(mapping.number));
    }
  }

  // Process exactWordsMapping (special cases like "One Hundred")
  // IMPORTANT: Do NOT add multi-word phrases to the word map!
  // Multi-word phrases from exactWordsMapping are only meant for cases where that's
  // the complete expression for that number (e.g., "Mia Moja" = 100 in Swahili).
  // Adding them to the tokenizer's word map causes greedy matching issues:
  // - "Một Mijë" (Albanian: One Thousand) would prevent "Dyzet Một Mijë" from parsing
  //   correctly (should be 41 * 1000, not 40 + 1000)
  // - "Mia Moja" (Swahili: Hundred One) would prevent "Moja Mia Moja" from parsing
  //   correctly (should be 1 * 100 + 1 = 101, not 1 + 100 = 101)
  // Single-word entries are fine to add.
  if (config.exactWordsMapping) {
    for (const mapping of config.exactWordsMapping) {
      const words = extractWordValue(mapping.value);
      for (const word of words) {
        // Skip multi-word phrases entirely - they cause tokenization issues
        if (word.includes(' ')) {
          continue;
        }
        const normalized = normalizeWord(word, caseSensitive);
        wordToNumber.set(normalized, toNumber(mapping.number));
      }
    }
  }

  // Add plural mark variants if defined
  if (config.pluralMark && config.pluralWords) {
    for (const word of config.pluralWords) {
      const pluralForm = word + config.pluralMark;
      const baseNumber = wordToNumber.get(normalizeWord(word, caseSensitive));
      if (baseNumber !== undefined) {
        wordToNumber.set(normalizeWord(pluralForm, caseSensitive), baseNumber);
      }
    }
  }

  if (config.pluralMark && config.pluralWordsOnlyWhenTrailing) {
    for (const word of config.pluralWordsOnlyWhenTrailing) {
      const baseNumber = wordToNumber.get(normalizeWord(word, caseSensitive));
      if (baseNumber !== undefined) {
        wordToNumber.set(normalizeWord(word + config.pluralMark, caseSensitive), baseNumber);
      }
    }
  }

  // Add pluralForms (dual, paucal, plural variants for Arabic and similar)
  if (config.pluralForms) {
    for (const [numberStr, forms] of Object.entries(config.pluralForms)) {
      const number = Number.parseInt(numberStr, 10);
      const pluralForms = forms as PluralFormVariants;

      // Normalize all forms for comparison
      const dualNorm = pluralForms.dual ? normalizeWord(pluralForms.dual, caseSensitive) : null;
      const paucalNorm = pluralForms.paucal ? normalizeWord(pluralForms.paucal, caseSensitive) : null;
      /* v8 ignore next -- optional plural variant branch is data-driven and exercised via locale tests */
      const pluralNorm = pluralForms.plural ? normalizeWord(pluralForms.plural, caseSensitive) : null;

      // Check if dual is distinct from paucal and plural (like Arabic: ألفان vs آلاف vs ألف)
      const dualIsDistinct = dualNorm && dualNorm !== paucalNorm && dualNorm !== pluralNorm;

      // Dual form: if distinct, represents 2x the base number (e.g., ألفان = 2000)
      // If same as other forms (like Italian Milioni), just map to base
      if (dualNorm) {
        wordToNumber.set(dualNorm, dualIsDistinct ? number * 2 : number);
      }
      // Paucal and plural map to the base scale value
      if (paucalNorm) {
        wordToNumber.set(paucalNorm, number);
      }
      /* v8 ignore next -- optional plural variant branch is data-driven and exercised via locale tests */
      if (pluralNorm) {
        wordToNumber.set(pluralNorm, number);
      }
    }
  }

  return wordToNumber;
}

/** Build the same reverse vocabulary without coercing integer magnitudes to Number. */
export function buildBigIntWordToNumberMap(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): Map<string, bigint> {
  const map = new Map<string, bigint>();
  const add = (word: string | undefined, value: number | bigint): void => {
    if (word) {
      map.set(normalizeWord(word, caseSensitive), BigInt(value));
    }
  };
  const addMapping = (mapping: OriginalLocaleConfig['numberWordsMapping'][number]): void => {
    for (const word of extractWordValue(mapping.value)) {
      add(word, mapping.number);
    }
    add(mapping.singularValue, mapping.number);
    add(mapping.feminineValue, mapping.number);
    add(mapping.masculineValue, mapping.number);
  };

  for (const mapping of config.numberWordsMapping) {
    addMapping(mapping);
  }
  for (const mapping of config.exactWordsMapping ?? []) {
    for (const word of extractWordValue(mapping.value)) {
      if (!word.includes(' ')) {
        add(word, mapping.number);
      }
    }
  }

  if (config.pluralMark && config.pluralWords) {
    for (const word of config.pluralWords) {
      const base = map.get(normalizeWord(word, caseSensitive));
      if (base !== undefined) {
        add(word + config.pluralMark, base);
      }
    }
  }

  if (config.pluralMark && config.pluralWordsOnlyWhenTrailing) {
    for (const word of config.pluralWordsOnlyWhenTrailing) {
      const base = map.get(normalizeWord(word, caseSensitive));
      if (base !== undefined) {
        add(word + config.pluralMark, base);
      }
    }
  }

  for (const [numberText, forms] of Object.entries(config.pluralForms ?? {})) {
    const base = BigInt(numberText);
    const dual = forms.dual ? normalizeWord(forms.dual, caseSensitive) : undefined;
    const paucal = forms.paucal ? normalizeWord(forms.paucal, caseSensitive) : undefined;
    const plural = forms.plural ? normalizeWord(forms.plural, caseSensitive) : undefined;
    if (dual) {
      map.set(dual, dual !== paucal && dual !== plural ? base * 2n : base);
    }
    if (paucal) {
      map.set(paucal, base);
    }
    if (plural) {
      map.set(plural, base);
    }
  }

  return map;
}

/** Extract exact scale magnitudes, including scales beyond Number.MAX_SAFE_INTEGER. */
export function extractBigIntScaleWords(
  config: OriginalLocaleConfig,
  bigintWordToNumber: Map<string, bigint>,
): Set<bigint> {
  const scales = new Set(
    config.numberWordsMapping.map(({ number }) => BigInt(number)).filter((number) => number >= 100n),
  );
  for (const forms of Object.values(config.pluralForms ?? {})) {
    for (const word of [forms.dual, forms.paucal, forms.plural]) {
      if (!word) {
        continue;
      }
      const value = bigintWordToNumber.get(normalizeWord(word));
      if (value !== undefined && value >= 100n) {
        scales.add(value);
      }
    }
  }
  return scales;
}

/** Build exact ordinal vocabulary for BigInt-scale ordinal phrases. */
export function buildBigIntOrdinalWordToNumberMap(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): Map<string, bigint> {
  const map = new Map<string, bigint>();
  for (const mapping of [...(config.ordinalWordsMapping ?? []), ...(config.ordinalExactWordsMapping ?? [])]) {
    for (const word of extractWordValue(mapping.value)) {
      map.set(normalizeWord(word, caseSensitive), BigInt(mapping.number));
      const suffixes = config.ordinalGenderSuffixMapping;
      if (suffixes && BigInt(mapping.number) !== 0n && word.endsWith(suffixes.masculine)) {
        const feminineWord = word.slice(0, -suffixes.masculine.length) + suffixes.feminine;
        map.set(normalizeWord(feminineWord, caseSensitive), BigInt(mapping.number));
      }
    }
    if (mapping.feminineValue) {
      map.set(normalizeWord(mapping.feminineValue, caseSensitive), BigInt(mapping.number));
    }
    if (mapping.masculineValue) {
      map.set(normalizeWord(mapping.masculineValue, caseSensitive), BigInt(mapping.number));
    }
  }
  return map;
}

/** Build whole-input exact cardinal phrases without making tokenization greedy. */
export function buildExactWordToNumberMap(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): Map<string, bigint> {
  const map = new Map<string, bigint>();
  for (const mapping of config.exactWordsMapping ?? []) {
    for (const word of extractWordValue(mapping.value)) {
      map.set(normalizeWord(word, caseSensitive), BigInt(mapping.number));
    }
  }
  return map;
}

/**
 * Extract scale word values from the word-to-number map
 */
export function extractScaleWords(wordToNumber: WordNumberMap): Set<number> {
  const scaleWords = new Set<number>();

  for (const [, number] of wordToNumber) {
    if (SCALE_VALUES.has(number)) {
      scaleWords.add(number);
    }
    // Also recognize dual form values (2x the base scale) as scale words
    // e.g., مليونان = 2000000 (2x million), Milioni = 2000000 (Italian dual)
    if (number >= 100 && SCALE_VALUES.has(number / 2)) {
      scaleWords.add(number);
    }
  }

  return scaleWords;
}

/**
 * Extract words that imply a coefficient of 2 when appearing alone as a scale word
 * (e.g., Italian "Milioni" = 2 million when alone, but "Dieci Milioni" = 10 million)
 */
export function extractImpliedDualWords(config: OriginalLocaleConfig, caseSensitive: boolean = false): Set<string> {
  const impliedDualWords = new Set<string>();

  if (config.pluralForms) {
    for (const [, forms] of Object.entries(config.pluralForms)) {
      const pluralForms = forms as PluralFormVariants;

      // Normalize all forms for comparison
      const dualNorm = pluralForms.dual ? normalizeWord(pluralForms.dual, caseSensitive) : null;
      const paucalNorm = pluralForms.paucal ? normalizeWord(pluralForms.paucal, caseSensitive) : null;
      /* v8 ignore next -- optional plural variant branch is data-driven and exercised via locale tests */
      const pluralNorm = pluralForms.plural ? normalizeWord(pluralForms.plural, caseSensitive) : null;

      // If dual is the SAME as paucal or plural (like Italian Milioni)
      // then this word implies 2 when appearing alone
      if (dualNorm && (dualNorm === paucalNorm || dualNorm === pluralNorm)) {
        impliedDualWords.add(dualNorm);
      }
    }
  }

  return impliedDualWords;
}

/**
 * Extract words that represent the number 1
 * Used to detect postfix qualifiers like Swahili "Mia Moja" = 100
 */
export function extractOneWords(wordToNumber: Map<string, number>): Set<string> {
  const oneWords = new Set<string>();
  for (const [word, num] of wordToNumber) {
    if (num === 1 && !word.includes(' ')) {
      oneWords.add(word);
    }
  }
  return oneWords;
}

/**
 * Detect if the locale uses postfix "one" qualifiers for scale words.
 * This is detected by the presence of "<scale> <one>" patterns in exactWordsMapping
 * where the scale word comes first followed by a "one" word.
 * e.g., Swahili "Mia Moja" (hundred one) = 100
 */
export function detectUsesPostfixOne(
  config: OriginalLocaleConfig,
  scaleWords: Set<number>,
  oneWords: Set<string>,
  caseSensitive: boolean = false,
): boolean {
  if (!config.exactWordsMapping) {
    return false;
  }

  for (const mapping of config.exactWordsMapping) {
    const value = mapping.value;
    if (typeof value !== 'string' || !value.includes(' ')) {
      continue;
    }

    const parts = value.split(' ');
    if (parts.length !== 2) {
      continue;
    }

    // Check if pattern is "<scale> <one>" (scale first, one second)
    const secondPart = normalizeWord(parts[1], caseSensitive);

    // First part should be a scale word, second part should be a "one" word
    // But we need to check by the mapped number, not just the word
    // For now, check if second part is in oneWords
    if (oneWords.has(secondPart)) {
      // This locale has a "<something> <one>" pattern
      // Check if the mapped number is a scale (100, 1000, etc.)
      const num = toNumber(mapping.number);
      /* v8 ignore next -- postfix-one detection is covered via direct tests and locale behavior */
      if (scaleWords.has(num)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Build currency word lists from locale config
 */
export function buildCurrencyWords(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): { mainUnit: string[]; fractionalUnit: string[] } {
  const mainUnit: string[] = [];
  const fractionalUnit: string[] = [];

  const currency = config.currency;

  // Main currency unit words
  /* v8 ignore next -- optional currency name field is covered via integration tests */
  if (currency.name) {
    mainUnit.push(normalizeWord(currency.name, caseSensitive));
  }
  if (currency.plural) {
    mainUnit.push(normalizeWord(currency.plural, caseSensitive));
  }
  if (currency.singular) {
    mainUnit.push(normalizeWord(currency.singular, caseSensitive));
  }

  // Fractional unit words
  const fractional = currency.fractionalUnit;
  if (fractional.name) {
    fractionalUnit.push(normalizeWord(fractional.name, caseSensitive));
  }
  if (fractional.plural) {
    fractionalUnit.push(normalizeWord(fractional.plural, caseSensitive));
  }
  if (fractional.singular) {
    fractionalUnit.push(normalizeWord(fractional.singular, caseSensitive));
  }

  return { mainUnit, fractionalUnit };
}

/** Build exact currency phrases for locale forms that already encode 1-10. */
export function buildCurrencySpecificForms(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): Map<string, { mainAmount: number; fractionalAmount: number }> {
  const forms = new Map<string, { mainAmount: number; fractionalAmount: number }>();
  const mainForms = Object.entries(config.currency.numberSpecificForms ?? {}).map(
    ([amount, phrase]) => [Number(amount), normalizeWord(phrase, caseSensitive)] as const,
  );
  const fractionalForms = Object.entries(config.currency.fractionalUnit.numberSpecificForms ?? {}).map(
    ([amount, phrase]) => [Number(amount), normalizeWord(phrase, caseSensitive)] as const,
  );

  for (const [mainAmount, phrase] of mainForms) {
    forms.set(phrase, { mainAmount, fractionalAmount: 0 });
  }
  for (const [fractionalAmount, phrase] of fractionalForms) {
    forms.set(phrase, { mainAmount: 0, fractionalAmount });
  }

  const separator = normalizeWord(config.texts.and, caseSensitive);
  for (const [mainAmount, mainPhrase] of mainForms) {
    for (const [fractionalAmount, fractionalPhrase] of fractionalForms) {
      forms.set([mainPhrase, separator, fractionalPhrase].filter(Boolean).join(' '), { mainAmount, fractionalAmount });
    }
  }

  return forms;
}

/**
 * Build ordinal word-to-number mapping from locale config
 */
export function buildOrdinalWordToNumberMap(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): WordNumberMap {
  const ordinalWordToNumber: WordNumberMap = new Map();

  // Process ordinalWordsMapping (e.g., First → 1, Second → 2)
  if (config.ordinalWordsMapping) {
    for (const mapping of config.ordinalWordsMapping) {
      const words = extractWordValue(mapping.value);
      for (const word of words) {
        const normalized = normalizeWord(word, caseSensitive);
        ordinalWordToNumber.set(normalized, toNumber(mapping.number));
        const suffixes = config.ordinalGenderSuffixMapping;
        if (suffixes && BigInt(mapping.number) !== 0n && word.endsWith(suffixes.masculine)) {
          const feminineWord = word.slice(0, -suffixes.masculine.length) + suffixes.feminine;
          ordinalWordToNumber.set(normalizeWord(feminineWord, caseSensitive), toNumber(mapping.number));
        }
        // Also add feminineValue / masculineValue variants on ordinal entries
        if ((mapping as { feminineValue?: string }).feminineValue) {
          const fn = normalizeWord((mapping as { feminineValue: string }).feminineValue, caseSensitive);
          ordinalWordToNumber.set(fn, toNumber(mapping.number));
        }
        if ((mapping as { masculineValue?: string }).masculineValue) {
          const mn = normalizeWord((mapping as { masculineValue: string }).masculineValue, caseSensitive);
          ordinalWordToNumber.set(mn, toNumber(mapping.number));
        }
      }
    }
  }

  // Process ordinalExactWordsMapping (e.g., "One Hundredth" → 100)
  // These are kept as single entries for exact matching
  if (config.ordinalExactWordsMapping) {
    for (const mapping of config.ordinalExactWordsMapping) {
      const words = extractWordValue(mapping.value);
      for (const word of words) {
        const normalized = normalizeWord(word, caseSensitive);
        ordinalWordToNumber.set(normalized, toNumber(mapping.number));
        const suffixes = config.ordinalGenderSuffixMapping;
        /* v8 ignore next -- no current locale combines exact ordinals with generated gender suffixes */
        if (suffixes && BigInt(mapping.number) !== 0n && word.endsWith(suffixes.masculine)) {
          /* v8 ignore next */
          const feminineWord = word.slice(0, -suffixes.masculine.length) + suffixes.feminine;
          /* v8 ignore next */
          ordinalWordToNumber.set(normalizeWord(feminineWord, caseSensitive), toNumber(mapping.number));
        }
      }
    }
  }

  return ordinalWordToNumber;
}

/**
 * Build formal word-to-number map from formalConfig (e.g., Chinese 大写/大寫)
 */
export function buildFormalWordToNumberMap(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): WordNumberMap | undefined {
  if (!config.formalConfig) {
    return undefined;
  }

  const formalMap: WordNumberMap = new Map();
  const fc = config.formalConfig;

  if (fc.numberWordsMapping) {
    for (const mapping of fc.numberWordsMapping) {
      const words = extractWordValue(mapping.value);
      for (const word of words) {
        formalMap.set(normalizeWord(word, caseSensitive), toNumber(mapping.number));
      }
      if (mapping.singularValue) {
        formalMap.set(normalizeWord(mapping.singularValue, caseSensitive), toNumber(mapping.number));
      }
    }
  }

  if (fc.exactWordsMapping) {
    for (const mapping of fc.exactWordsMapping) {
      const words = extractWordValue(mapping.value);
      for (const word of words) {
        if (!word.includes(' ')) {
          formalMap.set(normalizeWord(word, caseSensitive), toNumber(mapping.number));
        }
      }
    }
  }

  return formalMap.size > 0 ? formalMap : undefined;
}

/**
 * Build fraction denominator lookup map.
 * Maps each denominator word (normalised) → { places, isSingular }
 * so the parser can detect "Hundredths" → { places: 2, isSingular: false }
 */
export function buildFractionDenominatorMap(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): Map<string, { places: number; isSingular: boolean }> | undefined {
  if (!config.fractionDenominatorMapping && !config.decimalLengthWordMapping) {
    return undefined;
  }

  const map = new Map<string, { places: number; isSingular: boolean }>();

  for (const [placesStr, { singular, plural }] of Object.entries(config.fractionDenominatorMapping ?? {})) {
    const places = Number.parseInt(placesStr, 10);
    /* v8 ignore next -- singular denominator presence is data-driven and covered via locale suites */
    if (singular) {
      map.set(normalizeWord(singular, caseSensitive), { places, isSingular: true });
      // Also store a space-joined variant for hyphenated words (tokenizer splits on hyphens)
      const singularSpaced = singular.replace(/-/g, ' ');
      if (singularSpaced !== singular) {
        map.set(normalizeWord(singularSpaced, caseSensitive), { places, isSingular: true });
      }
    }
    /* v8 ignore next -- plural denominator presence is data-driven and covered via locale suites */
    if (plural) {
      map.set(normalizeWord(plural, caseSensitive), { places, isSingular: false });
      // Also store a space-joined variant for hyphenated words (tokenizer splits on hyphens)
      const pluralSpaced = plural.replace(/-/g, ' ');
      if (pluralSpaced !== plural) {
        map.set(normalizeWord(pluralSpaced, caseSensitive), { places, isSingular: false });
      }
    }
  }

  for (const [placesText, word] of Object.entries(config.decimalLengthWordMapping ?? {})) {
    const places = Number.parseInt(placesText, 10);
    if (word) {
      map.set(normalizeWord(word, caseSensitive), { places, isSingular: false });
    }
  }

  return map.size > 0 ? map : undefined;
}

/**
 * Build complete parser locale config from original to-words locale
 */
export function buildParserLocaleConfig(
  config: OriginalLocaleConfig,
  caseSensitive: boolean = false,
): ParserLocaleConfig {
  const wordToNumber = buildWordToNumberMap(config, caseSensitive);
  const bigintWordToNumber = buildBigIntWordToNumberMap(config, caseSensitive);
  const scaleWords = extractScaleWords(wordToNumber);
  const bigintScaleWords = extractBigIntScaleWords(config, bigintWordToNumber);
  const impliedDualWords = extractImpliedDualWords(config, caseSensitive);
  const oneWords = extractOneWords(wordToNumber);
  const currencyWords = buildCurrencyWords(config, caseSensitive);
  const currencySpecificForms = buildCurrencySpecificForms(config, caseSensitive);
  const ordinalWordToNumber = buildOrdinalWordToNumberMap(config, caseSensitive);
  const bigintOrdinalWordToNumber = buildBigIntOrdinalWordToNumberMap(config, caseSensitive);
  const exactWordToNumber = buildExactWordToNumberMap(config, caseSensitive);
  // Some locale data intentionally reuses cardinal wording for an ordinal.
  // The text is then ambiguous, so favor cardinal parsing unless the phrase has
  // an ordinal-only marker (a token absent from the cardinal vocabulary).
  for (const [phrase, ordinalValue] of bigintOrdinalWordToNumber) {
    if (
      bigintWordToNumber.get(phrase) === ordinalValue ||
      phrase.split(' ').every((token) => bigintWordToNumber.has(token))
    ) {
      bigintOrdinalWordToNumber.delete(phrase);
      ordinalWordToNumber.delete(phrase);
    }
  }
  const formalWordToNumber = buildFormalWordToNumberMap(config, caseSensitive);
  const fractionDenominatorMap = buildFractionDenominatorMap(config, caseSensitive);

  // Build text marker arrays (normalized)
  const texts = {
    and: config.texts.and ? [normalizeWord(config.texts.and, caseSensitive)] : [],
    minus: config.texts.minus ? [normalizeWord(config.texts.minus, caseSensitive)] : [],
    point: config.texts.point ? [normalizeWord(config.texts.point, caseSensitive)] : [],
    only: config.texts.only ? [normalizeWord(config.texts.only, caseSensitive)] : [],
  };

  // Detect if the locale uses postfix "one" qualifiers
  const usesPostfixOne = detectUsesPostfixOne(config, scaleWords, oneWords, caseSensitive);

  // ============ PRE-COMPUTE CACHED VALUES FOR PERFORMANCE ============

  // Pre-sort phrases for tokenization (sorted by word count desc, then length desc)
  const sortedPhrases = [...new Set([...wordToNumber.keys(), ...bigintWordToNumber.keys()])].sort((a, b) => {
    const wordsA = a.split(/\s+/).length;
    const wordsB = b.split(/\s+/).length;
    if (wordsB !== wordsA) {
      return wordsB - wordsA;
    }
    return b.length - a.length;
  });

  // Pre-filter multi-word phrases only (for slow path in tokenizer)
  const multiWordPhrases = sortedPhrases.filter((phrase) => phrase.includes(' '));

  // Pre-compute special words for concatenated tokenization
  const specialWords = [
    ...texts.minus,
    ...texts.point,
    ...texts.and,
    ...texts.only,
    ...currencyWords.mainUnit,
    ...currencyWords.fractionalUnit,
    ...Array.from(ordinalWordToNumber.keys()),
    ...(config.ordinalPrefix ? [normalizeWord(config.ordinalPrefix, caseSensitive)] : []),
    ...(config.ordinalSuffix ? [normalizeWord(config.ordinalSuffix, caseSensitive)] : []),
  ].filter((w) => w.length > 0);

  // Pre-sort words for concatenated tokenization (sorted by length desc)
  const allConcatenatedWords = [...bigintWordToNumber.keys(), ...bigintOrdinalWordToNumber.keys(), ...specialWords];
  const sortedConcatenatedWords = allConcatenatedWords.sort((a, b) => b.length - a.length);

  // Create Set for O(1) 'and' word lookup
  const andWordsSet = new Set(texts.and);

  // Pre-compute currency unit Sets and multi-word arrays for O(1) lookup
  const mainUnitSet = new Set<string>();
  const fractionalUnitSet = new Set<string>();
  const mainUnitMultiWord: string[][] = [];
  const fractionalUnitMultiWord: string[][] = [];

  for (const unit of currencyWords.mainUnit) {
    if (unit.includes(' ')) {
      mainUnitMultiWord.push(unit.split(' '));
    } else {
      mainUnitSet.add(unit);
    }
  }

  for (const unit of currencyWords.fractionalUnit) {
    if (unit.includes(' ')) {
      fractionalUnitMultiWord.push(unit.split(' '));
    } else {
      fractionalUnitSet.add(unit);
    }
  }

  const knownTokens = new Set<string>();
  const addKnownPhrase = (phrase: string): void => {
    knownTokens.add(phrase);
    for (const token of phrase.split(/[\s-]+/)) {
      /* v8 ignore next -- configured phrases are non-empty and the split expression coalesces separators */
      if (token) {
        knownTokens.add(token);
      }
    }
  };
  for (const phrase of [
    ...wordToNumber.keys(),
    ...bigintWordToNumber.keys(),
    ...ordinalWordToNumber.keys(),
    ...bigintOrdinalWordToNumber.keys(),
    ...exactWordToNumber.keys(),
    ...(formalWordToNumber?.keys() ?? []),
    ...(fractionDenominatorMap?.keys() ?? []),
    ...currencyWords.mainUnit,
    ...currencyWords.fractionalUnit,
    ...currencySpecificForms.keys(),
    ...texts.and,
    ...texts.minus,
    ...texts.point,
    ...texts.only,
  ]) {
    addKnownPhrase(phrase);
  }

  return {
    wordToNumber,
    bigintWordToNumber,
    bigintScaleWords,
    bigintOrdinalWordToNumber,
    exactWordToNumber,
    scaleWords,
    impliedDualWords,
    oneWords,
    usesPostfixOne,
    texts,
    currency: currencyWords,
    currencySpecificForms,
    currencyPrecision: config.currency.precision ?? 2,
    caseSensitive,
    trim: config.trim ?? false,
    scaleFirst: config.scaleFirst ?? false,
    ignoreZeroInDecimals: config.ignoreZeroInDecimals ?? false,
    splitWord: config.splitWord ? normalizeWord(config.splitWord, caseSensitive) : undefined,
    ordinalWordToNumber,
    ordinalSuffix: config.ordinalSuffix ? normalizeWord(config.ordinalSuffix, caseSensitive) : undefined,
    ordinalPrefix: config.ordinalPrefix ? normalizeWord(config.ordinalPrefix, caseSensitive) : undefined,
    formalWordToNumber,
    fractionDenominatorMap,
    fractionSingularRule: config.fractionSingularRule,
    // Cached values
    sortedPhrases,
    multiWordPhrases,
    specialWords,
    sortedConcatenatedWords,
    andWordsSet,
    mainUnitSet,
    fractionalUnitSet,
    mainUnitMultiWord,
    fractionalUnitMultiWord,
    knownTokens,
  };
}
