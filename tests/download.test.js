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
import { hash } from '../src/files.js';
import { add } from '../src/library.js';
import { parse } from '../src/metadata.js';

const sample = '---\nname: demo\ndescription: Hello\n---\nBody\n';
test('a shared Git revision advances only the dates of changed skill folders', (t) => {
  const { dir, root, run } = fixture(t);
  const repo = join(dir, 'shared');
  mkdirSync(repo);
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'change');
    return 'sha1:' + git('rev-parse', 'HEAD');
  };
  const names = ['alpha', 'beta'];
  for (const name of names) {
    mkdirSync(join(repo, name, 'assets'), { recursive: true });
    writeFileSync(join(repo, name, 'SKILL.md'), sample.replace('demo', name));
    writeFileSync(join(repo, name, 'assets/data.bin'), Buffer.from([0, 1]));
  }
  commit();
  for (const name of names)
    run('add', 'git:' + repo, '--main', name + '/SKILL.md', '--priority', 'high');
  const read = (name) => readFileSync(join(root, name, 'SKILL.md'), 'utf8');
  const meta = (name) => parse(read(name)).meta;
  const before = read('alpha');
  const betaDate = meta('beta')['updated-at'];
  writeFileSync(join(repo, 'beta/assets/data.bin'), Buffer.from([0, 2]));
  const revision = commit();
  const log = run('update');
  assert.match(log, /alpha unchanged/);
  assert.match(log, /beta updated/);
  assert.equal(read('alpha'), before.replace(parse(before).meta.hash, revision));
  assert.equal(meta('beta').hash, revision);
  assert.ok(meta('beta')['updated-at'] > betaDate);
  assert.equal(meta('beta').priority, 'high');
  const header = join(repo, 'alpha/SKILL.md');
  writeFileSync(header, readFileSync(header, 'utf8').replace('Hello', 'New'));
  commit();
  assert.match(run('update'), /alpha updated[\s\S]*beta unchanged/);
  assert.match(read('alpha'), /description: New/);
  assert.match(run('update'), /alpha unchanged[\s\S]*beta unchanged/);
});

