import { posix } from 'node:path';
import { href, label } from './markdown.js';

const priorities = ['mandatory', 'high', 'medium', 'low'];
export function catalog(items) {
  const skills = items
    .filter((x) => x.enabled)
    .sort(
      (a, b) =>
        priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
        a.id.localeCompare(b.id, 'en'),
    );
  const groups = new Map(),
    definitions = new Map();
  for (const item of skills)
    if (item.meta.type === 'category') {
      definitions.set(item.id, item);
      groups.set(item.id, []);
    }
  for (const item of skills) {
    item.output = item.visible
      ? item.id + '/SKILL.md'
      : '_assets/' + item.id + '/index.md';
    for (const category of item.categories) {
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(item);
    }
  }
  const byId = new Map(skills.map((x) => [x.id, x]));
  for (const [name, members] of groups) {
    const defined = definitions.get(name);
    if (defined) {
      const entries = members.filter((x) => x !== defined);
      if (entries.length || defined.children.some((id) => byId.has(id)))
        defined.members = entries;
      else delete defined.members;
      continue;
    }
    const id = name;
    const group = {
      id,
      description: 'This main skill consists of the following skills.',
      priority: 'medium',
      output: posix.join(id, 'SKILL.md'),
      body: '',
      meta: {},
      members,
      categories: [],
      children: [],
      related: [],
      visible: true,
    };
    byId.set(id, group);
  }
  for (const item of byId.values()) item.parents = [];
  for (const parent of skills)
    for (const id of parent.children) byId.get(id)?.parents.push(parent.id);
  return byId;
}

export function included(item, all) {
  const members = (item.members ?? []).filter((s) => s !== item);
  return [
    ...new Set([
      ...members.flatMap((s) => [s.id, ...s.children]),
      ...item.children,
    ]),
  ].filter((id) => all.has(id) && id !== item.id);
}

function childSuffix(list) {
  return ' (+ ' + list + ')';
}

function appendList(text, list) {
  if (!list) return text;
  return text.trimEnd().replace(/\.$/, '').trimEnd() + childSuffix(list);
}

export function nativeDescription(item, all, onInclude) {
  const ids = included(item, all);
  if (!ids.length) return item.description;
  const limit = 1024;
  const full = appendList(item.description, ids.join(', '));
  if (full.length <= limit) {
    for (const id of ids) onInclude?.(id);
    return full;
  }

  const count = ids.length + ' more';
  let result = appendList(item.description, count);
  if (result.length > limit) {
    const suffix = '...' + childSuffix(count);
    const prefix = item.description
      .slice(0, limit - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '');
    const words = /\s/.test(item.description[prefix.length])
      ? prefix
      : prefix.replace(/\s+\S*$/, '');
    return words.trimEnd().replace(/\.+$/, '') + suffix;
  }
  let names = '';
  for (let i = 0; i < ids.length - 1; i++) {
    const id = ids[i];
    names += (i ? ', ' : '') + id;
    const next = appendList(
      item.description,
      names + ' and ' + (ids.length - i - 1) + ' more',
    );
    if (next.length > limit) break;
    onInclude?.(id);
    result = next;
  }
  return result;
}

function priorityLabel({ priority }) {
  return priority === 'high' || priority === 'mandatory'
    ? ' (' + priority + ')'
    : '';
}

export function catalogSummary(item, all, { currentId, mentioned } = {}) {
  const ids = included(item, all).filter((id) => id !== currentId);
  const remaining = ids.filter((id) => !item.members || !mentioned?.has(id));
  const summary = remaining.length === 0;
  const listed = new Set(summary ? ids : remaining);
  const name = (id) => id + priorityLabel(all.get(id));
  const groups = new Map();
  for (const member of item.members ?? []) {
    if (!listed.has(member.id)) continue;
    const children = member.children.filter(
      (id) => listed.has(id) && id !== member.id,
    );
    if (children.length) groups.set(member.id, children);
  }
  // Keep parents at the top level and list shared children under the first parent.
  const roots = new Set(listed);
  for (const [id, children] of groups) {
    groups.set(
      id,
      children.filter((child) => !groups.has(child) && roots.delete(child)),
    );
  }
  const names = [...roots].map((id) => {
    const children = groups.get(id);
    if (summary) return id;
    return children?.length
      ? name(id) + ' [' + children.map(name).join(', ') + ']'
      : name(id);
  });
  let list = names.join(', ');
  if (listed.size < ids.length)
    list += (list ? ' and ' : '') + 'skills listed above';
  return { list, names: summary ? roots : listed };
}

export function catalogEntry(item, reference, { list }) {
  const row =
    '- ' + reference + (item.dir ? ' ' + label(item.description) : '');
  return appendList(row, list);
}

export function links(item, all, base, anchors) {
  const seen = new Set([item.id]);
  const blocks = [];
  function group(title, ids, intro = '') {
    const rows = [];
    for (const id of ids) {
      const target = all.get(id);
      if (!target || seen.has(id)) continue;
      seen.add(id);
      rows.push(
        intro
          ? '- [' +
              id +
              '](' +
              href(target.output, base) +
              ')' +
              priorityLabel(target) +
              ' ' +
              label(nativeDescription(target, all))
          : catalogEntry(
              target,
              '[' + target.id + '](' + href(target.output, base) + ')',
              catalogSummary(target, all, { currentId: item.id }),
            ),
      );
    }
    if (!rows.length) return;
    const heading = !item.dir
      ? '# ' + item.id
      : anchors.has(title.toLowerCase().replaceAll(' ', '-'))
        ? '**' + title + '**'
        : '## ' + title;
    blocks.push([heading, intro, rows.join('\n')].filter(Boolean).join('\n\n'));
  }
  group(
    'Included skills',
    [...(item.members ?? []).map((x) => x.id), ...item.children],
    item.dir
      ? 'The following skills are part of ' + item.id + '.'
      : item.description,
  );
  group(
    'Other related skills',
    item.related,
    'You selected ' +
      item.id +
      '. Consider which related skills could help with your current task. Keep context focused and read a related skill when you have a specific reason to use it.',
  );
  group('Categories', item.categories);
  group('Parent skills', item.parents);
  return blocks.length
    ? blocks.join('\n\n') + (item.dir ? '\n\n---\n\n' : '\n')
    : '';
}
