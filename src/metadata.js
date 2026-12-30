import { location } from './download/location.js';
import { tags } from './tags.js';
import { parseDocument, isMap } from 'yaml';

export function check(value, message) {
  if (!value) throw new Error(message);
}

export function slug(value, hint = '') {
  check(
    typeof value === 'string' &&
      /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) &&
      value.length <= 64 &&
      !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(value),
    'Invalid name: ' + value + hint,
  );
  return value;
}

export function frontmatter(text) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(\r?\n|$)/m.exec(
    text,
  );
  check(match?.index === 0, 'Expected YAML frontmatter in SKILL.md');
  const doc = parseDocument(match[1]);
  check(
    !doc.errors.length && isMap(doc.contents),
    'Invalid YAML: ' + doc.errors.join(', '),
  );
  const body = text.slice(match[0].length);
  check(
    !doc.has('metadata') || isMap(doc.get('metadata')),
    'Expected a metadata mapping',
  );
  return { doc, body };
}

const managedTag = (key) =>
  key.startsWith('skillhub-') && Object.hasOwn(tags, key.slice(9));
export function parse(text, overrides = {}) {
  const { doc, body } = frontmatter(text);
  if (overrides.hash && doc.has('metadata'))
    for (const key of doc.get('metadata').items.map((pair) => pair.key.value))
      if (
        typeof key === 'string' &&
        key.startsWith('skillhub-') &&
        (!managedTag(key) ||
          key === 'skillhub-instructions' ||
          key === 'skillhub-global-rules' ||
          key === 'skillhub-name')
      )
        doc.deleteIn(['metadata', key]);
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined)
      doc.setIn(['metadata', 'skillhub-' + key], String(value));
  }
  const { name, description, metadata = {} } = doc.toJS();
  check(typeof name === 'string' && name.trim(), 'Missing skill name');
  check(
    typeof description === 'string' && description.trim(),
    'Missing description for ' + name,
  );
  const meta = Object.fromEntries(
    Object.entries(metadata)
      .filter(([k]) => managedTag(k))
      .map(([k, v]) => [k.slice(9), v]),
  );
  if (meta.source)
    Object.assign(meta, location(meta.source, { main: meta.main }));
  const list = (key) => [
    ...new Set(
      String(meta[key] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map(slug),
    ),
  ];
  const flag = (key, fallback = true) => {
    const value = String(meta[key] ?? fallback);
    check(['true', 'false'].includes(value), 'Invalid ' + key + ' for ' + name);
    return value === 'true';
  };
  const id = slug(
    meta.name ?? name,
    overrides.hash ? '. Supply a valid name with --name.' : '',
  );
  check(
    !('type' in meta) || meta.type === 'category',
    'Invalid type for ' + id,
  );
  const priority = meta.priority ?? 'medium';
  if (meta['updated-at'] != null && meta['updated-at'] !== '') {
    const stamp = meta['updated-at'];
    check(
      typeof stamp === 'string' &&
        Number.isFinite(Date.parse(stamp)) &&
        new Date(stamp).toISOString() === stamp,
      'Invalid skillhub-updated-at for ' + id + ' (expected UTC ISO timestamp)',
    );
  } else delete meta['updated-at'];
  check(
    ['mandatory', 'high', 'medium', 'low'].includes(priority),
    'Invalid priority for ' + id,
  );
  for (const key of ['description', 'instructions']) {
    if (!(key in meta)) continue;
    check(typeof meta[key] === 'string' && meta[key].trim(), 'Invalid ' + key);
  }
  return {
    id,
    name,
    description: meta.description?.trim() || description,
    authorDescription:
      meta.description && meta.description.trim() !== description.trim()
        ? description
        : undefined,
    meta,
    priority,
    doc,
    body,
    enabled: flag('enabled'),
    globalRules: flag('global-rules', false),
    visible: flag('visible'),
    showChildren: flag('show-children'),
    categories: list('category'),
    children: list('children'),
    related: list('related'),
  };
}

export function render({ doc, body }) {
  return '---\n' + doc.toString({ lineWidth: 0 }) + '---\n' + body;
}
