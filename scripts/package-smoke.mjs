/** Smoke-test the exact tarball that npm users receive. */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'to-numbers-package-smoke-'));
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const tscCommand = path.join(repositoryRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
const run = (command, args, cwd = temporaryRoot) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, npm_config_cache: path.join(temporaryRoot, '.npm-cache') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });

try {
  const packed = JSON.parse(
    run(npmCommand, ['pack', '--ignore-scripts', '--json', '--pack-destination', temporaryRoot], repositoryRoot),
  );
  const tarball = path.join(temporaryRoot, packed[0].filename);
  fs.writeFileSync(path.join(temporaryRoot, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run(npmCommand, ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', tarball]);

  fs.writeFileSync(
    path.join(temporaryRoot, 'consumer.mjs'),
    `
import assert from 'node:assert/strict';
import { resolveLocale, toNumbers } from 'to-numbers';
import { toNumbers as enUs } from 'to-numbers/en-US';
import { LOCALE_MANIFEST } from 'to-numbers/manifest';
assert.equal(toNumbers('Forty Two', { localeCode: 'en-US' }), 42);
assert.equal(enUs('One Hundred'), 100);
assert.equal(resolveLocale('EN_us'), 'en-US');
assert.equal(LOCALE_MANIFEST['en-US'].capabilities.ordinal, true);
`,
  );
  run(process.execPath, ['consumer.mjs']);

  fs.writeFileSync(
    path.join(temporaryRoot, 'consumer.cjs'),
    `
const assert = require('node:assert/strict');
const { toNumbers } = require('to-numbers');
const { getLocaleMetadata } = require('to-numbers/manifest');
assert.equal(toNumbers('Forty Two', { localeCode: 'en-US' }), 42);
assert.equal(getLocaleMetadata('hi-IN').numbering.system, 'indian');
`,
  );
  run(process.execPath, ['consumer.cjs']);

  fs.writeFileSync(
    path.join(temporaryRoot, 'consumer.ts'),
    `
import { ToNumbers, type LocaleCode } from 'to-numbers';
import { LOCALE_MANIFEST } from 'to-numbers/manifest';
import { deriveLocaleCapabilities } from 'to-numbers/locale-contract';
const localeCode: LocaleCode = 'en-US';
const parser = new ToNumbers({ localeCode });
deriveLocaleCapabilities(parser.getLocale().config);
LOCALE_MANIFEST[localeCode].metadata.range.maximumSupported.currency;
`,
  );
  run(tscCommand, [
    '--strict',
    '--noEmit',
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    'consumer.ts',
  ]);
  console.log('✅ Packed artifact passed ESM, CommonJS, TypeScript, and subpath smoke checks');
} finally {
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
