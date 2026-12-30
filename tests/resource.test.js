import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolveResource } from '../src/download/resource.js';
import { rewrite } from '../src/compiler/markdown.js';
import { fixture } from './fixture.js';

test('derive resource addresses without checking remote files', () => {
  const sha = 'a'.repeat(40);
  const link = (source, path = '../../../src/a b.ts') =>
    resolveResource(
      { source, main: 'skills/a/SKILL.md', hash: 'sha1:' + sha },
      'references/test.md',
      path,
      '#L3',
    );
  for (const source of [
    'https://github.com/org/repo/tree/dev',
    'https://github.com/org/repo/archive/main.zip',
  ])
    assert.equal(
      link(source),
      '<https://github.com/org/repo/blob/' + sha + '/src/a%20b.ts#L3>',
    );
  for (const source of [
    'https://example.org/a.zip',
    'https://git.example.org/a.git',
    'npm:@org/tool',
    'composer:org/tool',
    'https://github.com/org/repo/releases/download/v1/assets.zip',
  ])
    assert.deepEqual(link(source), { location: source + ' → src/a b.ts#L3' });
  assert.deepEqual(link(resolve('local')), {
    location: resolve('local', 'src/a b.ts').replaceAll('\\', '/') + '#L3',
  });
  assert.equal(link('https://example.org/a.zip', '../../../../b'), null);
  assert.equal(link(undefined), null);
  assert.equal(
    resolveResource(
      { source: 'https://example.org/a/SKILL.md' },
      'SKILL.md',
      'guide.md',
    ),
    '<https://example.org/a/guide.md>',
  );
});
test('noninteractive source hints preserve code labels and reference text', () => {
  const lookup = () => ({ location: 'https://example.org/a.zip → dir/a.md' });
  const hint = ' (source `https://example.org/a.zip → dir/a.md`)';
  assert.equal(rewrite('[`guide`](dir/a.md)', lookup), '`guide`' + hint);
  assert.equal(
    rewrite('[guide][a]\n\n[a]: dir/a.md', lookup),
    'guide' + hint + '\n\n',
  );
  assert.equal(
    rewrite('[guide](dir/a.md)', () => null),
    'guide',
  );
});
test('resolve repository paths and leave legacy labels without links', (t) => {
  const { dir, run } = fixture(t);
  const repo = resolve(dir, 'guides');
  for (const [name, body] of [
    [
      'one',
      '[source](.github/two/SKILL.md) [helper](skill://skillhub/helper/SKILL.md#toc) [web](https://intranet/a.md)',
    ],
    ['two', 'hello'],
    ['helper', 'other skill'],
  ]) {
    const folder = resolve(repo, '.github', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      resolve(folder, 'SKILL.md'),
      '---\nname: ' + name + '\ndescription: test\n---\n' + body,
    );
    run(
      '--no-publish',
      'add',
      repo,
      '--main',
      '.github/' + name + '/SKILL.md',
      '--name',
      name === 'two' ? 'helper' : name === 'helper' ? 'renamed' : name,
    );
  }
  const base = run('compile').match(/Temporary output: (.+)/)[1];
  const text = readFileSync(resolve(base, 'skills/one/SKILL.md'), 'utf8');
  assert.equal(text.match(/helper\/SKILL.md/g).length, 1);
  assert.ok(text.includes('[web](https://intranet/a.md)'));
  assert.doesNotMatch(text, /skill:\/\/|#toc/);
});
