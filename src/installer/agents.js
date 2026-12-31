import { catalogEntry, catalogSummary, included } from '../compiler/catalog.js';
import { check } from '../metadata.js';
import { slash } from '../compiler/markdown.js';

const start = '<!-- SKILL_INSTALLER_START -->',
  end = '<!-- SKILL_INSTALLER_END -->';

export function agentGroups(all) {
  const visible = [...all.values()].filter((x) => x.visible);
  const categories = visible.filter((x) => x.members);
  const listed = new Set(categories.flatMap((x) => included(x, all)));
  const mentioned = new Set();
  const groups = [];
  function group(title, items, instruction) {
    if (!items.length) return;
    const entries = items.map((item) => {
      const summary = catalogSummary(item, all, { mentioned });
      mentioned.add(item.id);
      for (const parent of [item, ...(item.members ?? [])])
        for (const id of parent.children) mentioned.add(id);
      return { item, summary };
    });
    groups.push({ title, instruction, entries });
  }
  group(
    'Mandatory skills',
    visible.filter((x) => !x.globalRules && x.priority === 'mandatory'),
    'For matching tasks, you MUST read and follow the mandatory skills before acting.',
  );
  group(
    'Categories',
    categories.filter((x) => x.globalRules || x.priority !== 'mandatory'),
  );
  group(
    'Standalone skills',
    visible.filter(
      (x) =>
        !x.globalRules &&
        !x.members &&
        x.priority !== 'mandatory' &&
        !listed.has(x.id),
    ),
  );
  return groups;
}

export function section(all, base) {
  const rows = [
    start,
    '## Skill Installer',
    '',
    '### Managing skills',
    '',
    '- **Global skills**',
    '  - **Create or install** - First run `skill-installer --help`,',
    '    then ask whether to use Skill Installer. Wait for approval.',
    '  - **Edit, update or remove** - Read SKILL.md or index.md',
    '    directly. If its YAML contains',
    '    `metadata.skillhub-origin: skill-installer`, run',
    '    `skill-installer --help` and manage the source library',
    '    through Skill Installer. Direct edits to generated',
    '    copies will be lost during synchronization.',
    '- **Project skills** - Manage project-local skills directly',
    '  within the project, without Skill Installer.',
  ];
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
  const groups = agentGroups(all);
  if (groups.length) rows.push('', '{skills} = ' + slash(base));
  for (const { title, entries, instruction } of groups) {
    rows.push('', '### ' + title, '');
    if (instruction) rows.push(instruction, '');
    for (const { item, summary } of entries)
      rows.push(
        catalogEntry(
          item,
          item.id + ' (file: {skills}/' + item.output + ')',
          summary,
        ),
      );
  }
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
