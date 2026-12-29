import { visit, SKIP } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import {
  documentIndex,
  fragment,
  implicitAnchor,
  lineCount,
} from './document.js';
import { posix } from 'node:path';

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

export function rewrite(input, lookup) {
  const { tree, text: original } =
    typeof input === 'string' ? documentIndex(input) : input;
  let text = original;
  const edits = [];
  visit(tree, ['link', 'image', 'definition'], (node) => {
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

function selection(doc, file, base, limit, warn, authorLines) {
  const local = href(file, file, base).slice(1, -1);
  const groups = doc.groups.map((urls) => {
    const ids = new Set();
    for (const url of urls) {
      const i = url.indexOf('#'),
        path = url.slice(0, i);
      if (
        path &&
        path !== local &&
        path !== posix.basename(file) &&
        path !== './' + posix.basename(file)
      )
        continue;
      const id = fragment(url.slice(i + 1));
      if (!id) continue;
      if (doc.anchors.has(id)) ids.add(id);
      else if (!implicitAnchor(id)) warn?.(file + ': unknown anchor #' + id);
    }
    return ids;
  });
  if (authorLines <= limit) return [];
  const levels = Array.from({ length: 6 }, (_, i) =>
    doc.headings.filter(
      (h) =>
        h.depth === i + 1 &&
        h.line <= authorLines &&
        !/^(?:table of contents|contents|toc|spis treści)$/i.test(h.title),
    ),
  );
  const primary = levels.find((level) => level.length >= 3);
  if (!primary) return [];
  for (const level of levels) {
    if (level.length < primary.length) continue;
    if (
      groups.some(
        (group) =>
          group.size >= Math.ceil(level.length * 0.7) &&
          level.filter((h) => h.ids.some((id) => group.has(id))).length >=
            Math.ceil(level.length * 0.7),
      )
    )
      return [];
  }
  return doc.headings.filter(
    (h) =>
      h.depth <= primary[0].depth && (h.depth !== 1 || levels[0].length > 1),
  );
}

export function contents(input, prefix, file, base, limit, warn, authorLines) {
  const doc = typeof input === 'string' ? documentIndex(input) : input;
  const selected = selection(
    doc,
    file,
    base,
    limit,
    warn,
    authorLines ?? doc.lines,
  );
  if (!selected.length) return prefix + doc.text;
  const target = base ? href(file, file, base).slice(1, -1) : '';
  const eol = doc.text.includes('\r\n') ? '\r\n' : '\n';
  const rows = selected.map(
    (h) =>
      '- [' +
      label(h.title) +
      '](<' +
      target +
      '#' +
      h.ids[0].replaceAll('>', '%3E') +
      '>), lines ',
  );
  const render = () =>
    prefix + '**Contents**' + eol + eol + rows.join(eol) + eol + eol;
  const shift = lineCount(render());
  const stack = [];
  for (const h of doc.headings) {
    while (stack.length && stack.at(-1).depth >= h.depth)
      stack.pop().end = h.line - 1;
    stack.push(h);
  }
  for (const [i, h] of selected.entries())
    rows[i] += shift + h.line + '-' + (shift + (h.end ?? doc.lines));
  return render() + doc.text;
}
