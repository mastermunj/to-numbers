/**
 * Reverse mapping: word → number
 */
export type WordNumberMap = Map<string, number>;

/**
 * Public conversion result. Safe integers and decimals remain numbers; integer
 * phrases beyond Number.MAX_SAFE_INTEGER are returned exactly as bigint.
 */
export type NumberResult = number | bigint;

export type NumberInput = number | bigint | string;

export type ConversionForm = 'cardinal' | 'ordinal' | 'currency';

/**
 * Parse result with detailed information
 */
export interface ParseResult {
  value: NumberResult;
  isCurrency: boolean;
  isNegative: boolean;
  isOrdinal?: boolean;
  currencyInfo?: {
    mainAmount: NumberResult;
    fractionalAmount: number;
    /** Decimal scale used by the fractional currency unit. */
    precision?: number;
    /** Exact signed decimal representation, including values beyond Number.MAX_SAFE_INTEGER. */
    exactValue?: string;
    currencyName?: string;
    fractionalUnitName?: string;
  };
}

/**
 * Currency options for parsing
 */
export interface CurrencyOptions {
  name: string;
  plural: string;
  singular?: string;
  symbol: string;
  /** Number of digits represented by the fractional currency unit. Defaults to 2. */
  precision?: number;
  numberSpecificForms?: Record<number, string>;
  fractionalUnit: {
    name: string;
    plural: string;
    singular?: string;
    symbol: string;
    numberSpecificForms?: Record<number, string>;
  };
}

/** Currency metadata accepted as an override while preserving nested partial fields. */
export type CurrencyOptionsOverride = Partial<Omit<CurrencyOptions, 'fractionalUnit'>> & {
  fractionalUnit?: Partial<CurrencyOptions['fractionalUnit']>;
};

/**
 * Converter options for parsing
 */
export type ConverterOptions = {
  // Force currency parsing mode (true), force plain number mode (false), or auto-detect (undefined)
  currency?: boolean;
  // Override currency options for parsing
  currencyOptions?: CurrencyOptionsOverride;
  /** Reject unrecognized tokens instead of silently ignoring them. Defaults to false. */
  strict?: boolean;
};

/**
 * Main options for ToNumbers constructor
 */
export type ToNumbersOptions = {
  localeCode?: string;
  converterOptions?: ConverterOptions;
};

/**
 * Constructor type helper
 */
export interface ConstructorOf<T> {
  new (...args: unknown[]): T;
}

/**
 * Number word mapping (same as to-words)
 * Supports bigint for extremely large numbers
 */
export type NumberWordMap = {
  number: number | bigint;
  value: string | [string, string];
  singularValue?: string;
  feminineValue?: string;
  masculineValue?: string;
};

/**
 * Formal/financial character config (e.g., Chinese 大写/大寫)
 */
export type FormalConfig = {
  numberWordsMapping?: NumberWordMap[];
  exactWordsMapping?: NumberWordMap[];
  ordinalWordsMapping?: NumberWordMap[];
  ordinalExactWordsMapping?: NumberWordMap[];
  currency?: CurrencyOptions;
  ignoreOneForWords?: string[];
};

/**
 * Locale configuration for parsing
 */
export interface ParserLocaleConfig {
  /**
   * Reverse lookup: word → number
   */
  wordToNumber: WordNumberMap;

  /** Exact integer lookup used when a phrase exceeds Number.MAX_SAFE_INTEGER. */
  bigintWordToNumber: Map<string, bigint>;

  /** Exact scale values corresponding to bigintWordToNumber. */
  bigintScaleWords: Set<bigint>;

  /** Exact ordinal lookup for BigInt-scale ordinals. */
  bigintOrdinalWordToNumber: Map<string, bigint>;

  /** Complete exact-cardinal phrases that are only valid as the whole input. */
  exactWordToNumber: Map<string, bigint>;

  /**
   * Scale words (hundred, thousand, million, etc.)
   */
  scaleWords: Set<number>;

  /**
   * Words that imply a coefficient of 2 when appearing alone as a scale word
   * (e.g., Italian "Milioni" = 2 million, but "Dieci Milioni" = 10 million)
   */
  impliedDualWords: Set<string>;

  /**
   * Words that represent the number 1 (used to detect postfix qualifiers like
   * Swahili "Mia Moja" = hundred one = 100, where "Moja" shouldn't add 1)
   */
  oneWords: Set<string>;

  /**
   * Whether the locale uses postfix "one" qualifiers for scale words.
   * In Swahili, "Mia Moja" (hundred one) = 100, not 101.
   * This is detected by the presence of "<scale> <one>" patterns in exactWordsMapping.
   */
  usesPostfixOne: boolean;

  /**
   * Text markers for parsing
   */
  texts: {
    and: string[];
    minus: string[];
    point: string[];
    only: string[];
  };

  /**
   * Currency recognition words
   */
  currency: {
    mainUnit: string[];
    fractionalUnit: string[];
  };

  /** Exact currency phrases whose wording already encodes the amount. */
  currencySpecificForms: Map<string, { mainAmount: number; fractionalAmount: number }>;

  /** Fractional currency scale configured by the locale. */
  currencyPrecision: number;

