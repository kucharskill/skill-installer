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
import { frontmatter } from '../src/metadata.js';
import { nativeDescription } from '../src/compiler/catalog.js';

test('a categorized parent appends whole child names up to 1024 characters', () => {
  const suffix = ' (+ first and 1 more)';
  const description = 'A'.repeat(1024 - suffix.length);
  const parent = {
    dir: 'parent',
    categories: ['web'],
    children: ['first', 'second-long-name'],
    description: description + '.',
  };
  const all = new Map(parent.children.map((id) => [id, {}]));
  const shown = [];
  assert.equal(
    nativeDescription(parent, all, (id) => shown.push(id)),
    description + suffix,
  );
  assert.deepEqual(shown, ['first']);
  parent.description = description + 'A';
  assert.equal(
    nativeDescription(parent, all),
    parent.description + ' (+ 2 more)',
  );
  parent.description = 'Word '.repeat(204) + 'end.';
  const short = nativeDescription(parent, all);
  assert.ok(short.length <= 1024);
  assert.match(short, /Word\.\.\. \(\+ 2 more\)$/);
  assert.equal(nativeDescription(parent, new Map()), parent.description);
});

test('local instructions survive upstream updates and count toward TOC lines', (t) => {
  const { root, dir, run } = fixture(t);
  const src = join(dir, 'upstream');
  mkdirSync(src);
  const file = join(src, 'SKILL.md');
  writeFileSync(
    file,
    '---\nname: demo\ndescription: Demo\nmetadata:\n  skillhub-instructions: Remote\n---\nOriginal\n',
  );
  run('add', src);
  const local = join(root, 'demo', 'SKILL.md');
  const text = readFileSync(local, 'utf8');
  assert.doesNotMatch(text, /skillhub-instructions/);
  writeFileSync(
    local,
    text.replace(
      'metadata:',
      'metadata:\n  skillhub-instructions: |\n    - First\n    - Second',
    ),
  );
  const out = join(
    run('compile').match(/Temporary output: (.+)/)[1],
    'skills',
    'demo',
    'SKILL.md',
  );
  const intro = '## Local instructions\n\n- First\n- Second\n\n';
  assert.ok(readFileSync(out, 'utf8').includes(intro + '---\n\nOriginal'));
  appendFileSync(
    file,
    'Body\n'.repeat(210) + '\n## Setup\n\n## Usage\n\n## Checks\n',
  );
  run('update', 'demo');
  const result = readFileSync(out, 'utf8');
  assert.ok(result.includes(intro + '## Generated table of contents'));
  assert.doesNotMatch(result, /skillhub-instructions|Remote/);
  const line = Number(result.match(/\[Setup\].*lines (\d+)/)[1]);
  assert.equal(result.split('\n')[line - 1], '## Setup');
  assert.match(run('compile'), /0 changes/);
});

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
  const web = readFileSync(join(out, 'webdev/SKILL.md'), 'utf8');
  assert.match(
    web,
    /# webdev\n\nThis main skill consists of the following skills\.\n\n- \[app\]/,
  );
  assert.doesNotMatch(web, /## Included skills/);
  assert.match(text, /\[3d\]\(<[^\n]+>\) \(\+ xstate\)\n- \[webdev\]/);
  assert.doesNotMatch(text, /This main skill consists/);
  const row = text.match(/#setup>\), lines (\d+)/);
  assert.equal(text.split('\n')[Number(row[1]) - 1], '## Setup');
  assert.match(
    text,
    /Generated table of contents[\s\S]+## Included skills[\s\S]+## Categories[\s\S]+# games/,
  );
  assert.match(text, /^description: .*\(\+ xstate\)/m);
  assert.match(web, /^description: .*\bxstate\b/m);
  assert.match(
    readFileSync(hidden, 'utf8'),
    /## Parent skills[\s\S]+\[games\]/,
  );
  assert.match(run('compile'), /0 changes/);
  assert.equal(readFileSync(file, 'utf8'), text);
  assert.equal(readFileSync(source, 'utf8'), before);
  appendFileSync(file, 'edited');
  run('compile');
  assert.equal(readFileSync(file, 'utf8'), text);
});

