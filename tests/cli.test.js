import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fixture } from './fixture.js';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };

const root = fileURLToPath(new URL('../', import.meta.url));
const bin = join(root, pkg.bin['skill-installer']);

test('only unsynced writes end with a compile hint', (t) => {
  const { dir, run } = fixture(t);
  const home = join(dir, 'source home');
  const hint = 'To sync your changes, run: skill-installer compile';
  const source = join(home, 'skills', 'guide');
  assert.ok(
    run('--home', home, 'create', 'guide').endsWith(
      'skill-installer --home "' + home + '" compile',
    ),
  );
  assert.ok(run('create', 'local').endsWith(hint));
  assert.ok(run('--no-publish', 'add', source).endsWith(hint));
  assert.doesNotMatch(run('--no-publish', 'update'), /To sync/);
  appendFileSync(join(source, 'SKILL.md'), 'Updated');
  assert.ok(run('--no-publish', 'update').endsWith(hint));
  assert.doesNotMatch(run('update'), /To sync/);
  assert.doesNotMatch(run('compile', '--dry-run'), /To sync/);
  assert.ok(run('--no-publish', 'remove', 'guide').endsWith(hint));
  assert.doesNotMatch(run('remove', 'local'), /To sync/);
});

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

test('library precedence and user defaults are independent of the working directory', (t) => {
  const { dir } = fixture(t);
  const profile = join(dir, 'test profile'),
    other = join(dir, 'other'),
    home = join(dir, 'data');
  mkdirSync(profile);
  mkdirSync(other);
  const env = {
    ...process.env,
    TMP: dir,
    TEMP: dir,
    TMPDIR: dir,
    HOME: profile,
    USERPROFILE: profile,
  };
  for (const k of Object.keys(env))
    if (k.toUpperCase() === 'SKILL_INSTALLER_HOME') delete env[k];
  function invoke(cwd, ...args) {
    const r = spawnSync(process.execPath, [bin, ...args], {
      cwd,
      env,
      encoding: 'utf8',
    });
    if (r.status !== 0) throw Error(r.stderr);
    return r.stdout;
  }
  invoke(dir, 'create', 'default-skill');
  assert.ok(
    existsSync(
      join(profile, '.skill-installer', 'skills', 'default-skill', 'SKILL.md'),
    ),
  );
  env.SKILL_INSTALLER_HOME = '';
  assert.match(invoke(other, 'list'), /default-skill/);
  env.SKILL_INSTALLER_HOME = home;
  invoke(other, 'create', 'custom');
  assert.ok(existsSync(join(home, 'skills', 'custom', 'SKILL.md')));
  assert.match(invoke(dir, 'list'), /custom/);
  env.SKILL_INSTALLER_HOME = 'relative';
  assert.throws(() => invoke(dir, 'list'), /absolute directory/);
  assert.throws(() => invoke(dir, '--home', '', 'list'), /non-empty/);
  assert.throws(
    () => invoke(dir, '--library', 'standalone', 'list'),
    /unknown option/,
  );
  invoke(dir, '--home', 'standalone', 'create', 'direct');
  assert.ok(
    existsSync(join(dir, 'standalone', 'skills', 'direct', 'SKILL.md')),
  );
  assert.ok(!existsSync(join(other, 'skills')));
});

test('retired path option is rejected', (t) => {
  const { run } = fixture(t);
  assert.throws(() => run('add', 'unused', '--path', 'demo'), /unknown option/);
});

test('author is no longer an installer option', (t) => {
  const { run } = fixture(t);
  assert.throws(
    () => run('add', 'unused', '--author', 'example'),
    /unknown option/,
  );
});
