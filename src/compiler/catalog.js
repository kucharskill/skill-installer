import { posix } from 'node:path';
import { href, label } from './markdown.js';
import { check } from '../metadata.js';

const priorities = ['mandatory', 'high', 'medium', 'low'];
export function catalog(items) {
  const skills = items
    .filter((x) => x.enabled)
    .sort(
      (a, b) =>
        priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
        a.id.localeCompare(b.id, 'en'),
    );
  const groups = new Map();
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
    const defined = skills.find(
      (x) =>
        x.id === name ||
        ((x.meta.name ?? x.name) === name && !members.includes(x)),
    );
    if (defined) {
      defined.members = members;
      continue;
    }
    const id = name + '-by-skillhub';
    check(!byId.has(id), 'Duplicate category ID ' + id);
    const group = {
      id,
      description:
        'Choose skills for ' +
        name +
        ': ' +
        members
          .filter((x) => x.visible)
          .map((x) => x.id)
          .join(', ') +
        '.',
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

export function links(item, byId, base) {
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
      if (
        !s ||
        seen.has(s.id) ||
        (!s.visible && heading === 'Available skills')
      )
        continue;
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