test('category presentation, deduplication and fallback when empty', (t) => {
  const { root, run } = fixture(t);
  run('create', 'web', '--type', 'category', '--priority', 'mandatory');
  run(
    'create',
    'guide',
    '--category',
    'web',
    '--children',
    'extra',
    '--related',
    'extra,other',
  );
  run('create', 'extra', '--visible', 'false');
  run('create', 'other');
  const dest = run('compile').match(/Temporary output: (.+)/)[1];
  const agent = () => readFileSync(join(dest, 'AGENTS.md'), 'utf8');
  const file = (id) =>
    readFileSync(join(dest, 'skills', id, 'SKILL.md'), 'utf8');
  assert.match(
    agent(),
    /Mandatory skills[\s\S]+web \(file: [^\n]*\(\+ guide \[extra\]\)/,
  );
  assert.doesNotMatch(agent(), /- (guide|extra) \(file:|exactly/);
  assert.equal(file('guide').split('[extra]').length, 2);
  assert.match(
    file('guide'),
    /## Included skills[\s\S]+\[extra\][\s\S]+## Other related skills[\s\S]+\[other\]/,
  );
  run('remove', 'guide');
  assert.doesNotMatch(file('web'), /Included skills/);
  assert.match(agent(), /- web \(file:/);
  assert.doesNotMatch(agent(), /\(\+ /);
});

test('separate author descriptions and deduplicate reverse links', (t) => {
  const { root, run } = fixture(t);
  run('create', 'web', '--type', 'category', '--children', 'item');
  run('create', 'item', '--category', 'web,solo', '--description', 'Original.');
  const file = join(root, 'item', 'SKILL.md');
  const source = readFileSync(file, 'utf8');
  const out = run('compile').match(/Temporary output: (.+)/)[1];
  const read = () => readFileSync(join(out, 'skills/item/SKILL.md'), 'utf8');
  assert.equal(read().split('[web]').length, 2);
  assert.match(read(), /Describe when to use web\./);
  assert.doesNotMatch(read(), /\(\+ |This main skill consists/);
  assert.doesNotMatch(read(), /Author description|Skill folder:/);
  writeFileSync(
    file,
    source.replace(
      'skillhub-description: Original.',
      'skillhub-description: Extra.',
    ),
  );
  run('compile');
  assert.match(read(), /description: Extra\.\n/);
  assert.match(
    read(),
    /---\n\n\*\*Author description\*\*\n\nOriginal\.\n\n## Categories/,
  );
  const parent = readFileSync(join(out, 'skills/web/SKILL.md'), 'utf8');
  assert.match(parent, /Extra\./);
  assert.doesNotMatch(parent, /Original\./);
  run('remove', 'web');
  assert.match(readFileSync(file, 'utf8'), /skillhub-category: web,solo/);
  const generated = readFileSync(join(out, 'skills/web/SKILL.md'), 'utf8');
  assert.match(generated, /# web\n\nThis main skill/);
  assert.doesNotMatch(generated, /Describe when to use web/);
});

test('included and related entries use the target YAML description with children', (t) => {
  const { run } = fixture(t);
  run('create', 'hidden', '--visible', 'false');
  run(
    'create',
    'guide',
    '--category',
    'web',
    '--children',
    'hidden',
    '--description',
    'Guide tools.',
  );
  run('create', 'parent', '--children', 'guide');
  run('create', 'peer', '--related', 'guide');
  const out = run('compile').match(/Temporary output: (.+)/)[1];
  const read = (id) =>
    readFileSync(join(out, 'skills', id, 'SKILL.md'), 'utf8');
  const description = 'Guide tools (+ hidden)';
  assert.equal(frontmatter(read('guide')).doc.get('description'), description);
  for (const id of ['web', 'parent', 'peer']) {
    const row = read(id)
      .split('\n')
      .find((line) => line.startsWith('- [guide]'));
    assert.equal(row?.split('>) ')[1], description, id);
  }
});

test('reverse links list other skills with priorities and leave the agent list intact', (t) => {
  const { run } = fixture(t);
  run('create', 'web', '--type', 'category', '--description', 'Web tools.');
  run(
    'create',
    'guide',
    '--children',
    'item,other,missing',
    '--description',
    'Guide tools.',
  );
  run('create', 'item', '--category', 'web', '--visible', 'false');
  run('create', 'other', '--priority', 'high', '--category', 'web');
  const out = run('compile').match(/Temporary output: (.+)/)[1];
  const text = readFileSync(join(out, 'skills/_assets/item/index.md'), 'utf8');
  assert.match(
    text,
    /## Categories\n\n- \[web\].* Web tools \(\+ other \(high\)\)/,
  );
  assert.match(
    text,
    /## Parent skills\n\n- \[guide\].* Guide tools \(\+ other \(high\)\)/,
  );
  assert.doesNotMatch(text, /\(\+ [^\n]*\bitem\b|missing/);
  assert.match(
    readFileSync(join(out, 'AGENTS.md'), 'utf8'),
    /\(\+ other \(high\), item\)/,
  );
});

test('only mandatory and high priorities are printed in skill lists', (t) => {
  const { run } = fixture(t);
  for (const priority of ['low', 'medium', 'high', 'mandatory'])
    run('create', 'test-' + priority, '--priority', priority);
  run(
    'create',
    'parent',
    '--children',
    'test-low,test-medium,test-high,test-mandatory',
  );
  const out = run('compile').match(/Temporary output: (.+)/)[1];
  for (const file of ['AGENTS.md', 'skills/parent/SKILL.md']) {
    const text = readFileSync(join(out, file), 'utf8');
    assert.doesNotMatch(text, /\((low|medium)\)/);
    for (const priority of ['low', 'medium', 'high', 'mandatory'])
      assert.ok(text.includes('test-' + priority));
    assert.match(text, /\(mandatory\)/);
    assert.match(text, /\(high\)/);
  }
});

test('Agent list groups direct and shared children once, respecting omitted names', (t) => {
  const { run } = fixture(t);
  run('create', 'alpha', '--category', 'web', '--visible', 'false');
  run('create', 'first', '--category', 'web', '--children', 'alpha,hidden');
  run('create', 'second', '--category', 'web', '--children', 'alpha');
  run('create', 'hidden', '--visible', 'false', '--priority', 'high');
  const dest = run('compile').match(/Temporary output: (.+)/)[1];
  const read = (file) => readFileSync(join(dest, file), 'utf8');
  assert.match(
    read('AGENTS.md'),
    /\(\+ first \[alpha, hidden \(high\)\], second\)/,
  );
  assert.match(
    read('skills/second/SKILL.md'),
    /\(\+ first \[alpha, hidden \(high\)\]\)/,
  );
  assert.match(
    read('skills/_assets/alpha/index.md'),
    /\(\+ first \[hidden \(high\)\], second\)/,
  );
});
