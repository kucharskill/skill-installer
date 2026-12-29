import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };

const root = fileURLToPath(new URL('../', import.meta.url));
const bin = join(root, pkg.bin[pkg.name]);

function run(t, ...args) {
  const tmp = join(root, '.tmp');
  mkdirSync(tmp, { recursive: true });
  const cwd = mkdtempSync(join(tmp, 'cli próba '));
  t.after(() => rmdirSync(cwd));
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return result;
}

test('help works outside the repository working directory', (t) => {
  for (const args of [[], ['--help']]) {
    const { status, stdout, stderr } = run(t, ...args);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /Usage: skill-installer/);
    assert.equal(stderr, '');
  }
});

test('version matches package metadata', (t) => {
  const { status, stdout, stderr } = run(t, '--version');
  assert.equal(status, 0, stderr);
  assert.equal(stdout.trim(), pkg.version);
});

test('usage errors go to stderr with exit code 2', (t) => {
  for (const arg of ['unknown-command', '--unknown-option']) {
    const { status, stdout, stderr } = run(t, arg);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, '');
    assert.ok(stderr.includes(arg) || stderr.includes('too many arguments'));
  }
});
