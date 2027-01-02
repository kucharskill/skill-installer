import { dirname, join } from 'node:path';
import { catalog, nativeDescription } from './compiler/catalog.js';
import { agentGroups } from './installer/agents.js';
import { configuredTargets } from './installer/index.js';
import { scan, validate, lastUpdate } from './library.js';
import { temporaryOutput } from './home.js';
import { gitTarget } from './download/location.js';

function origin(source) {
  if (!source) return 'local';
  const git = gitTarget(source);
  if (git) return git.repo ? 'github' : 'git';
  if (/^(npm|composer):/.test(source)) return source.split(':')[0];
  if (/\.zip$/i.test(source)) return 'zip';
  if (/\.(tgz|tar\.gz)$/i.test(source)) return 'tar.gz';
  return /^https?:/.test(source) ? 'http' : 'folder';
}

function placements(all) {
  const notes = new Map(
    [...all.keys()].map((id) => [
      id,
      { section: [], listed: [], descriptions: [] },
    ]),
  );
  for (const x of all.values()) {
    if (x.globalRules) notes.get(x.id).section.push('global rules');
    if (x.visible)
      nativeDescription(x, all, (id) => notes.get(id).descriptions.push(x.id));
  }
  for (const { title, entries } of agentGroups(all)) {
    for (const { item, summary } of entries) {
      notes.get(item.id).section.push(title);
      for (const id of summary.names) notes.get(id).listed.push(item.id);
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

export function installedSkills(root, verbose = false) {
  const items = scan(root, { optional: true });
  const warnings = validate(items, false);
  const all = catalog(items);
  const notes = placements(all);
  const rows = locationRows(root);
  if (verbose)
    rows.push(
      'Section = direct entry. Listed = name only. Both require an agent file.',
      'Description of = name in a native skill description. Hidden = linked file only.',
      '',
    );
  const seen = new Set();
  function visit(x, prefix, last, edge = '', parent) {
    const branch =
      prefix + (last ? '└─ ' : '├─ ') + (verbose ? edge : '') + x.id;
    if (seen.has(x)) {
      rows.push(branch + ' (see above)');
      return;
    }
    seen.add(x);
    const info = [];
    const related =
      x.enabled === false ? [] : x.related.filter((id) => all.has(id));
    if (!x.dir) info.push('auto category');
    else if (x.members) info.push('category');
    if (x.enabled === false)
      info.push(verbose ? 'disabled, library only' : 'disabled');
    else {
      const { section, listed, descriptions } = notes.get(x.id);
      if (verbose) {
        info.push(x.visible ? 'as skill' : 'hidden: _assets');
        if (!section.length && !listed.length)
          info.push('not named in section');
        for (const title of section) info.push('section: ' + title);
        for (const id of listed) info.push('listed in ' + id);
        if (descriptions.length)
          info.push('description of ' + descriptions.join(', '));
        if (related.length) info.push('related: ' + related.join(', '));
      } else {
        info.push(x.visible ? 'native' : 'hidden');
        for (const title of section)
          info.push(title === 'global rules' ? title : 'AGENTS');
        for (const id of new Set([...listed, ...descriptions])) {
          const labels = [];
          if (listed.includes(id)) labels.push('listed');
          if (descriptions.includes(id)) labels.push('described');
          info.push(
            id === parent
              ? labels.join(', ')
              : labels.join(' + ') + ' in ' + id,
          );
        }
      }
    }
    if (['mandatory', 'high'].includes(x.priority)) info.push(x.priority);
    const date = x.dir && lastUpdate(x);
    if (x.dir) info.push(origin(x.meta.source));
    if (verbose && date)
      info.push(
        'updated: ' + date + (x.meta['updated-at'] ? '' : ' (file time)'),
      );
    const line = branch + ' (' + info.join(verbose ? '; ' : ', ') + ')';
    rows.push(
      !verbose && date ? line.padEnd(68) + ' ' + date.slice(0, 10) : line,
    );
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
    const indent = prefix + (last ? '   ' : '│  ');
    const showRelated = !verbose && related.length > 0;
    for (const [child, role] of children)
      visit(child, indent, ++i === children.size && !showRelated, role, x.id);
    if (showRelated) {
      let row = indent + '└─ Related: ';
      for (const [index, id] of related.entries()) {
        if (index && row.length + id.length + 2 > 80) {
          rows.push(row + ',');
          row = indent + '   ';
        } else if (index) row += ', ';
        row += id;
      }
      rows.push(row);
    }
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
  const native = items.filter((x) => x.enabled && x.visible).length;
  const hidden = items.filter((x) => x.enabled && !x.visible).length;
  rows.push(
    items.length +
      ' library skills | ' +
      native +
      ' native | ' +
      hidden +
      ' hidden | ' +
      (items.length - native - hidden) +
      ' disabled | ' +
      enabled.filter((x) => !x.dir).length +
      ' generated categories',
  );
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
  if (!verbose)
    rows.push(
      '',
      'native = native skill; hidden = _assets; disabled = library only.',
      'AGENTS = direct entry; listed = name in the (+ ...) list; global rules = inline text.',
      'These placements require an agent file. Described = named in a native description.',
      'Local = independent. Folder = imported directory. Use --verbose for details.',
    );
  rows.push(
    '',
    'Structure and visibility come from skillhub-* tags in library SKILL.md files.',
    'Branches show category membership and children. Related links do not nest skills.',
    'Updated = create, add or changed skill content on update (UTC). Legacy dates use SKILL.md file time.',
  );
  return { id: rows.join('\n'), warnings };
}
