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
export function href(to, base) {
  const path = posix.join(slash(base), to);
  return '<' + path.replaceAll('>', '%3E').replaceAll('#', '%23') + '>';
}

export function rewrite(input, lookup) {
  const { tree, text: original } =
    typeof input === 'string' ? documentIndex(input) : input;
  let text = original;
  const edits = [];
  const definitions = new Map();
  visit(tree, 'definition', (node) => {
    if (!definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
  });
  visit(
    tree,
    ['link', 'image', 'definition', 'linkReference', 'imageReference'],
    (node) => {
      const reference = node.type.endsWith('Reference');
      const address = reference ? definitions.get(node.identifier) : node.url;
      if (
        !address ||
        (!address.startsWith('skill:') &&
          /^(?:[a-z][\w+.-]*:|#|\/)/i.test(address))
      )
        return;
      const url = lookup(address, node.type === 'image');
      if (url === undefined) return;
      const { start, end } = node.position;
      const raw = text.slice(start.offset, end.offset);
      if (typeof url !== 'string') {
        const location = url?.location
          ?.replace(/[\r\n]/g, ' ')
          .replaceAll('`', '%60')
          .replaceAll('|', '%7C');
        const hint = location ? ' (source `' + location + '`)' : '';
        const children = node.children;
        const title =
          children?.length && !children.some((c) => c.type.startsWith('image'))
            ? text.slice(
                children[0].position.start.offset,
                children.at(-1).position.end.offset,
              )
            : (node.alt ?? toString(node));
        edits.push([
          start.offset,
          end.offset,
          node.type === 'definition' ? '' : title + hint,
        ]);
        return SKIP;
      }
      if (reference) return;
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
      if (length)
        edits.push([start.offset + offset, start.offset + finish, url]);
    },
  );
  for (const [a, b, value] of edits.sort((x, y) => y[0] - x[0]))
    text = text.slice(0, a) + value + text.slice(b);
  return text;
}

function selection(doc, file, base, limit, warn) {
  const local = href(file, base).slice(1, -1);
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
  if (doc.lines <= limit) return [];
  const isSection = (h) =>
    !/^(?:table of contents|contents|toc|spis treści|generated table of contents)$/i.test(
      h.title,
    );
  const levels = Array.from({ length: 6 }, () => []);
  for (const h of doc.headings) if (isSection(h)) levels[h.depth - 1].push(h);
  const primary = levels.find((level) => level.length >= 3);
  if (!primary) return [];
  function covers(group, headings, indirect = false) {
    const required = Math.ceil(headings.length * 0.7);
    if (!required || group.size < required) return false;
    let hits = 0;
    for (const h of headings) {
      if (
        h.ids.some((id) => group.has(id)) ||
        (indirect && covers(group, h.children.filter(isSection)))
      )
        hits++;
      if (hits >= required) return true;
    }
    return false;
  }
  let needsOutline = !groups.some((group) => covers(group, primary, true));
  const selected = [];
  function include(h, indent) {
    const show = isSection(h) && (h.depth !== 1 || levels[0].length > 1);
    if (show) selected.push({ h, indent });
    const next = show ? indent + 1 : indent;
    if (h.depth < primary[0].depth) {
      for (const child of h.children) include(child, next);
      return;
    }
    const length = h.end - h.line + 1;
    if (length <= limit) return;
    const children = h.children.filter(isSection);
    if (
      children.length >= 2 &&
      !groups.some((group) => covers(group, children))
    )
      needsOutline = true;
    for (const child of children) include(child, next);
  }
  for (const section of doc.sections) include(section, 0);
  return needsOutline ? selected : [];
}

export function contents(
  input,
  prefix,
  file,
  base,
  limit,
  warn,
  navigation = '',
  hasAuthorDescription = false,
) {
  const doc = typeof input === 'string' ? documentIndex(input) : input;
  const selected = selection(doc, file, base, limit, warn);
  const eol = doc.text.includes('\r\n') ? '\r\n' : '\n';
  if (!selected.length) {
    const first = doc.tree.children[0];
    if (
      hasAuthorDescription &&
      !navigation &&
      first &&
      first.type !== 'thematicBreak'
    )
      prefix += '---' + eol + eol;
    return prefix + navigation + doc.text;
  }
  const rows = selected.map(
    ({ h, indent }) =>
      '  '.repeat(indent) +
      '- [' +
      label(h.title) +
      '](<#' +
      h.ids[0].replaceAll('>', '%3E') +
      '>), lines ',
  );
  const title = doc.anchors.has('generated-table-of-contents')
    ? '**Generated table of contents**'
    : '## Generated table of contents';
  const render = () =>
    prefix +
    [
      title,
      '',
      'You can read the entire document or use the line ranges below to read individual sections.',
      '',
      ...rows,
      '',
      '---',
      '',
      '',
    ].join(eol) +
    navigation.replaceAll('\n', eol);
  const shift = lineCount(render());
  for (const [i, { h }] of selected.entries())
    rows[i] += shift + h.line + '-' + (shift + h.end);
  return render() + doc.text;
}
