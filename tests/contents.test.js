import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contents } from '../src/compiler/markdown.js';
import { documentIndex } from '../src/compiler/document.js';

const toc = (text, limit = 1) =>
  contents(text, '', 'notes.md', 'C:/agent', limit);
const sections = Array.from(
  { length: 10 },
  (_, i) => '## Section ' + i + '\nText\n',
).join('');
const nav = (n) =>
  Array.from({ length: n }, (_, i) => '- [go](#section-' + i + ')\n').join('') +
  '\n';
test('TOC requires enough original lines and three headings on a single level', () => {
  assert.equal(toc(sections, 20), sections);
  assert.match(toc(sections, 19), /Generated table of contents/);
  const short = '# A\n## B\n## C\n' + 'Body\n'.repeat(250);
  assert.equal(toc(short), short);
  assert.equal(
    contents(
      short,
      '',
      'notes.md',
      'C:/agent',
      200,
      null,
      '## Other related skills\n',
    ),
    '## Other related skills\n' + short,
  );
});
test('navigation covers distinct targets at a given depth, not mentions', () => {
  for (const links of [
    nav(6),
    nav(1).repeat(10),
    nav(7).replaceAll('#section', 'other.md#section'),
    nav(7).replaceAll('- [', '\nparagraph ['),
  ])
    assert.match(toc(links + sections), /^## Generated table of contents/);
  for (const links of [
    nav(7),
    nav(8).replaceAll('- ', ''),
    '| Jump |\n|---|\n' + nav(7).replaceAll('- ', '| '),
  ]) {
    const body =
      '## Spis treści\n' + links + sections + '### Detail\n'.repeat(15);
    assert.equal(toc(body, 19), body);
  }
});
test('explicit aliases, encoded Polish fragments, references and HTML', () => {
  const text =
    '[A][ref] [B](#custom) [C](#end)\n\n[ref]: #%C5%82%C3%B3d%C5%BA\n\n<a name="city"></a>\n## Łódź\n## Two {#custom .class}\n<h2 id="end">Finish</h2>\n';
  assert.equal(toc(text), text);
  const index = documentIndex(
    text +
      '\n## Łódź\n\n```html\n<a id="bad"></a>\n```\n<!-- <a id="comment"> -->\n',
  );
  assert.deepEqual(
    index.headings.map((h) => h.ids),
    [['łódź', 'city'], ['custom', 'two'], ['end', 'finish'], ['łódź-1']],
  );
  assert.ok(!index.anchors.has('bad') && !index.anchors.has('comment'));
});
test('separate the author description only from unseparated body text', () => {
  const prefix = '**Author description**\n\nExample.\n\n';
  const render = (text, navigation = '') =>
    contents(text, prefix, 'SKILL.md', 'C:/agent', 1, null, navigation, true);
  assert.equal(render('Body'), prefix + '---\n\nBody');
  assert.equal(render('---\n\nBody'), prefix + '---\n\nBody');
  assert.equal(render(''), prefix);
  assert.equal(
    render('Body', '## Categories\n\n'),
    prefix + '## Categories\n\nBody',
  );
  assert.ok(
    render(sections).startsWith(prefix + '## Generated table of contents'),
  );
});

test('final ranges include prefix, TOC, nested sections and final line', () => {
  const input =
    '# Document\r\n## First\r\n### Detail\r\nText\r\n## Second\r\n## Last\r\nEnd\r\n';
  const result = contents(
    input,
    '---\r\nname: test\r\n---\r\n**Author description**\r\n\r\nExample.\r\n\r\n',
    'notes.md',
    'C:/a b',
    1,
  );
  const lines = result.trimEnd().split('\r\n');
  const ranges = [...result.matchAll(/lines (\d+)-(\d+)/g)].map(([, a, b]) => [
    lines[a - 1],
    lines[b - 1],
  ]);
  assert.deepEqual(ranges, [
    ['## First', 'Text'],
    ['### Detail', 'Text'],
    ['## Second', '## Second'],
    ['## Last', 'End'],
  ]);
});

test('deeper navigation is detected independently, invalid links remain visible', () => {
  const deep = sections.replaceAll('## ', '### ');
  const local = nav(10) + '## One\n## Two\n## Three\n' + deep;
  assert.match(toc(local), /^## Generated table of contents/);
  const spread =
    nav(10) +
    '## One\n' +
    deep
      .replace('### Section 3', '## Two\n### Section 3')
      .replace('### Section 6', '## Three\n### Section 6');
  assert.equal(toc(spread), spread);
  const errors = [];
  const result = contents(
    '[missing](#oops)\n\n' + sections,
    '',
    'notes.md',
    'C:/agent',
    1,
    (msg) => errors.push(msg),
  );
  assert.match(result, /\[missing\]\(#oops\)/);
  assert.deepEqual(errors, ['notes.md: unknown anchor #oops']);
});
test('HTML anchor aliases are counted once per heading', () => {
  const body = '<a name="first"></a>\n## One\n## Two\n## Three\n';
  assert.match(
    toc('[1](#first) [2](#one) [3](#two)\n\n' + body),
    /^## Generated table of contents/,
  );
  const nav =
    '<nav><a href="#first">A</a><a href="#two">B</a><a href="#three">C</a></nav>\n\n';
  assert.equal(toc(nav + body), nav + body);
});

test('small local navigation does not suppress the document outline', () => {
  const text = sections + '[A](#a) [B](#b) [C](#c)\n### A\n### B\n### C\n';
  assert.match(toc(text), /^## Generated table of contents/);
  const doc = documentIndex(
    'para <a id="prev"></a>\n\n## One\n## Two {.blue #second}\n## Three `{#code}`',
  );
  assert.deepEqual(doc.headings[0].ids, ['one']);
  assert.equal(doc.headings[1].ids[0], 'second');
  assert.ok(!doc.anchors.has('code'));
});

test('retain full author navigation unless a long branch needs its own outline', () => {
  const intro = nav(10) + sections;
  const body = '#### Part A\n' + 'text\n'.repeat(205) + '#### Part B\n';
  const original = intro + body;
  const result = toc(original, 200);
  assert.ok(result.endsWith('\n\n---\n\n' + original));
  assert.match(result, /^  - \[Part A\]/m);
  assert.match(result, /You can read the entire document/);
  const covered = intro + '[A](#part-a) [B](#part-b)\n\n' + body;
  assert.equal(toc(covered, 200), covered);
  for (const tail of [
    'text\n'.repeat(205),
    '### Only\n' + 'text\n'.repeat(205),
  ]) {
    assert.equal(toc(intro + tail, 200), intro + tail);
  }
});
test('recursively expand only oversized sections with final inclusive ranges', () => {
  const text =
    '## Start\n### Tiny\n## Middle\n### Inner\n#### Deep\n' +
    'body\n'.repeat(10) +
    '#### Deep 2\n### Other\n## Finish';
  const result = contents(
    text,
    '---\nname: test\n---\n',
    'SKILL.md',
    'C:/agent',
    7,
  );
  assert.doesNotMatch(result, /\[Tiny\]|C:\/agent/);
  assert.match(result, /^    - \[Deep\]/m);
  const lines = result.split('\n');
  const pairs = [...result.matchAll(/lines (\d+)-(\d+)/g)].map(([, a, b]) => [
    lines[a - 1],
    lines[b - 1],
  ]);
  assert.deepEqual(pairs, [
    ['## Start', '### Tiny'],
    ['## Middle', '### Other'],
    ['### Inner', '#### Deep 2'],
    ['#### Deep', 'body'],
    ['#### Deep 2', '#### Deep 2'],
    ['### Other', '### Other'],
    ['## Finish', '## Finish'],
  ]);
});
