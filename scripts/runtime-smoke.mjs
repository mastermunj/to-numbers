/** Runtime smoke test for compiled ESM, CommonJS, locale, manifest, CLI, and UMD entry points. */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as vm from 'node:vm';

function assertEqual(label, actual, expected) {
  if (actual !== expected) {
    throw new Error(`FAIL [${label}]: expected ${String(expected)}, got ${String(actual)}`);
  }
}

const esm = await import('../dist/esm/ToNumbers.js');
const cjs = await import('../dist/cjs/ToNumbers.js');
const esmLocale = await import('../dist/esm/locales/en-US.js');
const require = createRequire(import.meta.url);
const cjsLocale = require('../dist/cjs/locales/en-US.js');
const esmManifest = await import('to-numbers/manifest');
const cjsContract = require('to-numbers/locale-contract');

assertEqual('ESM root', esm.toNumbers('Forty Two', { localeCode: 'en-US' }), 42);
assertEqual('CommonJS root', cjs.toNumbers('Twenty First', { localeCode: 'en-US' }), 21);
assertEqual('ESM locale', esmLocale.toNumbers('One Hundred'), 100);
assertEqual('CommonJS locale', cjsLocale.toNumbers('One Dollar And One Cent Only', { currency: true }), 1.01);
assertEqual('locale resolver', esm.resolveLocale('EN_us'), 'en-US');
assertEqual('manifest', esmManifest.SUPPORTED_LOCALES.length, 136);
assertEqual(
  'contract',
  cjsContract.deriveLocaleMetadata(new esmLocale.default().config).numbering.system,
  'base-thousand',
);

const cliPath = fileURLToPath(new URL('../dist/cjs/cli.js', import.meta.url));
assertEqual(
  'CLI',
  execFileSync(process.execPath, [cliPath, '--locale', 'en-US', '--words', 'Forty Two'], { encoding: 'utf8' }).trim(),
  '42',
);

for (const { label, fileName, options } of [
  { label: 'full UMD', fileName: 'to-numbers.min.js', options: { localeCode: 'en-US' } },
  { label: 'locale UMD', fileName: 'en-US.min.js', options: {} },
]) {
  const context = {};
  const bundlePath = fileURLToPath(new URL(`../dist/umd/${fileName}`, import.meta.url));
  vm.runInNewContext(fs.readFileSync(bundlePath, 'utf8'), context, { filename: bundlePath });
  assertEqual(label, new context.ToNumbers(options).convert('Forty Two'), 42);
}

console.log('✅ Runtime entry-point smoke checks passed');
