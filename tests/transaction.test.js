import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../src/installer/index.js';

test('a failed transaction restores earlier writes and preserves concurrent edits in memory', () => {
  const old = Buffer.from('original'),
    changed = Buffer.from('changed');
  const disk = new Map([['first', old]]);
  const plan = ['first', 'second', 'third'].map((path) => ({
    path,
    before: disk.get(path) ?? null,
    after: changed,
  }));
  const io = {
    readCurrent: (path) => disk.get(path) ?? null,
    write(path, value) {
      if (path === 'third') throw new Error('simulated failure');
      if (value === null) disk.delete(path);
      else disk.set(path, value);
    },
  };
  assert.throws(() => apply(plan, io), /simulated failure/);
  assert.deepEqual([...disk], [['first', old]]);
  disk.set('second', old);
  assert.throws(() => apply(plan, io), /Concurrent edit/);
  assert.deepEqual(
    [...disk],
    [
      ['first', old],
      ['second', old],
    ],
  );
});
