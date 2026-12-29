import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join, dirname } from 'node:path';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { fixture } from './fixture.js';
import { temporaryOutput } from '../src/home.js';

test('next command cleans interrupted work but keeps live work and output', async (t) => {
  const { root, run, dir } = fixture(t);
  run('create', 'example');
  run('compile');
  const output = temporaryOutput(root, true);
  const work = join(output, 'work');
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import {startWork} from './src/work.js';
    process.send(startWork(process.argv[1],'download'));
    setInterval(()=>{},1000);
  `,
      root,
    ],
    { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
  );
  try {
    const path = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('error', reject);
      child.once('exit', () =>
        reject(Error('worker exited before creating work')),
      );
    });
    assert.equal(dirname(path), work);
    run('install', join(dir, 'target'), '--dry-run');
    assert.ok(existsSync(path));
    const stopped = once(child, 'exit');
    child.kill();
    await stopped;
    assert.ok(existsSync(path));
    mkdirSync(join(work, 'foreign'));
    run('list');
    assert.deepEqual(readdirSync(work), ['foreign']);
    assert.match(run('compile'), /0 changes/);
    assert.ok(!existsSync(join(dir, '.tmp')));
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill();
  }
});

test('failed update and install preview leave no operation folders', (t) => {
  const { root, run, dir } = fixture(t);
  const work = join(temporaryOutput(root, true), 'work');
  const source = join(dir, 'source');
  run('--home', source, 'create', 'demo');
  run('add', join(source, 'skills', 'demo'), '--author', 'example');
  run('--home', source, 'remove', 'demo');
  assert.throws(() => run('update'), /demo-by-example/);
  assert.deepEqual(readdirSync(work), []);
  assert.throws(
    () =>
      run(
        'install',
        join(dir, 'output'),
        '--agent',
        join(dir, 'missing.md'),
        '--dry-run',
      ),
    /Missing agent file/,
  );
  assert.deepEqual(readdirSync(work), []);
});
