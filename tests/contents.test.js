import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contents } from '../src/compiler/markdown.js';
import { documentIndex } from '../src/compiler/document.js';

const toc = (text, limit = 1) => contents(text, '', 'notes.md', null, limit);
const sections = Array.from(
  { length: 10 },
  (_, i) => '## Section ' + i + '\nText\n',
).join('');
const nav = (n) =>
  Array.from({ length: n }, (_, i) => '- [go](#section-' + i + ')\n').join('') +
  '\n';
test('TOC requires enough original lines and three headings on a single level', () => {
  assert.equal(toc(sections, 20), sections);
  assert.match(toc(sections, 19), /Contents/);
  const short = '# A\n## B\n## C\n' + 'Body\n'.repeat(250);
  assert.equal(toc(short), short);
  assert.equal(
    contents(
      short + '## Related skills\n',
      '',
      'notes.md',
      null,
      200,
      null,
      253,
    ),
    short + '## Related skills\n',
  );
});
test('navigation covers distinct targets at a given depth, not mentions', () => {
  for (const links of [
    nav(6),
    nav(1).repeat(10),
    nav(7).replaceAll('#section', 'other.md#section'),
    nav(7).replaceAll('- [', '\nparagraph ['),
  ])
    assert.match(toc(links + sections), /^\*\*Contents/);
  for (const links of [
    nav(7),
    nav(8).replaceAll('- ', ''),
    '| Jump |\n|---|\n' + nav(7).replaceAll('- ', '| '),
  ]) {
    const body =
      '## Spis treści\n' + links + sections + '### Detail\n'.repeat(15);
    assert.equal(toc(body), body);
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
test('final ranges include prefix, TOC, nested sections and final line', () => {
  const input =
    '# Document\r\n## First\r\n### Detail\r\nText\r\n## Second\r\n## Last\r\nEnd\r\n';
  const result = contents(
    input,
    '---\r\nname: test\r\n---\r\nSkill folder: X\r\n\r\n',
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
    ['## Second', '## Second'],
    ['## Last', 'End'],
  ]);
});

test('deeper navigation is detected independently, invalid links remain visible', () => {
  const deep = sections.replaceAll('## ', '### ');
  const body = nav(7) + '## One\n## Two\n## Three\n' + deep;
  assert.equal(toc(body), body);
  const errors = [];
  const result = contents(
    '[missing](#oops)\n\n' + sections,
    '',
    'notes.md',
    null,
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
    /^\*\*Contents/,
  );
  const nav =
    '<nav><a href="#first">A</a><a href="#two">B</a><a href="#three">C</a></nav>\n\n';
  assert.equal(toc(nav + body), nav + body);
});

test('small local navigation does not suppress the document outline', () => {
  const text = sections + '[A](#a) [B](#b) [C](#c)\n### A\n### B\n### C\n';
  assert.match(toc(text), /^\*\*Contents/);
  const doc = documentIndex(
    'para <a id="prev"></a>\n\n## One\n## Two {.blue #second}\n## Three `{#code}`',
  );
  assert.deepEqual(doc.headings[0].ids, ['one']);
  assert.equal(doc.headings[1].ids[0], 'second');
  assert.ok(!doc.anchors.has('code'));
});
