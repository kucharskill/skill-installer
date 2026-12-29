import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { visit, SKIP } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import Slugger from 'github-slugger';
import { posix } from 'node:path';

const parser = unified().use(remarkParse).use(remarkGfm);
export const slash = (s) => s.replaceAll('\\', '/');
export const label = (s) =>
  String(s)
    .replace(/\s+/g, ' ')
    .replace(/[[\]\\]/g, '\\$&');
export function href(file, to, base) {
  const path = base
    ? posix.join(slash(base), to)
    : posix.relative(posix.dirname(file), to);
  return '<' + path.replaceAll('>', '%3E').replaceAll('#', '%23') + '>';
}

export function rewrite(text, lookup) {
  const edits = [];
  visit(parser.parse(text), ['link', 'image', 'definition'], (node) => {
    if (
      !node.url ||
      (!node.url.startsWith('skill://skillhub/') &&
        /^(?:[a-z][\w+.-]*:|#|\/)/i.test(node.url))
    )
      return;
    const url = lookup(node.url);
    if (url === undefined) return;
    const { start, end } = node.position;
    const raw = text.slice(start.offset, end.offset);
    if (url === null) {
      edits.push([
        start.offset,
        end.offset,
        node.type === 'definition' ? '' : (node.alt ?? toString(node)),
      ]);
      return SKIP;
    }
    const startUrl =
      node.type === 'definition'
        ? raw.indexOf(']:') + 2
        : raw.indexOf(
            '](',
            node.children?.at(-1)?.position.end.offset - start.offset || 0,
          ) + 2;
    if (startUrl < 2) return;
    const content = raw.slice(startUrl).trimStart();
    const length = content.startsWith('<')
      ? content.indexOf('>') + 1
      : content.match(/^(?:\\.|[^\s])+/)?.[0].length;
    const offset = raw.length - content.length;
    const finish =
      node.type !== 'definition' && offset + length === raw.length
        ? raw.length - 1
        : offset + length;
    if (length) edits.push([start.offset + offset, start.offset + finish, url]);
  });
  for (const [a, b, value] of edits.sort((x, y) => y[0] - x[0]))
    text = text.slice(0, a) + value + text.slice(b);
  return text;
}

export function contents(body, prefix, file, base, limit) {
  const lines = body.split('\n').length;
  if (lines <= limit) return prefix + body;
  const slugger = new Slugger();
  const headings = [];
  const tree = parser.parse(body);
  const anchors = new Set();
  const refs = new Set();
  visit(tree, 'linkReference', (n) => {
    refs.add(n.identifier);
  });
  visit(tree, ['link', 'definition'], (n) => {
    if (n.type === 'definition' && !refs.has(n.identifier)) return;
    const [path, id] = n.url.split('#');
    if (!id || (path && path !== href(file, file, base).slice(1, -1))) return;
    try {
      anchors.add(decodeURIComponent(id));
    } catch {
      /* malformed fragment */
    }
  });
  let linked = false;
  visit(tree, 'heading', (h) => {
    const title = toString(h);
    const anchor = slugger.slug(title);
    if (anchors.has(anchor)) linked = true;
    if (h.depth <= 2 || title === 'Related skills')
      headings.push({ title, anchor, line: h.position.start.line });
  });
  if (linked || !headings.length) return prefix + body;
  const offset = prefix.split('\n').length - 1 + headings.length + 3;
  const target = base ? href(file, file, base).slice(1, -1) : '';
  const toc = headings.map(({ title, anchor, line }, i) => {
    const end = (headings[i + 1]?.line ?? lines + 1) - 1;
    return (
      '- [' +
      label(title) +
      '](<' +
      target +
      '#' +
      anchor +
      '>), lines ' +
      (line + offset) +
      '-' +
      (end + offset)
    );
  });
  return prefix + '**Contents**\n\n' + toc.join('\n') + '\n\n' + body;
}
