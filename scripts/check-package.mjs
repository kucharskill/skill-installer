import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkArchive } from './package-files.mjs';
import pkg from '../package.json' with { type: 'json' };

const temp = resolve('.tmp');
mkdirSync(temp, { recursive: true });
const npm = (cwd, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd,
    encoding: 'utf8',
  });
const [pack] = JSON.parse(
  npm(
    process.cwd(),
    'pack',
    '--json',
    '--ignore-scripts',
    '--pack-destination',
    temp,
  ),
);
const file = join(temp, pack.filename);
assert.equal(checkArchive(process.cwd(), file), pack.integrity);
console.log(pack.filename, pack.files.length, pack.integrity);
const cwd = mkdtempSync(join(temp, 'package-'));
try {
  writeFileSync(join(cwd, 'package.json'), '{"private":true}');
  npm(cwd, 'install', '--no-audit', '--no-fund', '--ignore-scripts', file);
  const cli = join(cwd, 'node_modules', pkg.name, pkg.bin['skill-installer']);
  const run = (...args) =>
    execFileSync(process.execPath, [cli, '--home', '.tmp/demo', ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, TMP: cwd, TEMP: cwd, TMPDIR: cwd },
    });
  assert.equal(run('--version').trim(), pkg.version);
  run('create', 'guide', '--description', 'Review a web application.');
  assert.match(run('validate'), /1 skills? validated/);
  run('compile');
  assert.match(run('compile'), /0 changes/);
  assert.match(run('--installed-skills'), /guide \(native/);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
