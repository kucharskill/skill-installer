import { dirname, join } from 'node:path';
import { catalog, nativeDescription } from './compiler/catalog.js';
import { agentGroups } from './installer/agents.js';
import { configuredTargets } from './installer/index.js';
import { scan, validate, lastUpdate } from './library.js';
import { temporaryOutput } from './home.js';

function placements(all) {
  const notes = new Map(
    [...all.keys()].map((id) => [id, { section: [], descriptions: [] }]),
  );
  for (const x of all.values()) {
    if (x.globalRules) notes.get(x.id).section.push('section: global rules');
    if (x.visible)
      nativeDescription(x, all, (id) => notes.get(id).descriptions.push(x.id));
  }
  for (const { title, entries } of agentGroups(all)) {
    for (const { item, summary } of entries) {
      notes.get(item.id).section.push('section: ' + title);
      for (const id of summary.names)
        notes.get(id).section.push('Includes: ' + item.id);
    }
  }
  return notes;
}

export function locationRows(root) {
  const home = dirname(root);
  const rows = [
    'HOME: ' + home,
    'Library: ' + root,
    'Config: ' + join(home, 'config.json'),
    'Planned output (not a check of files on disk)',
  ];
  const targets = configuredTargets(root);
  if (!targets.length)
    rows.push(
      'No registered targets. TEMP: ' +
        temporaryOutput(root, true) +
        ' (skills + AGENTS.md)',
    );
  for (const { target, agent } of targets)
    rows.push('Target: ' + target, '  Agent: ' + (agent || 'no agent file'));
  return rows;
}

export function installedSkills(root) {
  const items = scan(root, { optional: true });
  const warnings = validate(items, false);
  const all = catalog(items);
  const notes = placements(all);
  const rows = locationRows(root);
  rows.push(
    'Section = direct entry. Includes = name only. Both require an agent file.',
    'Description of = name in a native skill description. Hidden = linked file only.',
    '',
  );
  const seen = new Set();
  function visit(x, prefix, last, edge = '') {
    const branch = prefix + (last ? '└─ ' : '├─ ') + edge + x.id;
    if (seen.has(x)) {
      rows.push(branch + ' (see above)');
      return;
    }
    seen.add(x);
    const info = [];
    if (!x.dir) info.push('auto category');
    else if (x.members) info.push('category');
    if (x.enabled === false) info.push('disabled, library only');
    else {
      info.push(x.visible ? 'as skill' : 'hidden: _assets');
      const { section, descriptions } = notes.get(x.id);
      if (!section.length) info.push('not named in section');
      info.push(...section);
      if (descriptions.length)
        info.push('description of ' + descriptions.join(', '));
      const related = x.related.filter((id) => all.has(id));
      if (related.length) info.push('related: ' + related.join(', '));
    }
    if (x.dir)
      info.push(
        'updated: ' +
          lastUpdate(x) +
          (x.meta['updated-at'] ? '' : ' (file time)'),
      );
    rows.push(branch + ' (' + info.join('; ') + ')');
    const children = new Map();
    for (const member of x.members ?? []) children.set(member, 'member: ');
    if (x.enabled !== false)
      for (const id of x.children) {
        const child = all.get(id);
        if (child)
          children.set(
            child,
            children.has(child) ? 'member + child: ' : 'child: ',
          );
      }
    let i = 0;
    for (const [child, role] of children)
      visit(
        child,
        prefix + (last ? '   ' : '│  '),
        ++i === children.size,
        role,
      );
  }
  const enabled = [...all.values()];
  const roots = enabled.filter(
    (x) =>
      !x.parents.length &&
      !x.categories.some((id) => id !== x.id && all.has(id)),
  );
  // A category can point back to its members. Cover components without a natural root.
  const ordered = [
    ...roots.filter((x) => x.members),
    ...roots.filter((x) => !x.members),
    ...enabled,
    ...items.filter((x) => !x.enabled),
  ];
  rows.push(items.length + ' library skills');
  const total = enabled.length + items.filter((x) => !x.enabled).length;
  let lastRoot = rows.length;
  for (const x of ordered)
    if (!seen.has(x)) {
      lastRoot = rows.length;
      visit(x, '', false);
      if (seen.size === total) break;
    }
  for (let i = lastRoot; i < rows.length; i++)
    rows[i] = rows[i].replace(/^├/, '└').replace(/^│/, ' ');
  if (!items.length) rows.push('No skills yet. Use create or add.');
  rows.push(
    '',
    'Structure and visibility come from skillhub-* tags in library SKILL.md files.',
    'Branches show category membership and children. Related links do not nest skills.',
    'Updated = create, add or source replacement (UTC). Legacy dates use SKILL.md file time.',
  );
  return { id: rows.join('\n'), warnings };
}