test('GitHub and GitLab expand a shared partial clone by literal skill directory', async (t) => {
  const { root, dir } = fixture(t);
  const repo = join(dir, 'upstream');
  mkdirSync(repo);
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'uploadpack.allowFilter', 'true');
  for (const name of ['one [test]', 'one t', 'two']) {
    const sub = join(repo, 'skills', name);
    mkdirSync(join(sub, 'assets'), { recursive: true });
    writeFileSync(join(sub, 'SKILL.md'), sample);
    writeFileSync(join(sub, 'assets', 'data.txt'), name);
  }
  writeFileSync(join(repo, 'SKILL.md'), sample);
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-qm',
    'skills',
  );
  const hash = 'sha1:' + git('rev-parse', 'HEAD');
  const config = join(dir, 'gitconfig');
  const old = process.env.GIT_CONFIG_GLOBAL;
  t.after(() => {
    if (old === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = old;
  });
  process.env.GIT_CONFIG_GLOBAL = config;
  const hosts = ['github.com', 'gitlab.com', 'github.com.example.org'];
  for (const host of hosts)
    git(
      'config',
      '--file',
      config,
      '--add',
      'url.' + repo.replaceAll('\\', '/') + '.insteadOf',
      'https://' + host + '/test/demo.git',
    );
  for (const host of hosts) {
    const source = 'https://' + host + '/test/demo.git';
    await withSources(root, async (load) => {
      const main = 'skills/one [test]/SKILL.md';
      assert.equal((await load(source, { main, hash })).changed, false);
      const first = await load(source, { main, hash: 'old' });
      assert.equal(first.hash, hash);
      const base = join(first.path, '../..');
      const folders = () => readdirSync(join(base, 'skills')).sort();
      assert.equal(
        readFileSync(join(first.path, 'assets', 'data.txt'), 'utf8'),
        'one [test]',
      );
      if (host.endsWith('.org')) {
        assert.equal(folders().length, 3);
        return;
      }
      assert.deepEqual(folders(), ['one [test]']);
      assert.ok(!readdirSync(base).includes('SKILL.md'));
      const second = await load(source, { main: 'skills/two/SKILL.md' });
      assert.equal(second.path, join(base, 'skills', 'two'));
      assert.deepEqual(folders(), ['one [test]', 'two']);
      assert.equal((await load(source)).path, base);
      assert.equal(folders().length, 3);
    });
  }
  git('config', 'uploadpack.allowFilter', 'false');
  await withSources(root, async (load) => {
    const result = await load('github:test/demo', {
      main: 'skills/two/SKILL.md',
    });
    assert.equal(result.hash, hash);
    assert.ok(
      readFileSync(join(result.path, 'SKILL.md'), 'utf8').includes(
        'name: demo',
      ),
    );
  });
});
test('changed sources replace local edits and preserve installer tags', (t) => {
  const { dir, root, run } = fixture(t);
  const file = join(dir, 'SKILL.md');
  writeFileSync(file, sample);
  const source = join(dir, 'original');
  mkdirSync(source);
  const original = join(source, 'SKILL.md');
  writeFileSync(
    original,
    sample.replace(
      '---\nBody',
      'metadata:\n  skillhub-title: Custom\n  skillhub-revision: old\n---\nBody',
    ),
  );
  run('add', source, '--priority', 'high');
  const imported = readFileSync(join(root, 'demo', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(imported, /skillhub-title|skillhub-snapshot/);
  assert.doesNotMatch(imported, /skillhub-revision/);
  assert.match(run('update'), /unchanged/);
  writeFileSync(original, sample + 'v2');
  run('update');
  const local = join(root, 'demo', 'SKILL.md');
  assert.match(readFileSync(local, 'utf8'), /skillhub-priority: high[\s\S]*v2/);
  writeFileSync(local, readFileSync(local, 'utf8').replace('Body', 'Edited'));
  assert.match(run('update'), /unchanged/);
  assert.match(readFileSync(local, 'utf8'), /Edited/);
  writeFileSync(original, sample + 'v3');
  run('update');
  const refreshed = readFileSync(local, 'utf8');
  assert.match(refreshed, /skillhub-priority: high[\s\S]*Body\nv3/);
  assert.doesNotMatch(refreshed, /Edited|skillhub-snapshot/);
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
        name,
      });
      assert.match(d.options.hash, /^sha256:/);
      add(root, d.path, d.options);
    }
    await assert.rejects(load(url, { main: '../escape/SKILL.md' }), /outside/);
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
  run('add', 'git:' + repo);
  assert.match(run('update'), /unchanged/);
  const copy = join(dir, 'skills/demo/SKILL.md');
  const saved = readFileSync(copy, 'utf8');
  writeFileSync(copy, saved + 'Manual edit');
  assert.doesNotMatch(run('update', 'demo', '--force'), /unchanged/);
  const restored = readFileSync(copy, 'utf8');
  const timestamp = /^  skillhub-updated-at: (.+)$/m;
  assert.ok(restored.match(timestamp)[1] > saved.match(timestamp)[1]);
  assert.equal(restored.replace(timestamp, ''), saved.replace(timestamp, ''));
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    'tag',
    '-a',
    'release',
    '-m',
    'test',
  );
  await withSources(root, async (load) => {
    const d = await load('git:' + repo, {
      ref: 'release',
      hash: 'sha1:' + git('rev-parse', 'HEAD').toString().trim(),
    });
    assert.equal(d.changed, false);
  });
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
      const d = await load(source, { name: source.split(':')[0] });
      assert.equal(d.options.main, 'SKILL.md');
      assert.match(d.options.hash, /^sha(512-|256:)/);
      for (const key of ['version', 'revision', 'sha256', 'path', 'ref'])
        assert.ok(!(key in d.options));
      add(root, d.path, d.options);
    }
  });
  assert.equal(run('list').split('\n').length, 3);
});

