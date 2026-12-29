import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { visit, SKIP } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import Slugger from 'github-slugger';

const parser = unified().use(remarkParse).use(remarkGfm);
export const lineCount = (text) =>
  text ? text.split('\n').length - Number(text.endsWith('\n')) : 0;

export const implicitAnchor = (id) => /^(?:top|L\d+(?:-L?\d+)?)$/i.test(id);
export function fragment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Inspect only HTML nodes recognized by remark, never fenced or inline examples.
function html(node, heading, anchor, link) {
  const tags =
    /<!--[\s\S]*?-->|<(pre|code|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<(h[1-6]|a|[\w-]+)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  for (const match of node.value.matchAll(tags)) {
    const [, skip, tag, attributes] = match;
    if (skip || !tag) continue;
    const attrs = {};
    for (const [, key, a, b, c] of attributes.matchAll(
      /\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
    ))
      attrs[key.toLowerCase()] = a ?? b ?? c;
    const id = attrs.id || (tag.toLowerCase() === 'a' && attrs.name);
    const line =
      node.position.start.line +
      node.value.slice(0, match.index).split('\n').length -
      1;
    if (attrs.href) link(attrs.href);
    if (/^h[1-6]$/i.test(tag) && id) {
      const title = node.value
        .slice(match.index + match[0].length)
        .split(/<\/h[1-6]\s*>/i)[0]
        .replace(/<[^>]*>/g, '')
        .trim();
      heading(+tag[1], title, line, id);
    } else if (id) anchor(id, line);
  }
}

export function documentIndex(text) {
  const tree = parser.parse(text),
    slugger = new Slugger();
  const headings = [],
    anchors = new Set(),
    definitions = new Map(),
    groups = [];
  let preceding = [];
  function anchor(id, line, standalone = true) {
    anchors.add(id);
    if (standalone) preceding.push({ id, line });
  }
  function heading(depth, title, line, id) {
    const nearby = preceding.filter((a) => line - a.line <= 2).map((a) => a.id);
    preceding = [];
    const key = slugger.slug(title);
    const ids = [...new Set([id, key, ...nearby].filter(Boolean))];
    for (const value of ids) anchors.add(value);
    if (title && ids.length) headings.push({ title, depth, line, ids });
  }
  visit(tree, 'definition', (n) => {
    if (!definitions.has(n.identifier)) definitions.set(n.identifier, n.url);
  });
  for (const block of tree.children) {
    const urls = [];
    const link = (url) => {
      if (url?.includes('#')) urls.push(url);
    };
    visit(block, (n) => {
      if (
        n.type === 'blockquote' ||
        n.type === 'code' ||
        n.type === 'inlineCode'
      )
        return SKIP;

      if (n.type === 'link') link(n.url);
      if (n.type === 'linkReference') link(definitions.get(n.identifier));
      if (n.type === 'html' && block.type !== 'heading') {
        const standalone =
          block.type === 'paragraph' &&
          block.children.every(
            (c) => c.type === 'html' || (c.type === 'text' && !c.value.trim()),
          );
        html(n, heading, (id, line) => anchor(id, line, standalone), link);
      }
      if (n.type === 'heading') {
        const title = toString(n, { includeHtml: false }).trim();
        const attr =
          n.children.at(-1)?.type === 'text' &&
          /\s*\{(?:\.[^\s{}]+\s+)*#([^\s{}]+)(?:\s+[^{}]*)?\}$/.exec(title);
        const inline = n.children.find(
          (c) => c.type === 'html' && /^<a\s/i.test(c.value),
        );
        if (inline) html(inline, heading, anchor, link);
        heading(
          n.depth,
          attr ? title.slice(0, attr.index) : title,
          n.position.start.line,
          attr?.[1],
        );
      }
    });
    if (urls.length) groups.push(urls);
  }
  const lines = lineCount(text),
    stack = [],
    sections = [];
  for (const h of headings) {
    while (stack.length && stack.at(-1).depth >= h.depth)
      stack.pop().end = h.line - 1;
    h.end = lines;
    h.children = [];
    (stack.at(-1)?.children ?? sections).push(h);
    stack.push(h);
  }
  return { text, tree, headings, sections, anchors, groups, lines };
}
