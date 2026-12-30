import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from './fixture.js';
import { lock, homeId } from '../src/lock.js';
import { autoUpdate, signal } from '../src/auto-update.js';

test('one writer per home, including auto-update, with independent readers', async (t) => {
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
    ])
      assert.throws(() => run(...args), /currently busy/);
    if (process.platform === 'win32')
      assert.throws(
        () => run('--auto-update-skills', 'true'),
        /currently busy/,
      );
    assert.match(run('validate'), /1 skills validated/);
    assert.match(run('--installed-skills'), /guide/);
    run('--home', join(dir, 'other home'), 'create', 'other');
  } finally {
    release();
  }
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
        if (existsSync(log) && readFileSync(log, 'utf8').includes('Exit code:'))
          break;
        await delay(50);
      }
      assert.match(
        readFileSync(log, 'utf8'),
        /simulated failure[\s\S]*Exit code: .*7/,
      );
      assert.equal(
        readFileSync(join(dir, 'calls.txt'), 'utf8').trim(),
        '-y --prefer-online @lkucharski/skill-installer@latest --home . update',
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
