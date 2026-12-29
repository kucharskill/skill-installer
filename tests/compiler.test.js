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
  const { root, run } = fixture(t);
  run('create', 'xstate', '--visible', 'false');
  run('create', 'games', '--category', '3d,webdev', '--children', 'xstate');
  run('create', 'app', '--category', 'webdev', '--related', 'xstate');
  const source = join(root, 'games', 'SKILL.md');
  appendFileSync(
    source,
    'Body\n'.repeat(201) +
      '\n## Setup\n\n## Usage\n\n## Checks\n\n[example](../xstate/SKILL.md#intro "Title")\n\n`[raw](missing)`\n',
  );
  const refs = join(root, 'xstate', 'references');
  mkdirSync(refs);
  writeFileSync(join(refs, 'notes.md'), '[up](../SKILL.md)');
  const before = readFileSync(source, 'utf8');
  const out = join(run('compile').match(/Temporary output: (.+)/)[1], 'skills');
  const hidden = join(out, '_assets', 'xstate', 'index.md').replaceAll(
    '\\',
    '/',
  );
  const file = join(out, 'games', 'SKILL.md');
  const text = readFileSync(file, 'utf8');
  assert.ok(text.includes('[example](<' + hidden + '#intro> "Title")'));
  assert.ok(text.includes('`[raw](missing)`'));
  assert.equal(
    readFileSync(join(out, '_assets/xstate/references/notes.md'), 'utf8'),
    '[up](<' + hidden + '>)',
  );
  assert.ok(!existsSync(join(out, 'xstate')));
  assert.ok(readFileSync(join(out, 'webdev/SKILL.md'), 'utf8').includes('app'));
  const row = text.match(/#related-skills>\), lines (\d+)/);
  assert.equal(text.split('\n')[Number(row[1]) - 1], '## Related skills');
  assert.match(run('compile'), /0 changes/);
  assert.equal(readFileSync(file, 'utf8'), text);
  assert.equal(readFileSync(source, 'utf8'), before);
  appendFileSync(file, 'edited');
  run('compile');
  assert.equal(readFileSync(file, 'utf8'), text);
});
