import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  readFileSync,
  appendFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { fixture } from './fixture.js';

test('shared hidden skill, categories, links, TOC and output protection', (t) => {
  const { dir, root, run } = fixture(t);
  run('create', 'xstate', '--visible', 'false');
  run(
    'create',
    'games',
    '--category',
    '3d,webdev',
    '--children',
    'xstate-by-local',
  );
  run('create', 'app', '--category', 'webdev', '--related', 'xstate-by-local');
  const source = join(root, 'games', 'SKILL.md');
  appendFileSync(
    source,
    '\n## Setup\n\n## Usage\n\n## Checks\n\n[example](../xstate/SKILL.md#intro "Title")\n\n`[raw](missing)`\n',
  );
  const refs = join(root, 'xstate', 'references');
  mkdirSync(refs);
  writeFileSync(join(refs, 'notes.md'), '[up](../SKILL.md)');
  const before = readFileSync(source, 'utf8');
  run('compile', '--out', 'dist', '--toc', '2');
  const out = join(dir, 'dist');
  const file = join(out, 'games-by-local', 'SKILL.md');
  const text = readFileSync(file, 'utf8');
  assert.ok(
    text.includes(
      '[example](<../_assets/xstate-by-local/index.md#intro> "Title")',
    ),
  );
  assert.ok(text.includes('`[raw](missing)`'));
  assert.equal(
    readFileSync(
      join(out, '_assets/xstate-by-local/references/notes.md'),
      'utf8',
    ),
    '[up](<../index.md>)',
  );
  assert.ok(!existsSync(join(out, 'xstate-by-local')));
  assert.ok(
    readFileSync(join(out, 'webdev-by-skillhub/SKILL.md'), 'utf8').includes(
      'app-by-local',
    ),
  );
  const row = text.match(/#related-skills>\), lines (\d+)/);
  assert.equal(text.split('\n')[Number(row[1]) - 1], '## Related skills');
  assert.match(run('compile', '--out', 'dist', '--toc', '2'), /0 changes/);
  assert.equal(readFileSync(file, 'utf8'), text);
  assert.equal(readFileSync(source, 'utf8'), before);
  appendFileSync(file, 'edited');
  assert.throws(() => run('compile', '--out', 'dist'), /edited output/);
});
