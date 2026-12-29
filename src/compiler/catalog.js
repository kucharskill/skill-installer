import { posix } from 'node:path';
import { href, label } from './markdown.js';
import { check, slug } from '../metadata.js';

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
      const name = item.meta.name ?? item.name;
      check(!definitions.has(name), 'Duplicate category: ' + name);
      definitions.set(name, item);
      groups.set(name, []);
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
      defined.members = members;
      continue;
    }
    const id = slug(name + '-by-skillhub');
    check(!byId.has(id), 'Duplicate category ID ' + id);
    const group = {
      id,
      description: 'Choose skills for ' + name + '.',
      priority: 'medium',
      output: posix.join(id, 'SKILL.md'),
      body: '# ' + name + '\n',
      meta: {},
      members,
      children: [],
      related: [],
      visible: true,
    };
    byId.set(id, group);
  }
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

export function nativeDescription(item, all) {
  let text = item.description;
  for (const [i, id] of included(item, all).entries()) {
    const next = text + (i ? ', ' : ' Also includes: ') + id;
    if (next.length + 1 > 1024) break;
    text = next;
  }
  return text === item.description ? text : text + '.';
}

export function links(item, byId, base, linked) {
  const seen = new Set([item.id]);
  let result = '';
  for (const [heading, entries] of [
    ['Available skills', item.members ?? []],
    [
      'Related skills',
      [...item.children, ...item.related].map((id) => byId.get(id)),
    ],
  ]) {
    const rows = [];
    for (const s of entries) {
      if (!s || seen.has(s.id) || linked.has(s.output)) continue;
      seen.add(s.id);
      rows.push(
        '- [' +
          label(s.meta.title || s.id) +
          '](' +
          href(item.output, s.output, base) +
          ') (' +
          (s.priority || 'medium') +
          ') ' +
          label(s.description),
      );
    }
    if (rows.length)
      result += '\n\n## ' + heading + '\n\n' + rows.join('\n') + '\n';
  }
  return result;
}
