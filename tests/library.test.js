import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { fixture } from './fixture.js';

test('create, preserve upstream resources and guard references', (t) => {
  const { run, dir, root } = fixture(t);
  const source = join(dir, 'upstream');
  run('create', 'demo', '--home', source);
  const file = join(source, 'skills', 'demo', 'SKILL.md');
  const before = readFileSync(file, 'utf8') + 'Hello\r\n';
  writeFileSync(file, before);
  writeFileSync(join(source, 'skills', 'demo', 'asset.txt'), 'ok');
  run('add', file, '--visible', 'false');
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.ok(
    readFileSync(join(root, 'demo', 'SKILL.md'), 'utf8').endsWith('Hello\r\n'),
  );
  assert.ok(existsSync(join(root, 'demo', 'asset.txt')));
  assert.throws(() => run('add', file), /already/);
  run('create', 'parent', '--children', 'demo');
  assert.throws(() => run('create', 'parent'), /Duplicate/);
  run('validate');
  assert.throws(() => run('remove', 'demo'), /parent/);
  run('remove', 'parent');
  assert.match(run('remove', 'demo'), /Removed demo/);
  assert.deepEqual(readdirSync(root), []);
  run('add', file);
  run('remove', 'demo');
  assert.deepEqual(readdirSync(root), []);
  assert.equal(readFileSync(file, 'utf8'), before);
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

test('unique library names and source entries are independent of enabled state', (t) => {
  const { dir, root, run } = fixture(t);
  const repo = join(dir, 'repo');
  for (const path of ['one', 'two']) {
    mkdirSync(join(repo, path), { recursive: true });
    writeFileSync(
      join(repo, path, 'SKILL.md'),
      '---\nname: original\ndescription: test\n---\n',
    );
  }
  const add = (part, ...args) =>
    run('--no-publish', 'add', repo, '--main', part + '/SKILL.md', ...args);
  add('one', '--enabled', 'false');
  assert.throws(
    () => add('one', '--name', 'other'),
    /already added as original/,
  );
  assert.throws(() => add('two'), /Duplicate.*--name/);
  assert.throws(() => run('create', 'original'), /Duplicate/);
  assert.throws(() => add('two', '--name', 'original'), /Duplicate.*--name/);
  add('two', '--name', 'other');
  run('validate');
  const file = join(root, 'other', 'SKILL.md');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('two/SKILL.md', 'one/SKILL.md'));
  for (const cmd of ['validate', 'compile'])
    assert.throws(() => run(cmd), /Source already added/);
  writeFileSync(
    file,
    text.replace('skillhub-name: other', 'skillhub-name: original'),
  );
  assert.throws(() => run('validate'), /Duplicate/);
});

test('remove only prompts for children, then clears both kinds of references', (t) => {
  const { root, run } = fixture(t);
  const read = (id) => readFileSync(join(root, id, 'SKILL.md'), 'utf8');
  run('create', 'shared');
  run('create', 'extra');
  run('create', 'one', '--children', 'shared,extra', '--enabled', 'false');
  run('create', 'two', '--related', 'shared,extra');
  assert.doesNotMatch(run('remove', '--help'), /confirm/);
  const before = read('two');
  assert.throws(() => run('remove', 'shared'), /one.*remove shared --confirm/);
  assert.equal(read('two'), before);
  run('remove', 'shared', '--confirm');
  assert.match(read('one'), /skillhub-children: extra/);
  assert.match(read('two'), /skillhub-related: extra/);
  assert.ok(!existsSync(join(root, 'shared')));
  run('remove', 'one');
  run('remove', 'extra');
  assert.doesNotMatch(read('two'), /skillhub-related/);
});

test('generated category conflicts are rejected before writing a skill', (t) => {
  const { root, run } = fixture(t);
  run('create', 'guide', '--category', 'web');
  assert.throws(() => run('create', 'web'), /Duplicate skill name/);
  assert.equal(existsSync(join(root, 'web')), false);
  run('create', 'web', '--type', 'category');
  run('validate');
});
