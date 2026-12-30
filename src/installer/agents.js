import { included } from '../compiler/catalog.js';
import { href, label } from '../compiler/markdown.js';
import { check } from '../metadata.js';

const start = '<!-- SKILL_INSTALLER_START -->',
  end = '<!-- SKILL_INSTALLER_END -->';
export function section(all, base) {
  const visible = [...all.values()].filter((x) => x.visible);
  const categories = visible.filter((x) => x.members);
  const listed = new Set(categories.flatMap((x) => included(x, all)));
  const individual = visible.filter((x) => x.members || !listed.has(x.id));
  const rows = [
    start,
    '## Skill Installer',
    '',
    'Read a local skill before acting when its description matches your task. Choose between alternatives by comparing their descriptions.',
  ];
  function group(title, items) {
    if (!items.length) return;
    rows.push('', '### ' + title, '');
    for (const item of items) {
      const names = included(item, all);
      rows.push(
        '- [' +
          item.id +
          '](' +
          href(item.output, base) +
          ') ' +
          label(item.description),
      );
      if (names.length)
        rows.push(
          '  Includes ' +
            names
              .map((id) => id + ' (' + all.get(id).priority + ')')
              .join(', ') +
            '.',
        );
    }
  }
  group(
    'Mandatory skills',
    individual.filter((x) => x.priority === 'mandatory'),
  );
  group(
    'Categories',
    categories.filter((x) => x.priority !== 'mandatory'),
  );
  group(
    'Standalone skills',
    individual.filter((x) => !x.members && x.priority !== 'mandatory'),
  );
  return [...rows, end].join('\n');
}

export function merge(content, block) {
  const a = content.indexOf(start),
    b = content.indexOf(end);
  const existing = a >= 0 && b > a ? content.slice(a, b) : content;
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const value = block.replaceAll('\n', eol);
  if (a < 0 && b < 0)
    return (
      content + (content && !content.endsWith('\n') ? eol : '') + value + eol
    );
  check(
    a >= 0 &&
      b > a &&
      a === content.lastIndexOf(start) &&
      b === content.lastIndexOf(end),
    'Invalid Skill Installer markers',
  );
  return content.slice(0, a) + value + content.slice(b + end.length);
}
