import { describe, expect, test } from 'vitest';
import { cloneDeep } from 'lodash';
import { ToNumbers } from '../src/ToNumbers';
import sqAl, { ToNumbers as LocaleToNumbers } from '../src/locales/sq-AL';

const localeCode = 'sq-AL';
const toNumbers = new ToNumbers({
  localeCode,
});

describe('Test Locale', () => {
  test(`Locale Class: ${localeCode}`, () => {
    expect(toNumbers.getLocaleClass()).toBe(sqAl);
  });

  test(`Per-locale ToNumbers class: ${localeCode}`, () => {
    const localeTn = new LocaleToNumbers();
    expect(localeTn.convert('0')).toBeDefined();
  });

  const wrongLocaleCode = localeCode + '-wrong';
  test(`Wrong Locale: ${wrongLocaleCode}`, () => {
    const toNumbersWrongLocale = new ToNumbers({
      localeCode: wrongLocaleCode,
    });
    expect(() => toNumbersWrongLocale.convert('One')).toThrow(/Unknown Locale/);
  });
});

// Test basic numbers from locale config (0-99, 100, 1000, etc.)
describe('Test Basic Numbers from Locale Config', () => {
  const locale = new sqAl();
  const config = locale.config;

  // Get all mappable entries from numberWordsMapping (exclude bigint values)
  // When there are duplicate words, keep the LAST occurrence (lower number)
  // because the tokenizer matches smaller numbers first when words are the same
  const wordToEntry = new Map<string, { number: number; value: string }>();
  config.numberWordsMapping
    .filter((entry) => entry && entry.value && typeof entry.number === 'number' && entry.number <= 1e15)
    .forEach((entry) => {
      if (typeof entry.number !== 'number') {
        return;
      }
      const number = entry.number;
      const values = Array.isArray(entry.value) ? entry.value : [entry.value];
      values.forEach((value) => {
        wordToEntry.set(value.toLowerCase(), { number, value });
      });
    });

  const basicTests: [string, number][] = Array.from(wordToEntry.values()).map(
    (entry) => [entry.value, entry.number] as [string, number],
  );

  test.concurrent.each(basicTests)('basic: "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

// Test data: [words, expected number]
const testIntegers: [string, number][] = [
  ['Zero', 0],
  ['Një', 1],
  ['Dy', 2],
  ['Tre', 3],
  ['Katër', 4],
  ['Pesë', 5],
  ['Gjashtë', 6],
  ['Shtatë', 7],
  ['Tetë', 8],
  ['Nëntë', 9],
  ['Dhjetë', 10],
  ['Njëmbëdhjetë', 11],
  ['Dymbëdhjetë', 12],
  ['Trembëdhjetë', 13],
  ['Katërmbëdhjetë', 14],
  ['Pesëmbëdhjetë', 15],
  ['Gjashtëmbëdhjetë', 16],
  ['Shtatëmbëdhjetë', 17],
  ['Tetëmbëdhjetë', 18],
  ['Nëntëmbëdhjetë', 19],
  ['Njëzet', 20],
  ['Njëzet Një', 21],
  ['Njëzet Dy', 22],
  ['Tridhjetë', 30],
  ['Tridhjetë Pesë', 35],
  ['Dyzet', 40],
  ['Pesëdhjetë', 50],
  ['Gjashtëdhjetë', 60],
  ['Shtatëdhjetë', 70],
  ['Tetëdhjetë', 80],
  ['Nëntëdhjetë', 90],
  ['Nëntëdhjetë Nëntë', 99],
  ['Njëqind', 100],
  ['Njëqind Tridhjetë Shtatë', 137],
  ['Dyqind', 200],
  ['Treqind', 300],
  ['Katërqind', 400],
  ['Pesëqind', 500],
  ['Gjashtëqind', 600],
  ['Shtatëqind', 700],
  ['Tetëqind', 800],
  ['Nëntëqind', 900],
  ['Një Mijë', 1000],
  ['Një Mijë Njëqind', 1100],
  ['Dy Mijë', 2000],
  ['Tre Mijë', 3000],
  ['Katër Mijë', 4000],
  ['Pesë Mijë', 5000],
  ['Katër Mijë Gjashtëqind Tetëdhjetë', 4680],
  ['Dhjetë Mijë', 10000],
  ['Gjashtëdhjetë Tre Mijë Tetëqind Nëntëdhjetë Dy', 63892],
  ['Njëqind Mijë', 100000],
  ['Një Milion', 1000000],
  ['Dy Milion', 2000000],
  ['Pesë Milion', 5000000],
  ['Dy Milion Shtatëqind Dyzet Një Mijë Tridhjetë Katër', 2741034],
  ['Një Miliard', 1000000000],
  ['Dy Miliard', 2000000000],
  ['Pesë Miliard', 5000000000],
];

describe('Test Integers with options = {}', () => {
  test.concurrent.each(testIntegers)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Case Insensitivity - Lowercase', () => {
  test.concurrent.each(testIntegers)('convert lowercase "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input.toLowerCase())).toBe(expected);
  });
});

describe('Test Case Insensitivity - Uppercase', () => {
  test.concurrent.each(testIntegers)('convert uppercase "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input.toUpperCase())).toBe(expected);
  });
});

describe('Test Negative Integers with options = {}', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;

  const testNegativeIntegers: [string, number][] = cloneDeep(testIntegers);
  testNegativeIntegers.forEach((row, i) => {
    if (i === 0 || row[1] === 0) {
      return;
    }
    row[0] = `${minusWord} ${row[0]}`;
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeIntegers.filter((_, i) => i > 0))('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Negative Integers - Lowercase', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;

  const testNegativeIntegers: [string, number][] = cloneDeep(testIntegers);
  testNegativeIntegers.forEach((row, i) => {
    if (i === 0 || row[1] === 0) {
      return;
    }
    row[0] = `${minusWord} ${row[0]}`.toLowerCase();
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeIntegers.filter((_, i) => i > 0))('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Negative Integers - Uppercase', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;

  const testNegativeIntegers: [string, number][] = cloneDeep(testIntegers);
  testNegativeIntegers.forEach((row, i) => {
    if (i === 0 || row[1] === 0) {
      return;
    }
    row[0] = `${minusWord} ${row[0]}`.toUpperCase();
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeIntegers.filter((_, i) => i > 0))('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Integers with options = { currency: true }', () => {
  const locale = new sqAl();
  const currency = locale.config.currency;
  const onlyWord = locale.config.texts.only || '';

  const testIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testIntegersWithCurrency.forEach((row) => {
    const currUnit = row[1] === 1 ? currency.singular : currency.plural;
    const suffix = onlyWord ? ` ${currUnit} ${onlyWord}` : ` ${currUnit}`;
    row[0] = `${row[0]}${suffix}`;
  });

  test.concurrent.each(testIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

describe('Test Integers with options = { currency: true, doNotAddOnly: true }', () => {
  const locale = new sqAl();
  const currency = locale.config.currency;

  const testIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testIntegersWithCurrency.forEach((row) => {
    const currUnit = row[1] === 1 ? currency.singular : currency.plural;
    row[0] = `${row[0]} ${currUnit}`;
  });

  test.concurrent.each(testIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

describe('Test Negative Integers with options = { currency: true }', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;
  const currency = locale.config.currency;
  const onlyWord = locale.config.texts.only || '';

  const testNegativeIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testNegativeIntegersWithCurrency.forEach((row, i) => {
    const currUnit = row[1] === 1 || row[1] === -1 ? currency.singular : currency.plural;
    const suffix = onlyWord ? ` ${currUnit} ${onlyWord}` : ` ${currUnit}`;
    if (i === 0 || row[1] === 0) {
      row[0] = `${row[0]}${suffix}`;
      return;
    }
    row[0] = `${minusWord} ${row[0]}${suffix}`;
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

describe('Test Negative Integers with options = { currency: true, doNotAddOnly: true }', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;
  const currency = locale.config.currency;

  const testNegativeIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testNegativeIntegersWithCurrency.forEach((row, i) => {
    const currUnit = row[1] === 1 || row[1] === -1 ? currency.singular : currency.plural;
    if (i === 0 || row[1] === 0) {
      row[0] = `${row[0]} ${currUnit}`;
      return;
    }
    row[0] = `${minusWord} ${row[0]} ${currUnit}`;
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

describe('Test Currency - Lowercase', () => {
  const locale = new sqAl();
  const currency = locale.config.currency;
  const onlyWord = locale.config.texts.only || '';

  const testIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testIntegersWithCurrency.forEach((row) => {
    const currUnit = row[1] === 1 ? currency.singular : currency.plural;
    const suffix = onlyWord ? ` ${currUnit} ${onlyWord}` : ` ${currUnit}`;
    row[0] = `${row[0]}${suffix}`.toLowerCase();
  });

  test.concurrent.each(testIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

describe('Test Currency - Uppercase', () => {
  const locale = new sqAl();
  const currency = locale.config.currency;
  const onlyWord = locale.config.texts.only || '';

  const testIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testIntegersWithCurrency.forEach((row) => {
    const currUnit = row[1] === 1 ? currency.singular : currency.plural;
    const suffix = onlyWord ? ` ${currUnit} ${onlyWord}` : ` ${currUnit}`;
    row[0] = `${row[0]}${suffix}`.toUpperCase();
  });

  test.concurrent.each(testIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

describe('Test Negative Currency - Lowercase', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;
  const currency = locale.config.currency;
  const onlyWord = locale.config.texts.only || '';

  const testNegativeIntegersWithCurrency: [string, number][] = cloneDeep(testIntegers);
  testNegativeIntegersWithCurrency.forEach((row, i) => {
    const currUnit = row[1] === 1 || row[1] === -1 ? currency.singular : currency.plural;
    const suffix = onlyWord ? ` ${currUnit} ${onlyWord}` : ` ${currUnit}`;
    if (i === 0 || row[1] === 0) {
      row[0] = `${row[0]}${suffix}`.toLowerCase();
      return;
    }
    row[0] = `${minusWord} ${row[0]}${suffix}`.toLowerCase();
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeIntegersWithCurrency)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input, { currency: true })).toBe(expected);
  });
});

const testFloats: [string, number][] = [
  ['Zero', 0],
  ['Zero Presje Zero Katër', 0.04],
  ['Zero Presje Katër', 0.4],
  ['Zero Presje Gjashtëdhjetë Tre', 0.63],
  ['Tridhjetë Shtatë Presje Zero Gjashtë', 37.06],
  ['Tridhjetë Shtatë Presje Gjashtëdhjetë Tetë', 37.68],
];

describe('Test Floats with options = {}', () => {
  test.concurrent.each(testFloats)('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Floats - Lowercase', () => {
  test.concurrent.each(testFloats)('convert lowercase "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input.toLowerCase())).toBe(expected);
  });
});

describe('Test Floats - Uppercase', () => {
  test.concurrent.each(testFloats)('convert uppercase "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input.toUpperCase())).toBe(expected);
  });
});

describe('Test Negative Floats', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;

  const testNegativeFloats: [string, number][] = cloneDeep(testFloats);
  testNegativeFloats.forEach((row, i) => {
    if (i === 0 || row[1] === 0) {
      return;
    }
    row[0] = `${minusWord} ${row[0]}`;
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeFloats.filter((_, i) => i > 0))('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Negative Floats - Lowercase', () => {
  const locale = new sqAl();
  const minusWord = locale.config.texts.minus;

  const testNegativeFloats: [string, number][] = cloneDeep(testFloats);
  testNegativeFloats.forEach((row, i) => {
    if (i === 0 || row[1] === 0) {
      return;
    }
    row[0] = `${minusWord} ${row[0]}`.toLowerCase();
    row[1] = -row[1];
  });

  test.concurrent.each(testNegativeFloats.filter((_, i) => i > 0))('convert "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

// Ordinal number tests
const testOrdinals: [string, number][] = [
  ['I Parë', 1],
  ['I Dytë', 2],
  ['I Tretë', 3],
  ['I Katërt', 4],
  ['I Pestë', 5],
  ['I Gjashtë', 6],
  ['I Shtatë', 7],
  ['I Tetë', 8],
  ['I Nëntë', 9],
  ['I Dhjetëti', 10],
];

describe('Test Ordinal Numbers', () => {
  test.concurrent.each(testOrdinals)('convert ordinal "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBe(expected);
  });
});

describe('Test Ordinal Parse Result', () => {
  test('parse returns isOrdinal true for ordinal input', () => {
    const result = toNumbers.parse('I Parë');
    expect(result.value).toBe(1);
    expect(result.isOrdinal).toBe(true);
    expect(result.isCurrency).toBe(false);
  });

  test('parse returns isOrdinal undefined for cardinal input', () => {
    const result = toNumbers.parse('Një');
    expect(result.value).toBe(1);
    expect(result.isOrdinal).toBeUndefined();
  });
});

// Fraction denominator decimal tests (Phase 3)
const testFractionDecimals: [string, number][] = [
  ['Zero Presje Një E Dhjeta', 0.1],
  ['Zero Presje Tre Të Dhjeta', 0.3],
  ['Zero Presje Një E Qindta', 0.01],
  ['Zero Presje Tre Të Qindtat', 0.03],
  ['Zero Presje Një E Mijëta', 0.001],
  ['Zero Presje Tre Të Mijëtat', 0.003],
  ['Zero Presje Një E Dhjetë Mijëta', 0.0001],
  ['Zero Presje Tre Të Dhjetë Mijëtat', 0.0003],
  ['Zero Presje Një E Njëqind Mijëta', 0.00001],
  ['Zero Presje Tre Të Njëqind Mijëtat', 0.00003],
  ['Zero Presje Një E Milionëta', 0.000001],
  ['Zero Presje Tre Të Milionëtat', 0.000003],
];

describe('Test Fraction Denominator Decimals', () => {
  test.concurrent.each(testFractionDecimals)('fraction decimal "%s" => %d', (input, expected) => {
    expect(toNumbers.convert(input)).toBeCloseTo(expected, 10);
  });
});
