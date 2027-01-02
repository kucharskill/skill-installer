import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fixture } from './fixture.js';
import { temporaryOutput } from '../src/home.js';

function repository(dir) {
  mkdirSync(dir, { recursive: true });
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.hooksPath', '.git/hooks');
  git('config', 'commit.gpgsign', 'false');
  return git;
}

test('only the library repository archives changes, including manual edits', (t) => {
  const { dir, root, run } = fixture(t);
  const parent = repository(dir);
  run('create', 'guide');
  assert.equal(parent('ls-files'), '');
  const git = repository(root);
  const count = () => Number(git('rev-list', '--count', 'HEAD'));
  const note = join(root, 'guide/note.txt');
  writeFileSync(join(root, '.git/hooks/post-commit'), '#!/bin/sh\necho ok >> .git/ran\n', {
    mode: 0o755,
  });
  run('create', 'local');
  assert.equal(count(), 1);
  assert.equal(git('log', '-1', '--format=%s'), 'Skill Installer: update library');
  assert.equal(readFileSync(join(root, '.git/ran'), 'utf8').trim(), 'ok');
  writeFileSync(note, 'manual');
  run('compile', '--dry-run');
  run('validate');
  assert.equal(count(), 1);
  assert.equal(git('diff', '--cached', '--name-only'), '');
  run('compile');
  assert.equal(git('show', 'HEAD:guide/note.txt'), 'manual');
  writeFileSync(note, 'next');
  run('update');
  assert.equal(git('show', 'HEAD:guide/note.txt'), 'next');
  run('update');
  run('compile');
  assert.equal(count(), 3);
  const source = join(dir, 'source');
  mkdirSync(source);
  writeFileSync(join(source, 'SKILL.md'), '---\nname: demo\ndescription: Hello\n---\n');
  run('--no-publish', 'add', source);
  assert.equal(count(), 4);
  run('remove', 'demo');
  assert.equal(count(), 5);
  assert.equal(git('diff', '--name-status', 'HEAD~1', 'HEAD'), 'D\tdemo/SKILL.md');
  assert.equal(git('status', '--porcelain'), '');
});

test('Git warnings go to the log and leave update successful', (t) => {
  const { root, run } = fixture(t);
  const git = repository(root);
  run('create', 'guide');
  const head = git('rev-parse', 'HEAD');
  const logs = join(temporaryOutput(root, true), 'logs');
  const log = () => readFileSync(join(logs, readdirSync(logs).at(-1)), 'utf8');
  writeFileSync(join(root, 'guide/note.txt'), 'manual');
  writeFileSync(
    join(root, '.git/hooks/pre-commit'),
    '#!/bin/sh\necho rejected >&2\nexit 1\n',
    { mode: 0o755 },
  );
  run('update', '--log');
  assert.match(log(), /Warning: Git auto-commit failed: rejected[\s\S]*Exit code: 0/);
  assert.equal(git('rev-parse', 'HEAD'), head);
});

test('a merge in progress is never staged or committed', (t) => {
  const { root, run } = fixture(t);
  const git = repository(root);
  run('create', 'guide');
  const head = git('rev-parse', 'HEAD');
  writeFileSync(join(root, '.git/MERGE_HEAD'), head + '\n');
  writeFileSync(join(root, 'guide/note.txt'), 'manual');
  run('compile');
  assert.equal(git('diff', '--cached', '--name-only'), '');
  assert.equal(git('rev-parse', 'HEAD'), head);
});

test('unmerged files stay unresolved even without a merge marker', (t) => {
  const { root, run } = fixture(t);
  const git = repository(root);
  run('create', 'guide');
  const blob = git('rev-parse', 'HEAD:guide/SKILL.md');
  execFileSync('git', ['update-index', '--index-info'], {
    cwd: root,
    input: '100644 ' + blob + ' 2\tconflict.txt\n',
  });
  const before = git('ls-files', '-u');
  assert.match(before, /conflict\.txt/);
  run('update');
  assert.equal(git('ls-files', '-u'), before);
});
