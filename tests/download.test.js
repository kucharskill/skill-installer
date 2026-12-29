import { temporaryOutput } from '../src/home.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { buffer } from 'node:stream/consumers';
import { once } from 'node:events';
import yazl from 'yazl';
import * as tar from 'tar';
import ssri from 'ssri';
import { fixture } from './fixture.js';
import { withSources } from '../src/download/index.js';
import { location, gitTarget } from '../src/download/location.js';
test('GitHub folder, blob and stored entry share one address', () => {
  const source = 'https://github.com/owner/repo/tree/Dev';
  const main = 'skills/Demo/SKILL.md';
  for (const url of [
    source + '/skills/Demo',
    source.replace('/tree/', '/blob/') + '/' + main,
  ])
    assert.deepEqual(location(url), { source, main });
  assert.throws(
    () => location(source + '/skills/Demo', { main: 'SKILL.md' }),
    /conflicts/,
  );
  assert.deepEqual(location(source, { main }), { source, main });
  assert.equal(
    gitTarget(location('github:Owner/Repo', { ref: 'feature/X' }).source).ref,
    'feature/X',
  );
  assert.throws(() => location(source, { main: '../SKILL.md' }), /outside/);
});
import { add } from '../src/library.js';

const sample = '---\nname: demo\ndescription: Hello\n---\nBody\n';
test('safe updates preserve local edits and tags', (t) => {
  const { dir, root, run } = fixture(t);
  const file = join(dir, 'SKILL.md');
  writeFileSync(file, sample);
  const source = join(dir, 'original');
  mkdirSync(source);
  const original = join(source, 'SKILL.md');
  writeFileSync(original, sample);
  run('add', source, '--author', 'user', '--priority', 'high');
  assert.match(run('update'), /unchanged/);
  writeFileSync(original, sample + 'v2');
  run('update');
  const local = join(root, 'demo', 'SKILL.md');
  assert.match(readFileSync(local, 'utf8'), /skillhub-priority: high[\s\S]*v2/);
  writeFileSync(
    local,
    sample.replace(
      '---\nBody',
      'metadata:\n  skillhub-author: user\n  skillhub-source: ' +
        source +
        '\n---\nEdited',
    ),
  );
  writeFileSync(original, sample + 'v3');
  assert.throws(() => run('update'), /Local changes/);
  assert.match(readFileSync(local, 'utf8'), /Edited/);
});
test('HTTP ZIP shared across two paths, invalid paths refused', async (t) => {
  const { root, dir } = fixture(t);
  const zip = new yazl.ZipFile();
  for (const name of ['one', 'two'])
    zip.addBuffer(Buffer.from(sample), 'repo/' + name + '/SKILL.md');
  zip.end();
  const data = await buffer(zip.outputStream);
  let hits = 0;
  const server = createServer((req, res) => {
    hits++;
    res.setHeader('ETag', 'test');
    res.end(data);
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/skills.zip';
  await withSources(root, async (load) => {
    for (const name of ['one', 'two']) {
      const d = await load(url, {
        main: 'repo/' + name + '/SKILL.md',
        author: name,
      });
      assert.match(d.options.hash, /^sha256:/);
      add(root, d.path, d.options);
    }
    await assert.rejects(load(url, { path: '../escape' }), /outside/);
  });
  assert.equal(hits, 1);
  assert.deepEqual(readdirSync(join(temporaryOutput(root, true), 'work')), []);
});
test('Git import and npm/Composer registry archives without package execution', async (t) => {
  const { root, dir, run } = fixture(t);
  const repo = join(dir, 'package');
  mkdirSync(repo);
  writeFileSync(join(repo, 'SKILL.md'), sample);
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q');
  git('add', 'SKILL.md');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    'commit',
    '-qm',
    'Initial',
  );
  run('add', 'git:' + repo, '--author', 'git');
  const data = await buffer(
    tar.c({ cwd: dir, gzip: true }, ['package/SKILL.md']),
  );
  const dist = {
    tarball: 'https://example.org/demo.tgz',
    integrity: ssri.fromData(data).toString(),
    url: 'https://example.org/demo.tgz',
  };
  t.mock.method(globalThis, 'fetch', async (u) => {
    if (u.hostname === 'registry.npmjs.org')
      return Response.json({
        'dist-tags': { latest: '1.0.0' },
        versions: { '1.0.0': { dist } },
      });
    if (u.hostname === 'packagist.org')
      return Response.json({ package: { versions: { '1.0.0': { dist } } } });
    return new Response(data);
  });
  await withSources(root, async (load) => {
    for (const source of ['npm:demo', 'composer:vendor/demo']) {
      const d = await load(source, {});
      assert.equal(d.options.main, 'SKILL.md');
      assert.match(d.options.hash, /^sha(512-|256:)/);
      for (const key of ['version', 'revision', 'sha256', 'path', 'ref'])
        assert.ok(!(key in d.options));
      add(root, d.path, d.options);
    }
  });
  assert.equal(run('list').split('\n').length, 3);
});