test('provider checks skip downloads per skill and reuse the payload for changed siblings', async (t) => {
  const { root } = fixture(t);
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from(sample), 'repo/SKILL.md');
  zip.end();
  const data = await buffer(zip.outputStream);
  const digest = 'sha256:' + hash(data),
    sha = 'a'.repeat(40);
  const release = 'https://github.com/org/demo/releases/download/v1/demo.zip';
  const dist = {
    reference: sha,
    integrity: ssri.fromData(data).toString(),
    url: 'https://example.org/demo.zip',
    tarball: 'https://example.org/demo.zip',
  };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (u) => {
    if (u.hostname === 'registry.npmjs.org')
      return Response.json({
        'dist-tags': { latest: '1.0.0' },
        versions: { '1.0.0': { dist } },
      });
    if (u.hostname === 'packagist.org')
      return Response.json({ package: { versions: { '1.0.0': { dist } } } });
    if (u.pathname.includes('/commits/')) return Response.json({ sha });
    if (u.hostname === 'api.github.com')
      return Response.json({
        assets: [{ name: 'demo.zip', browser_download_url: release, digest }],
      });
    requests.push(u.href);
    return new Response(data);
  });
  for (const [source, id, main] of [
    ['npm:demo', dist.integrity],
    ['composer:vendor/demo', sha],
    ['https://github.com/org/demo/archive/refs/heads/main.zip', 'sha1:' + sha],
    [
      release.replace('/download/v1/', '/latest/download/'),
      digest,
      'repo/SKILL.md',
    ],
  ]) {
    await withSources(root, async (load) => {
      const n = requests.length;
      assert.deepEqual(await load(source, { hash: id, main }), {
        changed: false,
        hash: id,
      });
      assert.equal(requests.length, n);
      for (const old of ['old', 'older']) {
        const result = await load(source, { hash: old, main });
        assert.equal(result.hash, id);
        assert.equal(result.changed, true);
        assert.equal(
          readFileSync(join(result.path, 'SKILL.md'), 'utf8'),
          sample,
        );
      }
      assert.equal(requests.length, n + 1);
    });
  }
  assert.equal(requests.at(-1), release);
  assert.ok(requests.at(-2).endsWith('/archive/' + sha + '.zip'));
});
test('a matching HTTP hash avoids extracting or compiling even for non-archive bytes', async (t) => {
  const { root } = fixture(t);
  const data = Buffer.from('not an archive');
  t.mock.method(globalThis, 'fetch', async () => new Response(data));
  await withSources(root, async (load) =>
    assert.equal(
      (
        await load('https://example.org/release.zip', {
          hash: 'sha256:' + hash(data),
        })
      ).changed,
      false,
    ),
  );
});

test('update rebuilds once with or without upstream changes', (t) => {
  const { run, dir } = fixture(t);
  const sources = ['first', 'second'].map((name) => {
    const folder = join(dir, name);
    mkdirSync(folder);
    const file = join(folder, 'SKILL.md');
    const text = sample.replace('name: demo', 'name: ' + name);
    writeFileSync(file, text);
    run('add', folder);
    return () => writeFileSync(file, text + 'updated');
  });
  assert.match(run('update'), /0 changes/);
  for (const change of sources) change();
  const output = run('update');
  assert.equal(output.match(/Temporary output/g).length, 1);
  assert.match(output, /2 changes/);
  assert.match(run('compile'), /0 changes/);
});

test('update publishes local edits even after a source error', (t) => {
  const { run, root, dir } = fixture(t);
  run('create', 'local');
  const file = join(root, 'local', 'SKILL.md');
  const output = join(temporaryOutput(root, true), 'skills/local/SKILL.md');
  const original = readFileSync(file, 'utf8');
  writeFileSync(file, original + 'Manual edit');
  run('update', 'local');
  assert.match(readFileSync(output, 'utf8'), /Manual edit/);
  const source = join(dir, 'source');
  run('--home', source, 'create', 'imported');
  run('add', join(source, 'skills/imported'));
  run('--home', source, 'remove', 'imported');
  writeFileSync(file, original + 'Another edit');
  assert.throws(() => run('update'), /imported/);
  assert.match(readFileSync(output, 'utf8'), /Another edit/);
});

test('forced refresh keeps failed imports, restores later imports and builds standalone edits', (t) => {
  const { run, root, dir } = fixture(t);
  const source = join(dir, 'source');
  const paths = ['broken', 'valid'].map((name) => {
    const folder = join(source, name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'SKILL.md'), sample.replace('demo', name));
    run('add', folder, '--priority', 'high');
    const file = join(root, name, 'SKILL.md');
    writeFileSync(file, readFileSync(file, 'utf8') + 'Manual edit');
    return file;
  });
  const previous = readFileSync(paths[0], 'utf8');
  writeFileSync(join(source, 'broken/SKILL.md'), 'invalid');
  run('create', 'local');
  const local = join(root, 'local/SKILL.md');
  const edited = readFileSync(local, 'utf8') + 'Standalone edit';
  writeFileSync(local, edited);
  assert.throws(() => run('update', '--force'), /broken/);
  assert.equal(readFileSync(paths[0], 'utf8'), previous);
  assert.match(
    readFileSync(paths[1], 'utf8'),
    /skillhub-priority: high[\s\S]*Body\s*$/,
  );
  assert.equal(readFileSync(local, 'utf8'), edited);
  const output = join(temporaryOutput(root, true), 'skills/local/SKILL.md');
  assert.match(readFileSync(output, 'utf8'), /Standalone edit/);
  assert.match(run('compile'), /0 changes/);
});
