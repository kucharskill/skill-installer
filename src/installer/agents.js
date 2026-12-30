import { catalogEntry, included } from '../compiler/catalog.js';
import { check } from '../metadata.js';

const start = '<!-- SKILL_INSTALLER_START -->',
  end = '<!-- SKILL_INSTALLER_END -->';
function agentEntry(item) {
  return item.showChildren === false ? { ...item, children: [] } : item;
}

export function section(all, base) {
  const visible = [...all.values()]
    .filter((x) => x.visible)
    .map((item) => {
      const entry = agentEntry(item);
      return item.members
        ? { ...entry, members: item.members.map(agentEntry) }
        : entry;
    });
  const categories = visible.filter((x) => x.members);
  const listed = new Set(categories.flatMap((x) => included(x, all)));
  const mentioned = new Set();
  const rows = [start, '## Skill Installer'];
  for (const item of all.values()) {
    if (!item.globalRules) continue;
    const rule = ['### ' + item.id, item.description, item.meta.instructions]
      .filter(Boolean)
      .map((text) => text.trim().replaceAll('\r\n', '\n'))
      .join('\n\n');
    check(
      !rule.includes(start) && !rule.includes(end),
      'Reserved agent marker in global rules for ' + item.id,
    );
    rows.push('', rule);
  }
  rows.push(
    '',
    'Read a local skill before acting when its description matches your task. Choose between alternatives by comparing their descriptions.',
  );
  function group(title, items, instruction) {
    if (!items.length) return;
    rows.push('', '### ' + title, '');
    if (instruction) rows.push(instruction, '');
    for (const item of items) {
      rows.push(catalogEntry(item, all, base, { mentioned }));
      mentioned.add(item.id);
      for (const parent of [item, ...(item.members ?? [])])
        for (const id of parent.children) mentioned.add(id);
    }
  }
  group(
    'Mandatory skills',
    visible.filter((x) => x.priority === 'mandatory'),
    'For matching tasks, you MUST read and follow the mandatory skills before acting.',
  );
  group(
    'Categories',
    categories.filter((x) => x.priority !== 'mandatory'),
  );
  group(
    'Standalone skills',
    visible.filter(
      (x) => !x.members && x.priority !== 'mandatory' && !listed.has(x.id),
    ),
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
