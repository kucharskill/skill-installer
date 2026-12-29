import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { fixture } from './fixture.js';
import { install } from '../src/installer/index.js';

test('simulate target writes, repeated sync and rollback entirely in memory', (t) => {
  const { root, dir, run } = fixture(t);
  run('create', 'demo', '--category', 'tools');
  const agent = join(dir, 'AGENTS.md'),
    target = join(dir, 'virtual');
  const disk = new Map([[agent, Buffer.from('Original\r\n')]]);
  const io = {
    readCurrent: (p) => disk.get(p) ?? null,
    write(p, v) {
      if (v === null) disk.delete(p);
      else disk.set(p, v);
    },
  };
  const simulate = () => install(root, target, { agent, register: true }, io);
  simulate();
  assert.deepEqual(JSON.parse(disk.get(join(dir, 'config.json'))), {
    targets: [{ target, agent }],
  });
  assert.match(simulate().id, /0 changes/);
  assert.equal(existsSync(target), false);
  assert.equal(existsSync(agent), false);
  const before = new Map(disk);
  run('create', 'extra');
  const save = io.write;
  io.write = (p, v) => {
    if (p === agent) throw new Error('locked');
    save(p, v);
  };
  assert.throws(simulate, /locked/);
  assert.deepEqual(disk, before);
});

test('interrupted write resumes only with known contents', (t) => {
  const { root, dir, run } = fixture(t);
  run('create', 'demo');
  const target = join(dir, 'virtual');
  let disk = new Map(),
    interrupted;
  const io = {
    readCurrent: (p) => disk.get(p) ?? null,
    write(p, v) {
      disk.set(p, v);
      if (p.endsWith('SKILL.md')) interrupted = new Map(disk);
    },
  };
  const sync = () => install(root, target, {}, io);
  sync();
  disk = interrupted;
  assert.match(sync().id, /1 changes/);
  assert.match(sync().id, /0 changes/);
  disk.set(
    join(target, 'demo-by-local', 'SKILL.md'),
    Buffer.from('local edits'),
  );
  assert.throws(sync, /edited/);
});
