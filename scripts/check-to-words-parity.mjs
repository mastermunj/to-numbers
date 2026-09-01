/** Cross-package round-trip matrix. Requires a built to-words checkout next to this repository. */
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LOCALES as NUMBER_LOCALES, ToNumbers } from '../dist/esm/ToNumbers.js';

const toWordsRoot = path.resolve(process.env.TO_WORDS_ROOT ?? '../to-words');
const { LOCALES: WORD_LOCALES, ToWords } = await import(
  pathToFileURL(path.join(toWordsRoot, 'dist/esm/ToWords.js')).href
);
const failures = [];
let checks = 0;
const equal = (expected, actual) =>
  typeof actual === 'bigint' ? BigInt(expected) === actual : Math.abs(Number(expected) - Number(actual)) < 1e-10;

for (const localeCode of Object.keys(WORD_LOCALES).filter((code) => code in NUMBER_LOCALES)) {
  const writer = new ToWords({ localeCode });
  const parser = new ToNumbers({ localeCode });
  const config = writer.getLocale().config;
  const cases = [];
  for (const value of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 21, 101]) {
    cases.push(['cardinal', value, {}, {}]);
  }
  for (const value of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 21, 101, 0.04, 0.4, 37.68]) {
    cases.push(['currency', value, { currency: true }, { currency: true }]);
  }
  if (config.numberWordsMapping.some((entry) => entry.feminineValue)) {
    for (const value of [1, 2, 11, 21, 101]) {
      cases.push(['feminine-cardinal', value, { gender: 'feminine' }, {}]);
    }
  }
  if (
    config.ordinalWordsMapping?.length ||
    config.ordinalExactWordsMapping?.length ||
    config.ordinalSuffix ||
    config.ordinalPrefix
  ) {
    for (const value of [0, 1, 2, 3, 10, 21, 100, 101]) {
      cases.push(['ordinal', value, { ordinal: true }, {}]);
    }
  }
  if (config.ordinalGenderSuffixMapping || config.ordinalWordsMapping?.some((entry) => entry.feminineValue)) {
    for (const value of [1, 2, 3, 10, 21, 100]) {
      cases.push(['feminine-ordinal', value, { ordinal: true, gender: 'feminine' }, {}]);
    }
  }
  if (config.formalConfig) {
    for (const value of [1, 21, 101]) {
      cases.push(['formal', value, { formal: true }, {}]);
    }
  }
  if (config.fractionDenominatorMapping) {
    for (const value of [0.1, 0.03, 1.1, 123.45]) {
      cases.push(['fraction-decimal', value, { decimalStyle: 'fraction' }, {}]);
    }
  }

  for (const [kind, value, writerOptions, parserOptions] of cases) {
    checks += 1;
    try {
      const words = writerOptions.ordinal
        ? writer.toOrdinal(value, writerOptions)
        : writer.convert(value, writerOptions);
      const parsed = parser.convert(words, parserOptions);
      if (!equal(value, parsed)) {
        failures.push({ localeCode, kind, value, words, parsed });
      }
    } catch (error) {
      failures.push({ localeCode, kind, value, error: String(error) });
    }
  }
}

if (failures.length) {
  console.error(JSON.stringify({ checks, failures: failures.length, samples: failures.slice(0, 50) }, null, 2));
  process.exitCode = 1;
} else {
  console.log(`✅ ${checks.toLocaleString()} to-words round trips passed`);
}
