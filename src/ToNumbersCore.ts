/**
 * ToNumbersCore - Lightweight core class without bundled locales.
 *
 * This is the base class that contains all conversion logic but does NOT import
 * any locale files. It's designed for tree-shaking when used with per-locale entry points.
 *
 * For the full package with all locales, use `ToNumbers` from the main entry point.
 * For tree-shaken single-locale imports, use `ToNumbers` from a locale entry point:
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

import {
  type ConverterOptions,
  type ToNumbersOptions,
  type ParseResult,
  type ParserLocaleConfig,
  type LocaleInterface,
  type ConstructorOf,
  type NumberResult,
} from './types.js';
import { tokenize, tokenizeConcatenated, cleanInput, normalizeWord } from './tokenizer.js';
import { buildParserLocaleConfig } from './localeAdapter.js';
import { UnknownTokenError } from './errors.js';

export const DefaultConverterOptions: ConverterOptions = {
  currency: false,
};

export const DefaultToNumbersOptions: ToNumbersOptions = {
  localeCode: 'en-IN',
  converterOptions: DefaultConverterOptions,
};

export class ToNumbersCore {
  protected options: ToNumbersOptions & { converterOptions: ConverterOptions } = {
    converterOptions: DefaultConverterOptions,
  };

  protected locale: InstanceType<ConstructorOf<LocaleInterface>> | undefined = undefined;

  protected localeClass: ConstructorOf<LocaleInterface> | undefined = undefined;

  protected parserConfig: ParserLocaleConfig | undefined = undefined;

  constructor(options: ToNumbersOptions = {}) {
    this.options = Object.assign({}, DefaultToNumbersOptions, options, {
      converterOptions: options.converterOptions ?? DefaultConverterOptions,
    });
  }

  /**
   * Set a locale class directly.
   * @internal Used by per-locale entry points
   */
  public setLocale(localeClass: ConstructorOf<LocaleInterface>): this {
    this.localeClass = localeClass;
    this.locale = undefined;
    this.parserConfig = undefined;
    return this;
  }

  /**
   * Get the locale class. Must be set via setLocale() or overridden in subclass.
   */
  public getLocaleClass(): ConstructorOf<LocaleInterface> {
    if (this.localeClass === undefined) {
      throw new Error('No locale set. Use setLocale() or import from a locale-specific entry point');
    }
    return this.localeClass;
  }

  /**
   * Get the locale instance
   */
  public getLocale(): InstanceType<ConstructorOf<LocaleInterface>> {
    if (this.locale === undefined) {
      const LocaleClass = this.getLocaleClass();
      this.locale = new LocaleClass();
    }
    return this.locale;
  }

  /**
   * Get the parser configuration for the current locale
   */
  public getParserConfig(): ParserLocaleConfig {
    if (this.parserConfig === undefined) {
      const locale = this.getLocale();
      this.parserConfig = buildParserLocaleConfig(locale.config, false);
    }
    return this.parserConfig;
  }

  /**
   * Tokenize input based on locale settings
   * Uses pre-computed cached values for performance
   */
  protected getTokens(words: string): string[] {
    const config = this.getParserConfig();
    const cleaned = cleanInput(words);

    if (config.trim) {
      // Use pre-computed sortedConcatenatedWords for O(1) access instead of sorting on every call
      return tokenizeConcatenated(
        cleaned,
        config.wordToNumber,
        config.caseSensitive,
        config.specialWords,
        config.sortedConcatenatedWords,
      );
    }

    return tokenize(cleaned, {
      caseSensitive: config.caseSensitive,
      wordMap: config.wordToNumber,
      sortedPhrases: config.multiWordPhrases,
    });
  }

  /** Resolve exact cardinal phrases without letting them greedily consume prefixes. */
  protected getExactInteger(words: string, config: ParserLocaleConfig): NumberResult | null {
    const key = normalizeWord(cleanInput(words), config.caseSensitive);
    const value = config.exactWordToNumber.get(key);
    if (value === undefined) {
      return null;
    }
    return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;
  }

  /**
   * Tokenize using the formal word map (for Chinese 大写/大寫).
   * Falls back to null if no formalWordToNumber is configured.
   */
  protected getFormalTokens(words: string): string[] | null {
    const config = this.getParserConfig();
    if (!config.formalWordToNumber || config.formalWordToNumber.size === 0) {
      return null;
    }
    const cleaned = cleanInput(words);
    return tokenize(cleaned, {
      caseSensitive: config.caseSensitive,
      wordMap: config.formalWordToNumber,
      sortedPhrases: [],
    });
  }

  /**
   * Convert words to a number
   * Optimized: tokenizes once and reuses tokens for ordinal check and number parsing
   */
  public convert(words: string, options: ConverterOptions = {}): NumberResult {
    // Fast path: avoid Object.assign when no options passed (common case)
    const hasCustomOptions =
      options.currency !== undefined || options.currencyOptions !== undefined || options.strict !== undefined;
    const mergedOptions = hasCustomOptions
      ? Object.assign({}, this.options.converterOptions, options)
      : this.options.converterOptions;

    if (!this.isValidInput(words)) {
      throw new Error(`Invalid Input "${words}"`);
    }

    if (mergedOptions.currency) {
      const result = this.parseCurrency(words, mergedOptions);
      return result.value;
    }

    // Tokenize once and reuse for both ordinal check and number parsing
    const config = this.getParserConfig();
    const exactIntegerValue = this.getExactInteger(words, config);
    if (exactIntegerValue !== null) {
      return exactIntegerValue;
    }
    const tokens = this.getTokens(words);
    this.assertKnownTokens(tokens, config, mergedOptions.strict);

    if (tokens.length === 0) {
      // Try formal tokenization (e.g., Chinese 大写)
      const formalTokens = this.getFormalTokens(words);
      if (formalTokens && formalTokens.length > 0) {
        return this.parseNumberFromFormalTokens(formalTokens, config);
      }
      return 0;
    }

    const exactInteger = this.tryParseBigIntResult(tokens, config);
    if (exactInteger !== null) {
      return exactInteger.value;
    }

    const emittedFraction = this.tryParseEmittedFraction(tokens, config);
    if (emittedFraction !== null) {
      return emittedFraction;
    }

    // Try ordinal parsing first using pre-tokenized tokens
    const ordinalResult = this.parseOrdinalFromTokens(tokens, config);
    if (ordinalResult !== null) {
      return ordinalResult;
    }

    // Parse as regular number using pre-tokenized tokens
    const result = this.parseNumberFromTokens(tokens, config);

    // If result is 0 and we got tokens, try formal parsing as fallback
    if (result === 0 && config.formalWordToNumber) {
      const formalTokens = this.getFormalTokens(words);
      if (formalTokens && formalTokens.length > 0) {
        const formalResult = this.parseNumberFromFormalTokens(formalTokens, config);
        if (formalResult !== 0) {
          return formalResult;
        }
      }
    }

    return result;
  }

  /**
   * Parse words and return detailed result
   * Optimized: tokenizes once and reuses tokens
   */
  public parse(words: string, options: ConverterOptions = {}): ParseResult {
    // Fast path: avoid Object.assign when no options passed (common case)
    const hasCustomOptions =
      options.currency !== undefined || options.currencyOptions !== undefined || options.strict !== undefined;
    const mergedOptions = hasCustomOptions
      ? Object.assign({}, this.options.converterOptions, options)
      : this.options.converterOptions;

    if (!this.isValidInput(words)) {
      throw new Error(`Invalid Input "${words}"`);
    }

    if (mergedOptions.currency) {
      return this.parseCurrency(words, mergedOptions);
    }

    // Tokenize once and reuse
    const config = this.getParserConfig();
    const exactIntegerValue = this.getExactInteger(words, config);
    if (exactIntegerValue !== null) {
      return {
        value: exactIntegerValue,
        isCurrency: false,
        isNegative: false,
      };
    }
    const tokens = this.getTokens(words);
    this.assertKnownTokens(tokens, config, mergedOptions.strict);

    if (tokens.length === 0) {
      const formalTokens = this.getFormalTokens(words);
      if (formalTokens && formalTokens.length > 0) {
        const value = this.parseNumberFromFormalTokens(formalTokens, config);
        return {
          value,
          isCurrency: false,
          isNegative: value < 0,
        };
      }

      return {
        value: 0,
        isCurrency: false,
        isNegative: false,
      };
    }

    const exactInteger = this.tryParseBigIntResult(tokens, config);
    if (exactInteger !== null) {
      return {
        value: exactInteger.value,
        isCurrency: false,
        isNegative: exactInteger.value < 0n,
        ...(exactInteger.isOrdinal ? { isOrdinal: true } : {}),
      };
    }

    const emittedFraction = this.tryParseEmittedFraction(tokens, config);
    if (emittedFraction !== null) {
      return {
        value: emittedFraction,
        isCurrency: false,
        isNegative: emittedFraction < 0,
      };
    }

    // Try ordinal parsing first using pre-tokenized tokens
    const ordinalResult = this.parseOrdinalFromTokens(tokens, config);
    if (ordinalResult !== null) {
      return {
        value: ordinalResult,
        isCurrency: false,
        isNegative: ordinalResult < 0,
        isOrdinal: true,
      };
    }

    // Parse as regular number using pre-tokenized tokens
    const value = this.parseNumberFromTokens(tokens, config);

    if (value === 0 && config.formalWordToNumber) {
      const formalTokens = this.getFormalTokens(words);
      if (formalTokens && formalTokens.length > 0) {
        const formalValue = this.parseNumberFromFormalTokens(formalTokens, config);
        return {
          value: formalValue,
          isCurrency: false,
          isNegative: formalValue < 0,
        };
      }
    }

    return {
      value,
      isCurrency: false,
      isNegative: value < 0,
    };
  }

  /**
   * Parse a plain number (not currency) - public API that tokenizes
   */
  protected parseNumber(words: string): number {
    const config = this.getParserConfig();
    const tokens = this.getTokens(words);
    return this.parseNumberFromTokens(tokens, config);
  }

  /**
   * Parse integer phrases that require exact arithmetic. The existing Number
   * hot path remains unchanged for safe values and all decimal/currency input.
   */
  protected tryParseBigIntResult(
    tokens: string[],
    config: ParserLocaleConfig,
  ): { value: bigint; isOrdinal: boolean } | null {
    if (tokens.some((token) => config.texts.point.includes(token))) {
      return null;
    }

    let start = 0;
    let negative = false;
    if (config.texts.minus.includes(tokens[0])) {
      start = 1;
      negative = true;
    }
    const numberTokens = start === 0 ? tokens : tokens.slice(start);
    if (numberTokens.length === 0) {
      return null;
    }

    const maximumSafe = BigInt(Number.MAX_SAFE_INTEGER);
    const isUnsafeToken = (token: string): boolean =>
      (config.bigintWordToNumber.get(token) ?? 0n) > maximumSafe ||
      (config.bigintOrdinalWordToNumber.get(token) ?? 0n) > maximumSafe;
    const hasUnsafeToken = numberTokens.some(isUnsafeToken);
    const hasPotentiallyUnsafeToken =
      hasUnsafeToken ||
      numberTokens.some(
        (token) =>
          (config.bigintWordToNumber.get(token) ?? 0n) >= 1_000_000_000_000_000n ||
          (config.bigintOrdinalWordToNumber.get(token) ?? 0n) >= 1_000_000_000_000_000n,
      );

    // Exact multi-word ordinals and composite ordinals ending in a mapped phrase.
    for (let index = 0; index < numberTokens.length; index++) {
      const phrase = numberTokens.slice(index).join(' ');
      const ordinal = config.bigintOrdinalWordToNumber.get(phrase);
      if (ordinal === undefined) {
        continue;
      }
      if (ordinal <= maximumSafe && !hasPotentiallyUnsafeToken) {
        return null;
      }
      const prefix = index === 0 ? 0n : this.parseBigIntIntegerTokens(numberTokens.slice(0, index), config);
      const value = index > 0 && config.bigintScaleWords.has(ordinal) ? prefix * ordinal : prefix + ordinal;
      if (value <= maximumSafe) {
        return null;
      }
      return { value: negative ? -value : value, isOrdinal: true };
    }

    const lastToken = numberTokens.at(-1)!;
    if (config.ordinalSuffix && lastToken.endsWith(config.ordinalSuffix)) {
      const suffixIsSeparate = lastToken === config.ordinalSuffix && numberTokens.length > 1;
      const base = suffixIsSeparate ? numberTokens.at(-2)! : lastToken.slice(0, -config.ordinalSuffix.length);
      const ordinal = config.bigintWordToNumber.get(base);
      if (ordinal !== undefined && (ordinal > maximumSafe || hasPotentiallyUnsafeToken)) {
        const prefix = this.parseBigIntIntegerTokens(numberTokens.slice(0, suffixIsSeparate ? -2 : -1), config);
        const value = prefix > 0n && config.bigintScaleWords.has(ordinal) ? prefix * ordinal : prefix + ordinal;
        if (value <= maximumSafe) {
          return null;
        }
        return { value: negative ? -value : value, isOrdinal: true };
      }
    }

    if (!hasPotentiallyUnsafeToken) {
      return null;
    }
    const value = this.parseBigIntIntegerTokens(numberTokens, config);
    if (value <= maximumSafe) {
      return null;
    }
    return { value: negative ? -value : value, isOrdinal: false };
  }

  /** Parse cardinal integer tokens using exact BigInt scale composition. */
  protected parseBigIntIntegerTokens(tokens: string[], config: ParserLocaleConfig): bigint {
    const filtered = tokens.filter((token) => !config.andWordsSet.has(token));

    const parseRange = (start: number, end: number): bigint => {
      if (start >= end) {
        return 0n;
      }

      let highestIndex = -1;
      let highestValue = 0n;
      for (let index = start; index < end; index++) {
        const value = config.bigintWordToNumber.get(filtered[index]);
        if (value !== undefined && config.bigintScaleWords.has(value) && value > highestValue) {
          highestIndex = index;
          highestValue = value;
        }
      }

      if (highestIndex === -1) {
        let sum = 0n;
        for (let index = start; index < end; index++) {
          sum += config.bigintWordToNumber.get(filtered[index]) ?? 0n;
        }
        return sum;
      }

      const hasCoefficient = highestIndex > start;
      let left = hasCoefficient ? parseRange(start, highestIndex) : 1n;
      if (left === 0n) {
        left = 1n;
      }
      if (!hasCoefficient && config.impliedDualWords.has(filtered[highestIndex])) {
        left = 2n;
      }

      const rightStart = highestIndex + 1;
      let right = parseRange(rightStart, end);
      if (
        config.usesPostfixOne &&
        !hasCoefficient &&
        end - rightStart === 1 &&
        config.oneWords.has(filtered[rightStart])
      ) {
        right = 0n;
      }
      return left * highestValue + right;
    };

    return parseRange(0, filtered.length);
  }

  /**
   * Parse a plain number from pre-tokenized tokens
   * Optimized to avoid unnecessary array allocations
   */
  protected parseNumberFromTokens(tokens: string[], config: ParserLocaleConfig): number {
    if (tokens.length === 0) {
      return 0;
    }

    // Check for negative indicator
    let startIndex = 0;

    if (config.texts.minus.includes(tokens[0])) {
      startIndex = 1;
    }

    // Fast path: no negative prefix, no decimal - most common case
    if (startIndex === 0) {
      // Check for decimal point directly in tokens
      const pointIndex = this.findPointIndexInRange(tokens, 0, tokens.length, config);

      if (pointIndex === -1) {
        const fractionResult = this.tryParseFractionDecimal(tokens, config);
        if (fractionResult !== null) {
          return this.combineIntegerAndDecimal(0, fractionResult.value, fractionResult.places);
        }

        // No decimal point, parse entire array as integer
        const result = config.scaleFirst
          ? this.parseIntegerScaleFirst(tokens, config)
          : this.parseIntegerTokens(tokens, config);
        return result;
      }

      // Has decimal - need to slice for decimal handling
      const integerTokens = tokens.slice(0, pointIndex);
      const decimalTokens = tokens.slice(pointIndex + 1);

      const integerPart =
        integerTokens.length > 0
          ? config.scaleFirst
            ? this.parseIntegerScaleFirst(integerTokens, config)
            : this.parseIntegerTokens(integerTokens, config)
          : 0;
      const decimalResult = this.parseDecimalTokens(decimalTokens, config);

      if (decimalResult.places > 0) {
        return this.combineIntegerAndDecimal(integerPart, decimalResult.value, decimalResult.places);
      }
      return integerPart;
    }

    // Has negative prefix - need to slice
    const numberTokens = tokens.slice(startIndex);

    // Check for decimal point
    const pointIndex = this.findPointIndexInRange(numberTokens, 0, numberTokens.length, config);

    let integerPart = 0;
    let decimalPart = 0;
    let decimalPlaces = 0;

    if (pointIndex === -1) {
      const fractionResult = this.tryParseFractionDecimal(numberTokens, config);
      if (fractionResult !== null) {
        const result = this.combineIntegerAndDecimal(0, fractionResult.value, fractionResult.places);
        return -result;
      }

      // No decimal point, parse as integer
      integerPart = config.scaleFirst
        ? this.parseIntegerScaleFirst(numberTokens, config)
        : this.parseIntegerTokens(numberTokens, config);
    } else {
      // Parse integer and decimal parts
      const integerTokens = numberTokens.slice(0, pointIndex);
      const decimalTokens = numberTokens.slice(pointIndex + 1);

      integerPart =
        integerTokens.length > 0
          ? config.scaleFirst
            ? this.parseIntegerScaleFirst(integerTokens, config)
            : this.parseIntegerTokens(integerTokens, config)
          : 0;
      const decimalResult = this.parseDecimalTokens(decimalTokens, config);
      decimalPart = decimalResult.value;
      decimalPlaces = decimalResult.places;
    }

    let result = integerPart;
    if (pointIndex !== -1 && decimalPlaces > 0) {
      result = this.combineIntegerAndDecimal(integerPart, decimalPart, decimalPlaces);
    }

    return -result;
  }

  /**
   * Parse integer tokens for scale-first locales (e.g., ig-NG).
   * In scale-first order the scale word precedes its coefficient:
   *   "Puku Abụọ" = Thousand × 2 = 2000
   *   "Puku Abụọ Na Ise" = (1000 × 2) + 5 = 2005
   * Algorithm: iterate tokens; when a scale word is found, multiply it by what immediately follows.
   */
  protected parseIntegerScaleFirst(tokens: string[], config: ParserLocaleConfig): number {
    if (tokens.length === 0) {
      return 0;
    }

    let result = 0;
    let index = 0;

    while (index < tokens.length) {
      const token = tokens[index];

      if (config.andWordsSet.has(token)) {
        index++;
        continue;
      }

      const num = config.wordToNumber.get(token);

      if (num === undefined) {
        index++;
        continue;
      }

      if (config.scaleWords.has(num)) {
        if (index + 1 < tokens.length && config.andWordsSet.has(tokens[index + 1])) {
          result += num;
          index += 2;
          continue;
        }

        const coefficientStart = this.findNextScaleFirstValueIndex(tokens, index + 1, config);
        if (coefficientStart >= tokens.length) {
          result += num;
          break;
        }

        const coefficientRange = this.findScaleFirstCoefficientRange(tokens, coefficientStart, config);
        const coefficient =
          coefficientRange.end > coefficientStart
            ? this.parseScaleFirstAdditiveGroup(tokens, coefficientStart, coefficientRange.end, config)
            : 1;

        result += num * coefficient;
        index = coefficientRange.end;
        continue;
      }

      const additiveRange = this.findScaleFirstAdditiveRange(tokens, index, config);
      result += this.parseScaleFirstAdditiveGroup(tokens, index, additiveRange.end, config);
      index = additiveRange.end;
    }

    return result;
  }

  /**
   * Find the next non-connector token index in a scale-first locale.
   */
  protected findNextScaleFirstValueIndex(tokens: string[], start: number, config: ParserLocaleConfig): number {
    let index = start;

    while (index < tokens.length && config.andWordsSet.has(tokens[index])) {
      index++;
    }

    return index;
  }

  /**
   * Find the coefficient range that follows a scale word in a scale-first locale.
   * The coefficient is the longest descending additive group before the next scale group
   * or before the numeric magnitude would increase again.
   */
  protected findScaleFirstCoefficientRange(
    tokens: string[],
    start: number,
    config: ParserLocaleConfig,
  ): { end: number } {
    let end = start;
    let previousValue = Number.POSITIVE_INFINITY;

    while (end < tokens.length) {
      const token = tokens[end];

      if (config.andWordsSet.has(token)) {
        end++;
        continue;
      }

      const num = config.wordToNumber.get(token);

      if (num === undefined) {
        end++;
        continue;
      }

      if (config.scaleWords.has(num)) {
        break;
      }

      if (num > previousValue) {
        break;
      }

      previousValue = num;
      end++;
    }

    return { end };
  }

  /**
   * Find a descending additive group in a scale-first locale.
   */
  protected findScaleFirstAdditiveRange(tokens: string[], start: number, config: ParserLocaleConfig): { end: number } {
    let end = start;
    let previousValue = Number.POSITIVE_INFINITY;

    while (end < tokens.length) {
      if (config.andWordsSet.has(tokens[end])) {
        end++;
        continue;
      }

      const num = config.wordToNumber.get(tokens[end]);

      if (num === undefined) {
        end++;
        continue;
      }

      if (config.scaleWords.has(num) || num > previousValue) {
        break;
      }

      previousValue = num;
      end++;
    }

    return { end };
  }

  /**
   * Sum a simple additive group for a scale-first locale.
   */
  protected parseScaleFirstAdditiveGroup(
    tokens: string[],
    start: number,
    end: number,
    config: ParserLocaleConfig,
  ): number {
    let sum = 0;

    for (let i = start; i < end; i++) {
      if (config.andWordsSet.has(tokens[i])) {
        continue;
      }

      const num = config.wordToNumber.get(tokens[i]);
      if (num !== undefined && !config.scaleWords.has(num)) {
        sum += num;
      }
    }

    return sum;
  }

  /**
   * Parse formal-character tokens (e.g., Chinese 大写/大寫).
   * Uses the formalWordToNumber map instead of the normal wordToNumber.
   */
  protected parseNumberFromFormalTokens(formalTokens: string[], config: ParserLocaleConfig): number {
    if (!config.formalWordToNumber || formalTokens.length === 0) {
      return 0;
    }

    // Build a temporary config that swaps in the formal map
    const formalConfig: ParserLocaleConfig = {
      ...config,
      wordToNumber: config.formalWordToNumber,
    };

    return this.parseIntegerTokens(formalTokens, formalConfig);
  }

  /**
   * Check if the input contains ordinal words
   * Returns the ordinal token info if found, or null if not an ordinal
   */
  protected detectOrdinal(
    tokens: string[],
    config: ParserLocaleConfig,
  ): { isOrdinal: boolean; ordinalTokenIndex: number; ordinalValue: number } | null {
    if (tokens.length === 0 || config.ordinalWordToNumber.size === 0) {
      return null;
    }

    // Decimal expressions take precedence over ordinal-looking denominator
    // words. This also covers locales such as Persian where "and" and the
    // decimal separator are represented by the same word.
    if (this.findPointIndexInRange(tokens, 0, tokens.length, config) !== -1) {
      return null;
    }

    // Find the longest mapped ordinal suffix. This covers both complete phrases
    // ("One Hundredth") and composites ("Twenty Na Farko").
    for (let index = 0; index < tokens.length; index++) {
      const phrase = tokens.slice(index).join(' ');
      const exactMatch =
        config.ordinalWordToNumber.get(phrase) ?? config.ordinalWordToNumber.get(tokens.slice(index).join(''));
      if (exactMatch !== undefined) {
        return { isOrdinal: true, ordinalTokenIndex: index, ordinalValue: exactMatch };
      }
    }

    // Handle ordinalPrefix (e.g., Chinese "第" as first token)
    if (config.ordinalPrefix && tokens[0] === config.ordinalPrefix) {
      const withoutPrefix = tokens.slice(1);
      if (withoutPrefix.length === 0) {
        return null;
      }
      // Treat the remainder as a cardinal number — we'll return it as ordinal in
      // parseOrdinalFromTokens
      return { isOrdinal: true, ordinalTokenIndex: -1 /* sentinel */, ordinalValue: 0 };
    }

    // Exact last-token ordinals are already handled by the longest-suffix loop.
    const lastToken = tokens[tokens.length - 1];

    // Check for suffix-based ordinal (e.g., "Millionth" = "Million" + "th")
    if (config.ordinalSuffix && lastToken.endsWith(config.ordinalSuffix)) {
      if (lastToken === config.ordinalSuffix && tokens.length > 1) {
        return { isOrdinal: true, ordinalTokenIndex: tokens.length - 1, ordinalValue: 0 };
      }
      const baseWord = lastToken.slice(0, -config.ordinalSuffix.length);
      const baseValue = config.wordToNumber.get(baseWord);
      if (baseValue !== undefined) {
        return { isOrdinal: true, ordinalTokenIndex: tokens.length - 1, ordinalValue: baseValue };
      }
    }

    return null;
  }

  /**
   * Parse ordinal words to a number - public API that tokenizes
   * "First" → 1, "Twenty Third" → 23, "One Hundredth" → 100
   */
  protected parseOrdinal(words: string): number | null {
    const config = this.getParserConfig();
    const tokens = this.getTokens(words);
    return this.parseOrdinalFromTokens(tokens, config);
  }

  /**
   * Parse ordinal from pre-tokenized tokens
   * Optimized to avoid double tokenization
   */
  protected parseOrdinalFromTokens(tokens: string[], config: ParserLocaleConfig): number | null {
    if (tokens.length === 0) {
      return null;
    }

    // Check for negative (ordinals are typically non-negative, but handle gracefully)
    let startIndex = 0;
    if (config.texts.minus.includes(tokens[0])) {
      startIndex = 1;
    }

    // Fast path: no negative prefix (common case)
    const numberTokens = startIndex === 0 ? tokens : tokens.slice(startIndex);
    if (numberTokens.length === 0) {
      return null;
    }

    const ordinalInfo = this.detectOrdinal(numberTokens, config);
    if (!ordinalInfo) {
      return null;
    }

    // ordinalTokenIndex === -1 is the sentinel for ordinalPrefix case
    if (ordinalInfo.ordinalTokenIndex === -1) {
      // Strip the prefix token and parse the remainder as a cardinal number
      const remainder = numberTokens.slice(1);
      /* v8 ignore next -- defensive guard after ordinal-prefix detection */
      if (remainder.length === 0) {
        return null;
      }
      return this.parseIntegerTokens(remainder, config);
    }

    // If only ordinal token (e.g., "First", "Second")
    if (ordinalInfo.ordinalTokenIndex === 0 && numberTokens.length === 1) {
      return ordinalInfo.ordinalValue;
    }

    // Check for exact match (full phrase like "One Hundredth")
    if (ordinalInfo.ordinalTokenIndex === 0 && numberTokens.length > 1) {
      // The full phrase matched, return the value directly
      return ordinalInfo.ordinalValue;
    }

    // Composite ordinal: "Twenty Third" → "Twenty" (cardinal) + "Third" (ordinal)
    // Parse the cardinal part (all tokens before the ordinal)
    const cardinalTokens = numberTokens.slice(0, ordinalInfo.ordinalTokenIndex);
    const cardinalPart = this.parseIntegerTokens(cardinalTokens, config);
    if (cardinalPart > 0 && config.scaleWords.has(ordinalInfo.ordinalValue)) {
      return cardinalPart * ordinalInfo.ordinalValue;
    }
    return cardinalPart + ordinalInfo.ordinalValue;
  }

  /**
   * Parse currency format
   * Optimized: uses pre-computed currency unit Sets for fast lookup
   */
  protected parseCurrency(words: string, options: ConverterOptions): ParseResult {
    const config = this.getParserConfig();
    const tokens = this.getTokens(words);
    this.assertKnownTokens(tokens, config, options.strict);
    const precision = options.currencyOptions?.precision ?? config.currencyPrecision;

    if (tokens.length === 0) {
      return {
        value: 0,
        isCurrency: true,
        isNegative: false,
        currencyInfo: {
          mainAmount: 0,
          fractionalAmount: 0,
          precision,
          exactValue: '0',
        },
      };
    }

    // Check for negative indicator
    let isNegative = false;
    let tokenStart = 0;

    if (config.texts.minus.includes(tokens[0])) {
      isNegative = true;
      tokenStart = 1;
    }

    if (!options.currencyOptions && config.currencySpecificForms.size > 0) {
      const normalizedWords = normalizeWord(cleanInput(words), config.caseSensitive);
      const minus = config.texts.minus[0];
      const only = config.texts.only[0];
      let currencyPhrase = normalizedWords;
      if (minus && currencyPhrase.startsWith(`${minus} `)) {
        currencyPhrase = currencyPhrase.slice(minus.length).trim();
      }
      /* v8 ignore next -- no current number-specific currency locale places "only" in front */
      if (only && currencyPhrase.startsWith(`${only} `)) {
        currencyPhrase = currencyPhrase.slice(only.length).trim();
      }
      if (only && currencyPhrase.endsWith(` ${only}`)) {
        currencyPhrase = currencyPhrase.slice(0, -(only.length + 1)).trim();
      }
      const exactCurrency = config.currencySpecificForms.get(currencyPhrase);
      if (exactCurrency) {
        const unsignedValue = exactCurrency.mainAmount + exactCurrency.fractionalAmount / 10 ** precision;
        return {
          value: isNegative ? -unsignedValue : unsignedValue,
          isCurrency: true,
          isNegative,
          currencyInfo: {
            ...exactCurrency,
            precision,
            exactValue: this.formatExactCurrencyValue(
              exactCurrency.mainAmount,
              exactCurrency.fractionalAmount,
              precision,
              isNegative,
            ),
          },
        };
      }
    }

    // Check for "only" suffix
    let tokenEnd = tokens.length;
    if (tokenEnd > tokenStart && config.texts.only.includes(tokens[tokenEnd - 1])) {
      tokenEnd--;
    }

    // Fast path: use pre-computed Sets when no custom currency options
    let mainUnitMatch: { startIndex: number; endIndex: number } | null;
    let fractionalUnitMatch: { startIndex: number; endIndex: number } | null;

    if (!options.currencyOptions) {
      // Use pre-computed Sets for O(1) lookup
      mainUnitMatch = this.findCurrencyUnitInRange(
        tokens,
        tokenStart,
        tokenEnd,
        config.mainUnitSet,
        config.mainUnitMultiWord,
      );
      fractionalUnitMatch = this.findCurrencyUnitInRange(
        tokens,
        tokenStart,
        tokenEnd,
        config.fractionalUnitSet,
        config.fractionalUnitMultiWord,
      );
    } else {
      // Custom options - need to build temporary Sets
      const customConfig = this.getCurrencyConfig(options);
      mainUnitMatch = this.findCurrencyUnitInRange(
        tokens,
        tokenStart,
        tokenEnd,
        new Set(customConfig.mainUnit.filter((u) => !u.includes(' '))),
        customConfig.mainUnit.filter((u) => u.includes(' ')).map((u) => u.split(' ')),
      );
      fractionalUnitMatch = this.findCurrencyUnitInRange(
        tokens,
        tokenStart,
        tokenEnd,
        new Set(customConfig.fractionalUnit.filter((u) => !u.includes(' '))),
        customConfig.fractionalUnit.filter((u) => u.includes(' ')).map((u) => u.split(' ')),
      );
    }

    // A fractional-unit word can also be a number word (French "Cent").
    // When that creates an early false match, search again after the main unit.
    if (
      mainUnitMatch !== null &&
      fractionalUnitMatch !== null &&
      fractionalUnitMatch.startIndex < mainUnitMatch.endIndex
    ) {
      const currencyConfig = this.getCurrencyConfig(options);
      fractionalUnitMatch = this.findCurrencyUnitInRange(
        tokens,
        mainUnitMatch.endIndex,
        tokenEnd,
        new Set(currencyConfig.fractionalUnit.filter((unit) => !unit.includes(' '))),
        currencyConfig.fractionalUnit.filter((unit) => unit.includes(' ')).map((unit) => unit.split(' ')),
      );
    }

    let mainAmount: NumberResult = 0;
    let fractionalAmount = 0;

    if (mainUnitMatch === null && fractionalUnitMatch === null) {
      // No currency units found, treat as plain number
      const numberTokens = tokens.slice(tokenStart, tokenEnd);
      mainAmount =
        this.tryParseBigIntResult(numberTokens, config)?.value ?? this.parseNumberFromTokens(numberTokens, config);
    } else if (mainUnitMatch !== null && fractionalUnitMatch === null) {
      // Only a main currency unit. Some locales emit a decimal/fraction before it,
      // while others emit unnamed fractional digits after it.
      const beforeMain = tokens.slice(tokenStart, mainUnitMatch.startIndex);
      mainAmount =
        this.tryParseBigIntResult(beforeMain, config)?.value ?? this.parseNumberFromTokens(beforeMain, config);
      let trailingStart = mainUnitMatch.endIndex;
      if (trailingStart < tokenEnd && config.andWordsSet.has(tokens[trailingStart])) {
        trailingStart++;
      }
      if (trailingStart < tokenEnd) {
        fractionalAmount = this.parseIntegerTokensInRange(tokens, trailingStart, tokenEnd, config);
      }
    } else if (mainUnitMatch === null && fractionalUnitMatch !== null) {
      // Only fractional unit
      fractionalAmount = this.parseIntegerTokensInRange(tokens, tokenStart, fractionalUnitMatch.startIndex, config);
      /* v8 ignore start -- all currency-unit combinations are covered; V8 still attributes a synthetic branch here */
    } else if (mainUnitMatch !== null && fractionalUnitMatch !== null) {
      // Both units present
      const mainTokens = tokens.slice(tokenStart, mainUnitMatch.startIndex);
      mainAmount =
        this.tryParseBigIntResult(mainTokens, config)?.value ?? this.parseNumberFromTokens(mainTokens, config);

      // Find "and" separator between main and fractional
      let fractionalStart = mainUnitMatch.endIndex;
      if (fractionalStart < tokenEnd && config.andWordsSet.has(tokens[fractionalStart])) {
        fractionalStart++;
      }

      fractionalAmount = this.parseIntegerTokensInRange(
        tokens,
        fractionalStart,
        fractionalUnitMatch.startIndex,
        config,
      );
    }
    /* v8 ignore stop */

    // Respect the locale's fractional-unit precision (for example, OMR and IQD use 3).
    const unsignedValue: NumberResult =
      typeof mainAmount === 'bigint' && fractionalAmount === 0
        ? mainAmount
        : Number(mainAmount) + fractionalAmount / 10 ** precision;
    const value = isNegative ? -unsignedValue : unsignedValue;

    return {
      value,
      isCurrency: true,
      isNegative,
      currencyInfo: {
        mainAmount,
        fractionalAmount,
        precision,
        exactValue: this.formatExactCurrencyValue(mainAmount, fractionalAmount, precision, isNegative),
      },
    };
  }

  protected formatExactCurrencyValue(
    mainAmount: NumberResult,
    fractionalAmount: number,
    precision: number,
    isNegative: boolean,
  ): string {
    const sign = isNegative && (mainAmount !== 0 || fractionalAmount !== 0) ? '-' : '';
    const integer = typeof mainAmount === 'bigint' ? mainAmount.toString() : Math.trunc(mainAmount).toString();
    if (precision === 0 || fractionalAmount === 0) {
      return sign + integer;
    }
    return `${sign}${integer}.${fractionalAmount.toString().padStart(precision, '0')}`;
  }

  protected assertKnownTokens(tokens: readonly string[], config: ParserLocaleConfig, strict?: boolean): void {
    if (!strict) {
      return;
    }
    const unknown = tokens.filter((token) => !config.knownTokens.has(token));
    if (unknown.length > 0) {
      throw new UnknownTokenError(this.options.localeCode ?? 'custom', [...new Set(unknown)]);
    }
  }

  /**
   * Find currency unit in a range of tokens using pre-computed Sets
   * Returns absolute indices (not relative to start)
   */
  protected findCurrencyUnitInRange(
    tokens: string[],
    start: number,
    end: number,
    singleWordSet: Set<string>,
    multiWordUnits: string[][],
  ): { startIndex: number; endIndex: number } | null {
    for (let i = start; i < end; i++) {
      // First check for multi-word matches starting at position i
      for (const unitParts of multiWordUnits) {
        let matches = true;
        for (let j = 0; j < unitParts.length; j++) {
          if (i + j >= end || tokens[i + j] !== unitParts[j]) {
            matches = false;
            break;
          }
        }
        if (matches) {
          return { startIndex: i, endIndex: i + unitParts.length };
        }
      }

      // Then check for single token match using Set for O(1) lookup
      if (singleWordSet.has(tokens[i])) {
        return { startIndex: i, endIndex: i + 1 };
      }
    }
    return null;
  }

  /**
   * Parse integer tokens in a range (without creating a new array)
   */
  protected parseIntegerTokensInRange(
    tokens: string[],
    start: number,
    end: number,
    config: ParserLocaleConfig,
  ): number {
    if (start >= end) {
      return 0;
    }

    if (config.scaleFirst) {
      return this.parseIntegerScaleFirst(tokens.slice(start, end), config);
    }

    // Fast path: filter "and" words and collect scale positions in one pass
    const hasAndWords = config.andWordsSet.size > 0;
    const filteredTokens: string[] = [];
    const scalePositions: Array<{ filteredIndex: number; value: number; token: string }> = [];

    for (let i = start; i < end; i++) {
      const token = tokens[i];
      if (hasAndWords && config.andWordsSet.has(token)) {
        continue;
      }
      const num = config.wordToNumber.get(token);
      if (num !== undefined && config.scaleWords.has(num)) {
        scalePositions.push({ filteredIndex: filteredTokens.length, value: num, token });
      }
      filteredTokens.push(token);
    }

    if (filteredTokens.length === 0) {
      return 0;
    }

    // Fast path: no scale words, just sum the simple numbers
    if (scalePositions.length === 0) {
      let sum = 0;
      for (const token of filteredTokens) {
        const num = config.wordToNumber.get(token);
        if (num !== undefined) {
          sum += num;
        }
      }
      return sum;
    }

    // We have scale words - use the optimized parser with pre-computed scale positions
    return this.parseIntegerTokensWithScales(
      filteredTokens,
      0,
      filteredTokens.length,
      config,
      scalePositions,
      0,
      scalePositions.length,
    );
  }

  /**
   * Get currency configuration, with optional overrides
   */
  protected getCurrencyConfig(options: ConverterOptions): { mainUnit: string[]; fractionalUnit: string[] } {
    const config = this.getParserConfig();

    if (options.currencyOptions) {
      const mainUnit: string[] = [];
      const fractionalUnit: string[] = [];

      // Add custom currency names
      if (options.currencyOptions.name) {
        mainUnit.push(options.currencyOptions.name.toLowerCase());
      }
      if (options.currencyOptions.plural) {
        mainUnit.push(options.currencyOptions.plural.toLowerCase());
      }
      if (options.currencyOptions.singular) {
        mainUnit.push(options.currencyOptions.singular.toLowerCase());
      }

      // Add custom fractional unit names
      if (options.currencyOptions.fractionalUnit) {
        if (options.currencyOptions.fractionalUnit.name) {
          fractionalUnit.push(options.currencyOptions.fractionalUnit.name.toLowerCase());
        }
        if (options.currencyOptions.fractionalUnit.plural) {
          fractionalUnit.push(options.currencyOptions.fractionalUnit.plural.toLowerCase());
        }
        if (options.currencyOptions.fractionalUnit.singular) {
          fractionalUnit.push(options.currencyOptions.fractionalUnit.singular.toLowerCase());
        }
      }

      // Combine with locale defaults
      return {
        mainUnit: [...new Set([...mainUnit, ...config.currency.mainUnit])],
        fractionalUnit: [...new Set([...fractionalUnit, ...config.currency.fractionalUnit])],
      };
    }

    return config.currency;
  }

  /**
   * Parse integer tokens into a number
   * Optimized iterative approach: processes scale words from highest to lowest
   * to minimize array allocations and recursive calls
   */
  protected parseIntegerTokens(tokens: string[], config: ParserLocaleConfig): number {
    if (tokens.length === 0) {
      return 0;
    }

    // Fast path: if no "and" words, we can work directly with the original tokens
    const hasAndWords = config.andWordsSet.size > 0;

    if (!hasAndWords) {
      // No "and" words - work directly with original tokens (avoids allocation)
      return this.parseIntegerTokensNoAnd(tokens, config);
    }

    // Has "and" words - need to filter them out first
    // Single pass: collect scale word positions AND filter tokens simultaneously
    let effectiveLength = 0;

    const scalePositions: Array<{ filteredIndex: number; value: number; token: string }> = [];

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (config.andWordsSet.has(token)) {
        continue; // Skip "and" words
      }
      const num = config.wordToNumber.get(token);
      if (num !== undefined && config.scaleWords.has(num)) {
        scalePositions.push({ filteredIndex: effectiveLength, value: num, token });
      }
      effectiveLength++;
    }

    if (effectiveLength === 0) {
      return 0;
    }

    // Fast path: no scale words, just sum the simple numbers
    if (scalePositions.length === 0) {
      let sum = 0;
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (config.andWordsSet.has(token)) {
          continue;
        }
        const num = config.wordToNumber.get(token);
        if (num !== undefined) {
          sum += num;
        }
      }
      return sum;
    }

    // Build filtered array for locales with "and" words
    const filteredTokens: string[] = [];
    filteredTokens.length = effectiveLength;
    let filteredIdx = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!config.andWordsSet.has(token)) {
        filteredTokens[filteredIdx++] = token;
      }
    }

    return this.parseIntegerTokensWithScales(
      filteredTokens,
      0,
      effectiveLength,
      config,
      scalePositions,
      0,
      scalePositions.length,
    );
  }

  /**
   * Optimized path for locales without "and" words (most common case)
   * Avoids creating a filtered array by working directly with original tokens
   * Uses parallel arrays instead of object array for better cache locality
   */
  protected parseIntegerTokensNoAnd(tokens: string[], config: ParserLocaleConfig): number {
    const len = tokens.length;

    // Single pass: collect scale positions using parallel arrays (better cache locality)
    // Pre-allocate with reasonable capacity to avoid resizing
    const scaleIndices: number[] = [];
    const scaleValues: number[] = [];
    const scaleTokens: string[] = [];

    for (let i = 0; i < len; i++) {
      const token = tokens[i];
      const num = config.wordToNumber.get(token);
      if (num !== undefined && config.scaleWords.has(num)) {
        scaleIndices.push(i);
        scaleValues.push(num);
        scaleTokens.push(token);
      }
    }

    const scaleCount = scaleIndices.length;

    // Fast path: no scale words, just sum all numbers
    if (scaleCount === 0) {
      let sum = 0;
      for (let i = 0; i < len; i++) {
        const num = config.wordToNumber.get(tokens[i]);
        if (num !== undefined) {
          sum += num;
        }
      }
      return sum;
    }

    // Use parallel arrays for the recursive parser
    return this.parseWithParallelScales(tokens, 0, len, config, scaleIndices, scaleValues, scaleTokens, 0, scaleCount);
  }

  /**
   * Iterative parser using parallel arrays for scale word tracking
   * Better cache locality than object arrays
   */
  protected parseWithParallelScales(
    tokens: string[],
    start: number,
    end: number,
    config: ParserLocaleConfig,
    scaleIndices: number[],
    scaleValues: number[],
    scaleTokens: string[],
    scaleStart: number,
    scaleEnd: number,
  ): number {
    if (start >= end) {
      return 0;
    }

    // Find the highest scale word in the given scale range that's within [start, end)
    let highestIdx = -1;
    let highestValue = 0;
    let highestToken = '';
    let highestScalePos = -1;

    for (let i = scaleStart; i < scaleEnd; i++) {
      const idx = scaleIndices[i];
      if (idx >= start && idx < end) {
        const val = scaleValues[i];
        if (val > highestValue) {
          highestValue = val;
          highestIdx = idx;
          highestToken = scaleTokens[i];
          highestScalePos = i;
        }
      }
    }

    if (highestIdx === -1) {
      // No scale words in this range, sum up simple numbers
      let sum = 0;
      for (let i = start; i < end; i++) {
        const num = config.wordToNumber.get(tokens[i]);
        if (num !== undefined) {
          sum += num;
        }
      }
      return sum;
    }

    // Parse left side (multiplier for the scale)
    let leftValue = 1;
    const hasExplicitLeftCoefficient = highestIdx > start;
    if (hasExplicitLeftCoefficient) {
      leftValue = this.parseWithParallelScales(
        tokens,
        start,
        highestIdx,
        config,
        scaleIndices,
        scaleValues,
        scaleTokens,
        scaleStart,
        highestScalePos,
      );
      if (leftValue === 0) {
        leftValue = 1;
      }
    } else if (config.impliedDualWords.has(highestToken)) {
      leftValue = 2;
    }

    // Parse right side (remainder after scale)
    let rightValue = 0;
    const rightStart = highestIdx + 1;
    if (rightStart < end) {
      // Check for the "<scale> <one>" postfix pattern
      const rightLength = end - rightStart;
      if (
        config.usesPostfixOne &&
        !hasExplicitLeftCoefficient &&
        rightLength === 1 &&
        config.oneWords.has(tokens[rightStart])
      ) {
        const rightNum = config.wordToNumber.get(tokens[rightStart]);
        const isScaleWord = rightNum !== undefined && config.scaleWords.has(rightNum);
        if (!isScaleWord) {
          rightValue = 0;
        } else {
          rightValue = this.parseWithParallelScales(
            tokens,
            rightStart,
            end,
            config,
            scaleIndices,
            scaleValues,
            scaleTokens,
            highestScalePos + 1,
            scaleEnd,
          );
        }
      } else {
        rightValue = this.parseWithParallelScales(
          tokens,
          rightStart,
          end,
          config,
          scaleIndices,
          scaleValues,
          scaleTokens,
          highestScalePos + 1,
          scaleEnd,
        );
      }
    }

    return leftValue * highestValue + rightValue;
  }

  /**
   * Iterative integer parser that uses pre-computed scale positions
   * Avoids rescanning for scale words in each recursive call
   */
  protected parseIntegerTokensWithScales(
    tokens: string[],
    start: number,
    end: number,
    config: ParserLocaleConfig,
    scalePositions: Array<{ filteredIndex: number; value: number; token: string }>,
    scaleStart: number,
    scaleEnd: number,
  ): number {
    if (start >= end) {
      return 0;
    }

    // Find the highest scale word in the given scale range that's within [start, end)
    let highestIdx = -1;
    let highestValue = 0;
    let highestToken = '';
    let highestScalePos = -1;

    for (let i = scaleStart; i < scaleEnd; i++) {
      const sp = scalePositions[i];
      if (sp.filteredIndex >= start && sp.filteredIndex < end) {
        if (sp.value > highestValue) {
          highestValue = sp.value;
          highestIdx = sp.filteredIndex;
          highestToken = sp.token;
          highestScalePos = i;
        }
      }
    }

    if (highestIdx === -1) {
      // No scale words in this range, sum up simple numbers
      let sum = 0;
      for (let i = start; i < end; i++) {
        const num = config.wordToNumber.get(tokens[i]);
        if (num !== undefined) {
          sum += num;
        }
      }
      return sum;
    }

    // Parse left side (multiplier for the scale)
    let leftValue = 1;
    const hasExplicitLeftCoefficient = highestIdx > start;
    if (hasExplicitLeftCoefficient) {
      // Recursively parse left side with scale positions before the highest
      leftValue = this.parseIntegerTokensWithScales(
        tokens,
        start,
        highestIdx,
        config,
        scalePositions,
        scaleStart,
        highestScalePos,
      );
      if (leftValue === 0) {
        leftValue = 1;
      }
    } else if (config.impliedDualWords.has(highestToken)) {
      leftValue = 2;
    }

    // Parse right side (remainder after scale)
    let rightValue = 0;
    const rightStart = highestIdx + 1;
    if (rightStart < end) {
      // Check for the "<scale> <one>" postfix pattern
      const rightLength = end - rightStart;
      if (
        config.usesPostfixOne &&
        !hasExplicitLeftCoefficient &&
        rightLength === 1 &&
        config.oneWords.has(tokens[rightStart])
      ) {
        // Check if this single token is a scale word
        const rightNum = config.wordToNumber.get(tokens[rightStart]);
        const isScaleWord = rightNum !== undefined && config.scaleWords.has(rightNum);
        if (!isScaleWord) {
          // It's a postfix one, don't add it
          rightValue = 0;
        } else {
          rightValue = this.parseIntegerTokensWithScales(
            tokens,
            rightStart,
            end,
            config,
            scalePositions,
            highestScalePos + 1,
            scaleEnd,
          );
        }
      } else {
        rightValue = this.parseIntegerTokensWithScales(
          tokens,
          rightStart,
          end,
          config,
          scalePositions,
          highestScalePos + 1,
          scaleEnd,
        );
      }
    }

    return leftValue * highestValue + rightValue;
  }

  /**
   * Parse decimal tokens (digits after decimal point)
   * Returns both the numeric value and the number of decimal places
   */
  protected parseDecimalTokens(tokens: string[], config: ParserLocaleConfig): { value: number; places: number } {
    if (tokens.length === 0) {
      return { value: 0, places: 0 };
    }

    // Check if it's digit-by-digit (e.g., "zero four five")
    // This happens when the first token is zero, indicating leading zeros
    const firstDigit = config.wordToNumber.get(tokens[0]);
    const hasZeroPrefix = firstDigit === 0;

    if (hasZeroPrefix || this.isAllSingleDigits(tokens, config)) {
      // Parse digit by digit
      let decimalStr = '';
      for (const token of tokens) {
        const digit = config.wordToNumber.get(token);
        if (digit !== undefined && digit >= 0 && digit <= 9) {
          decimalStr += digit.toString();
        }
      }
      const places = decimalStr.length;
      const value = Number.parseInt(decimalStr, 10) || 0;
      return { value, places };
    }

    // ---- Fraction-style decimal: "Forty Five Hundredths" → 0.45 ----
    if (config.fractionDenominatorMap && config.fractionDenominatorMap.size > 0) {
      const fractionResult = this.tryParseFractionDecimal(tokens, config, true);
      if (fractionResult !== null) {
        return fractionResult;
      }
    }

    // Parse as a regular number (e.g., "sixty three" => 63)
    const value = this.parseIntegerTokens(tokens, config);
    const places = value === 0 ? 0 : Math.floor(Math.log10(value)) + 1;
    return { value, places };
  }

  /**
   * Try to parse fraction-style decimal tokens (e.g., ["forty", "five", "hundredths"])
   * Returns { value, places } if the last token is a recognised denominator word, null otherwise.
   */
  protected tryParseFractionDecimal(
    tokens: string[],
    config: ParserLocaleConfig,
    allowAmbiguousScaleDenominator: boolean = false,
  ): { value: number; places: number } | null {
    if (!config.fractionDenominatorMap || tokens.length === 0) {
      return null;
    }

    // Check last 1, 2, or 3 tokens as the denominator key (supports multi-word denominators)
    // Iterate longest-first so a 3-word denominator beats a 1-word suffix match
    const maxKeyLen = Math.min(3, tokens.length);
    for (let keyLen = maxKeyLen; keyLen >= 1; keyLen--) {
      const denominatorKey = tokens.slice(tokens.length - keyLen).join(' ');
      const denomInfo = config.fractionDenominatorMap.get(denominatorKey);
      if (!denomInfo) {
        continue;
      }

      const denominatorNumber = config.wordToNumber.get(denominatorKey);
      if (
        !allowAmbiguousScaleDenominator &&
        denominatorNumber !== undefined &&
        config.scaleWords.has(denominatorNumber)
      ) {
        continue;
      }

      const { places } = denomInfo;
      const numeratorTokens = tokens.slice(0, tokens.length - keyLen);

      // Strip any leading 'and' from the numerator (some locales include it)
      let numStart = 0;
      if (numeratorTokens.length > 0 && config.andWordsSet.has(numeratorTokens[0])) {
        numStart = 1;
      }

      let numerator = 0;
      if (numeratorTokens.length - numStart > 0) {
        numerator = this.parseIntegerTokens(numeratorTokens.slice(numStart), config);
      }

      return { value: numerator, places };
    }

    return null;
  }

  /** Parse the positional fraction grammar emitted by to-words before ordinal detection. */
  protected tryParseEmittedFraction(tokens: string[], config: ParserLocaleConfig): number | null {
    if (!config.fractionDenominatorMap || tokens.length === 0) {
      return null;
    }

    const isNegative = config.texts.minus.includes(tokens[0]);
    const numberTokens = isNegative ? tokens.slice(1) : tokens;
    if (numberTokens.length === 0) {
      return null;
    }

    for (let separatorIndex = numberTokens.length - 1; separatorIndex >= 0; separatorIndex--) {
      if (!config.andWordsSet.has(numberTokens[separatorIndex])) {
        continue;
      }
      const fraction = this.tryParseFractionDecimal(numberTokens.slice(separatorIndex + 1), config, true);
      if (fraction === null || fraction.value <= 0 || fraction.value >= 10 ** fraction.places) {
        continue;
      }
      const integerTokens = numberTokens.slice(0, separatorIndex);
      const integerValues = integerTokens
        .filter((token) => !config.andWordsSet.has(token))
        .map((token) => config.wordToNumber.get(token))
        .filter((value): value is number => value !== undefined);
      let validIntegerComposition = integerValues.length > 0;
      for (let index = 1; index < integerValues.length; index++) {
        if (integerValues[index] > integerValues[index - 1] && !config.scaleWords.has(integerValues[index])) {
          validIntegerComposition = false;
          break;
        }
      }
      if (!validIntegerComposition) {
        continue;
      }
      const integerPart = this.parseIntegerTokens(integerTokens, config);
      const value = this.combineIntegerAndDecimal(integerPart, fraction.value, fraction.places);
      return isNegative ? -value : value;
    }

    if (!config.ignoreZeroInDecimals) {
      return null;
    }
    const fraction = this.tryParseFractionDecimal(numberTokens, config, true);
    if (fraction === null || fraction.value <= 0 || fraction.value >= 10 ** fraction.places) {
      return null;
    }
    const value = this.combineIntegerAndDecimal(0, fraction.value, fraction.places);
    return isNegative ? -value : value;
  }

  /**
   * Check if all tokens are single digit numbers (0-9)
   */
  protected isAllSingleDigits(tokens: string[], config: ParserLocaleConfig): boolean {
    for (const token of tokens) {
      const num = config.wordToNumber.get(token);
      if (num === undefined || num < 0 || num > 9) {
        return false;
      }
    }
    return true;
  }

  /**
   * Combine integer and decimal parts
   */
  protected combineIntegerAndDecimal(integerPart: number, decimalPart: number, decimalPlaces: number): number {
    if (decimalPart === 0 || decimalPlaces === 0) {
      return integerPart;
    }

    const divisor = Math.pow(10, decimalPlaces);
    return integerPart + decimalPart / divisor;
  }

  /**
   * Find the index of a point/decimal separator within a range
   * Optimized version that works on a range without creating new arrays
   */
  protected findPointIndexInRange(tokens: string[], start: number, end: number, config: ParserLocaleConfig): number {
    // If point and 'and' words are the same, we can't reliably distinguish them in general.
    // However, when a fractionDenominatorMap is present, the 'and/point' word can serve as a
    // decimal separator when followed by a fraction denominator expression.
    const pointWord = config.texts.point[0];
    const andWord = config.texts.and[0];
    if (pointWord && andWord && pointWord === andWord) {
      if (config.ignoreZeroInDecimals) {
        for (let i = start; i < end; i++) {
          if (config.texts.point.includes(tokens[i]) && i === start && i + 1 < end) {
            return i - start;
          }
        }
      }

      // Special case: if fractionDenominatorMap exists, try to find an 'and' word that
      // precedes a valid fraction denominator in the remaining tokens
      if (config.fractionDenominatorMap && config.fractionDenominatorMap.size > 0) {
        for (let i = start; i < end; i++) {
          if (config.texts.point.includes(tokens[i])) {
            // Check if the tokens after this position form a valid fraction decimal
            const afterTokens = tokens.slice(i + 1, end);
            if (afterTokens.length > 0) {
              const maxKeyLen = Math.min(3, afterTokens.length);
              for (let keyLen = maxKeyLen; keyLen >= 1; keyLen--) {
                const denominatorKey = afterTokens.slice(afterTokens.length - keyLen).join(' ');
                if (config.fractionDenominatorMap.has(denominatorKey)) {
                  const numeratorTokens = afterTokens.slice(0, afterTokens.length - keyLen);
                  const values = numeratorTokens
                    .filter((token) => !config.andWordsSet.has(token))
                    .map((token) => config.wordToNumber.get(token))
                    .filter((value): value is number => value !== undefined);
                  let validComposition = values.length > 0;
                  for (let valueIndex = 1; valueIndex < values.length; valueIndex++) {
                    if (values[valueIndex] > values[valueIndex - 1] && !config.scaleWords.has(values[valueIndex])) {
                      validComposition = false;
                      break;
                    }
                  }
                  if (validComposition) {
                    return i - start;
                  }
                }
              }
            }
          }
        }
      }
      return -1;
    }

    for (let i = start; i < end; i++) {
      if (config.texts.point.includes(tokens[i])) {
        return i - start; // Return relative index
      }
    }
    return -1;
  }

  /**
   * Check if input is valid
   * Optimized to avoid calling cleanInput for performance
   */
  public isValidInput(input: string | null | undefined): boolean {
    if (input === null || input === undefined) {
      return false;
    }

    if (typeof input !== 'string') {
      return false;
    }

    // Fast path: just check if there's any non-whitespace content
    // Avoid calling cleanInput which does regex operations
    for (let i = 0; i < input.length; i++) {
      const c = input.charCodeAt(i);
      // Check for non-whitespace (space, tab, newline, carriage return)
      if (c !== 32 && c !== 9 && c !== 10 && c !== 13) {
        return true;
      }
    }
    return false;
  }
}
