import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fixture } from './fixture.js';

test('create, preserve upstream resources and guard references', (t) => {
  const { run, dir, root } = fixture(t);
  const source = join(dir, 'upstream');
  run('create', 'demo', '--author', 'alice', '--home', source);
  const file = join(source, 'skills', 'demo', 'SKILL.md');
  const before = readFileSync(file, 'utf8') + 'Hello\r\n';
  writeFileSync(file, before);
  writeFileSync(join(source, 'skills', 'demo', 'asset.txt'), 'ok');
  run('add', file, '--author', 'bob', '--visible', 'false');
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.ok(
    readFileSync(join(root, 'demo', 'SKILL.md'), 'utf8').endsWith('Hello\r\n'),
  );
  assert.ok(existsSync(join(root, 'demo', 'asset.txt')));
  assert.throws(() => run('add', file, '--author', 'bob'), /already/);
  run('create', 'parent', '--author', 'bob', '--children', 'demo-by-bob');
  assert.throws(() => run('create', 'parent', '--author', 'bob'), /Duplicate/);
  run('validate');
  assert.throws(() => run('remove', 'demo'), /parent-by-bob/);
  run('remove', 'parent');
  run('remove', 'demo');
  assert.equal(run('list'), '');
});

test('validate reports all invalid entries and refuses a missing library', (t) => {
  const { root, run } = fixture(t);
  assert.throws(() => run('validate'), /Missing library/);
  for (const id of ['one', 'two']) run('create', id);
  for (const id of ['one', 'two'])
    writeFileSync(join(root, id, 'SKILL.md'), 'bad');
  assert.throws(() => run('validate'), /one[\s\S]*two/);
  assert.throws(() => run('compile'), /one[\s\S]*two/);
});