  /**
   * Whether matching is case-sensitive
   */
  caseSensitive: boolean;

  /**
   * Whether words are concatenated without spaces (e.g., Korean)
   */
  trim: boolean;

  /**
   * Split word used between compound numbers (e.g., "and" in some locales)
   */
  splitWord?: string;

  /**
   * Ordinal word to number mapping (e.g., "first" → 1, "second" → 2)
   */
  ordinalWordToNumber: WordNumberMap;

  /**
   * Ordinal suffix for suffix-based ordinals (e.g., "th" for "millionth")
   */
  ordinalSuffix?: string;

  /**
   * Ordinal prefix word (e.g., Chinese "第" for ordinals like "第三")
   */
  ordinalPrefix?: string;
  /**
   * Formal character word-to-number map (e.g., Chinese 大写/大寫)
   * Built from formalConfig.numberWordsMapping if present
   */
  formalWordToNumber?: WordNumberMap;

  /**
   * Fraction denominator map: decimal places → { singular, plural } word
   * Used for parsing fraction-style decimals (e.g., "Forty-Five Hundredths" → 0.45)
   */
  fractionDenominatorMap?: Map<string, { places: number; isSingular: boolean }>;

  /**
   * Whether this locale uses scale-first word ordering (e.g., ig-NG "Puku Abụọ" = 2000)
   */
  scaleFirst?: boolean;

  /**
   * Whether the locale can omit the leading zero for decimals (e.g., "Point Five")
   */
  ignoreZeroInDecimals?: boolean;

  /**
   * Slavic fraction singular rule flag
   * When true: use singular denominator when fractionalValue % 10 === 1 && fractionalValue % 100 !== 11
   */
  fractionSingularRule?: 'slavic';

  // ============ CACHED/PRECOMPUTED FIELDS FOR PERFORMANCE ============

  /**
   * Pre-sorted phrases for tokenization (sorted by word count desc, then length desc)
   * Cached to avoid re-sorting on every tokenize call
   */
  sortedPhrases: string[];

  /**
   * Pre-filtered multi-word phrases only (for slow path in tokenizer)
   * Excludes single-word entries for faster iteration
   */
  multiWordPhrases: string[];

  /**
   * Pre-computed special words for concatenated tokenization
   * Includes minus, point, and, only, currency units, and ordinal words
   */
  specialWords: string[];

  /**
   * Pre-sorted words for concatenated tokenization (sorted by length desc)
   * Combines wordToNumber keys + specialWords, sorted for longest-match
   */
  sortedConcatenatedWords: string[];

  /**
   * Set of 'and' words for O(1) lookup (instead of array.includes)
   */
  andWordsSet: Set<string>;

  /**
   * Pre-computed Set of main currency unit words for O(1) lookup
   */
  mainUnitSet: Set<string>;

  /**
   * Pre-computed Set of fractional currency unit words for O(1) lookup
   */
  fractionalUnitSet: Set<string>;

  /**
   * Pre-split multi-word main currency units (each array is the split words)
   */
  mainUnitMultiWord: string[][];

  /**
   * Pre-split multi-word fractional currency units
   */
  fractionalUnitMultiWord: string[][];

  /** Every token recognized by the locale grammar, used by optional strict parsing. */
  knownTokens: Set<string>;
}

/**
 * Plural form variants for Arabic-style languages
 */
export interface PluralFormVariants {
  dual?: string;
  paucal?: string;
  plural?: string;
}

/**
 * Original locale config from to-words (for reference/adaptation)
 */
export interface OriginalLocaleConfig {
  currency: CurrencyOptions;
  texts: {
    and: string;
    minus: string;
    only: string;
    point: string;
  };
  numberWordsMapping: NumberWordMap[];
  exactWordsMapping?: NumberWordMap[];
  ordinalWordsMapping?: NumberWordMap[];
  ordinalExactWordsMapping?: NumberWordMap[];
  ordinalSuffix?: string;
  ordinalPrefix?: string;
  ordinalGenderSuffixMapping?: {
    masculine: string;
    feminine: string;
  };
  namedLessThan1000?: boolean;
  scaleFirst?: boolean;
  splitWord?: string;
  ignoreZeroInDecimals?: boolean;
  decimalLengthWordMapping?: Record<number, string>;
  fractionDenominatorMapping?: Record<number, { singular: string; plural: string }>;
  fractionSingularRule?: 'slavic';
  ignoreOneForWords?: string[];
  pluralMark?: string;
  pluralWords?: string[];
  pluralWordsOnlyWhenTrailing?: string[];
  pluralForms?: Record<number, PluralFormVariants>;
  trim?: boolean;
  onlyInFront?: boolean;
  noSplitWordAfter?: string[];
  paucalConfig?: {
    min: number;
    max: number;
  };
  useTrailingForCurrency?: boolean;
  formalConfig?: FormalConfig;
  maximumSupportedValues?: Partial<Record<'cardinal' | 'ordinal' | 'currency', number | bigint | string>>;
}

/**
 * Locale interface for parser
 */
export interface LocaleInterface {
  config: OriginalLocaleConfig;
}

/**
 * Alias for backward compatibility with locale files
 */
export type LocaleConfig = OriginalLocaleConfig;
