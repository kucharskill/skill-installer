import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { temporaryOutput } from '../src/home.js';
import { logStatus } from '../src/update-log.js';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from './fixture.js';
import { lock, homeId } from '../src/lock.js';
import { autoUpdate, signal } from '../src/auto-update.js';

test('one library operation per home, with help, version and status available', async (t) => {
  const { root, dir, run } = fixture(t);
  run('create', 'guide');
  const release = await lock(root);
  try {
    for (const args of [
      ['update'],
      ['create', 'other'],
      ['compile'],
      ['install', join(dir, 'target')],
      ['remove', 'guide'],
      ['add', 'missing'],
      ['list'],
      ['validate'],
      ['--installed-skills'],
      ['--installed-skills', '--verbose'],
    ])
      assert.throws(() => run(...args), /currently busy/);
    if (process.platform === 'win32') {
      assert.throws(
        () => run('--auto-update-skills', 'true'),
        /currently busy/,
      );
      assert.match(run('--auto-update-skills'), /Autostart:/);
    }
    assert.match(run('--help'), /Usage: skill-installer/);
    assert.match(run('--version'), /^\d+\.\d+\.\d+/);
    run('--home', join(dir, 'other home'), 'create', 'other');
  } finally {
    release();
  }
  assert.match(run('list'), /guide/);
  assert.match(run('validate'), /1 skills validated/);
  assert.match(run('--installed-skills'), /guide/);
  run('compile');
});

test('updater option is Windows only and cannot accompany a command', (t) => {
  const { run } = fixture(t);
  const win = process.platform === 'win32';
  assert.equal(run('--help').includes('--auto-update-skills'), win);
  assert.throws(
    () => run('--auto-update-skills', 'maybe'),
    /auto-update-skills/,
  );
  assert.throws(
    () => run('--auto-update-skills', 'true', 'create', 'test'),
    /auto-update-skills/,
  );
});

test('update --log keeps separate local TEMP logs for success and errors', (t) => {
  const { root, run } = fixture(t);
  const dir = join(temporaryOutput(root, true), 'logs');
  run('create', 'demo');
  run('update');
  assert.equal(existsSync(dir), false);
  const output = run('update', '--log');
  const [first] = readdirSync(dir);
  assert.match(first, /^update-\d{8}-\d{6}\.log$/);
  const text = readFileSync(join(dir, first), 'utf8');
  assert.ok(text.includes(output));
  assert.match(text, /0 changes[\s\S]*Exit code: 0/);
  assert.throws(() => run('update', 'missing', '--log'), /missing/);
  const files = readdirSync(dir);
  assert.equal(files.length, 2);
  const second = join(
    dir,
    files.find((f) => f !== first),
  );
  assert.ok(logStatus(root).endsWith(second));
  assert.match(readFileSync(second, 'utf8'), /missing[\s\S]*Exit code: 1/);
  assert.equal(readFileSync(join(dir, first), 'utf8'), text);
});

test(
  'Windows helper runs one fallback update and stops without changing real startup settings',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { root, dir } = fixture(t);
    const exe = join(dir, 'skill-installer-updater.exe');
    const log = join(
      dir,
      'Temp',
      'skill-installer',
      homeId(root),
      'auto-update.log',
    );
    const path = process.env.PATH,
      local = process.env.LOCALAPPDATA;
    writeFileSync(
      join(dir, 'npx.cmd'),
      '@echo off\r\necho %* >> calls.txt\r\necho simulated failure 1>&2\r\nexit /b 7\r\n',
    );
    let value;
    const registry = (name, cmd, action) => {
      assert.ok(cmd.startsWith('"' + exe + '" '));
      if (action === 'add') value = cmd;
      if (action === 'remove') value = undefined;
      return value === cmd;
    };
    try {
      process.env.PATH = dir;
      process.env.LOCALAPPDATA = dir;
      await autoUpdate(root, 'true', registry);
      await autoUpdate(root, 'true', registry);
      assert.equal(await signal(homeId(root)), true);
      for (let i = 0; i < 80; i++) {
        if (
          existsSync(join(dir, 'calls.txt')) &&
          readFileSync(join(dir, 'calls.txt'), 'utf8').trim()
        )
          break;
        await delay(50);
      }
      assert.equal(existsSync(log), false);
      assert.equal(
        readFileSync(join(dir, 'calls.txt'), 'utf8').trim(),
        '-y --prefer-online @lkucharski/skill-installer@latest --home . update --log',
      );
    } finally {
      process.env.PATH = path;
      process.env.LOCALAPPDATA = local;
      await autoUpdate(root, 'false', registry);
    }
    assert.equal(value, undefined);
    assert.equal(existsSync(exe), false);
  },
);
