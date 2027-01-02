import atomic from 'write-file-atomic';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  copyFileSync,
  mkdirSync,
} from 'node:fs';
import { join, dirname, resolve, basename, isAbsolute } from 'node:path';
import { pathKey } from './home.js';
import { stringify } from 'yaml';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parse, render, check, slug } from './metadata.js';
import { files, move, safePath, replaceDir, inside } from './files.js';

export function scan(root, { optional = false, errors } = {}) {
  if (optional && !existsSync(root)) return [];
  check(existsSync(root), 'Missing library: ' + root);
  safePath(root, '.');
  const issues = errors ?? [],
    items = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
    const dir = join(root, entry.name);
    try {
      items.push({
        ...parse(readFileSync(safePath(dir, 'SKILL.md'), 'utf8')),
        dir,
      });
    } catch (error) {
      issues.push(dir + ': ' + error.message);
    }
  }
  if (!errors) check(!issues.length, issues.join('\n'));
  return items;
}

export function validate(items, strict = true, errors = []) {
  const active = new Map(),
    warnings = [];
  const sources = new Map();
  const file = (item) => (item.dir ? join(item.dir, 'SKILL.md') : item.id);
  const conflict = (a, b) => ' (' + file(a) + ', ' + file(b) + ')';
  for (const item of items) {
    const { source, main } = item.meta;
    let duplicate = false;
    if (source) {
      const key = JSON.stringify(
        isAbsolute(source)
          ? [pathKey(source), pathKey(join(source, main))]
          : [source, main],
      );
      duplicate = sources.has(key);
      if (duplicate)
        errors.push(
          'Source already added as ' +
            sources.get(key).id +
            conflict(sources.get(key), item) +
            '. Use update ' +
            sources.get(key).id +
            '.',
        );
      else sources.set(key, item);
    }
    if (!duplicate && active.has(item.id))
      errors.push(
        'Duplicate skill name: ' +
          item.id +
          conflict(active.get(item.id), item) +
          '. Choose a different name' +
          (item.meta.source ? ' with --name' : '') +
          '.',
      );
    active.set(item.id, item);
  }
  for (const item of items) if (!item.enabled) active.delete(item.id);
  for (const name of new Set(
    [...active.values()].flatMap((item) => item.categories),
  )) {
    const existing = active.get(name);
    if (existing && existing.meta.type !== 'category')
      errors.push(
        'Duplicate skill name: ' +
          name +
          conflict(
            existing,
            [...active.values()].find((x) => x.categories.includes(name)),
          ) +
          ' conflicts with a generated category. Choose another name with --name or rename the category.',
      );
  }
  const stack = new Set(),
    done = new Set();
  function visit(item) {
    if (done.has(item)) return;
    if (stack.has(item)) {
      errors.push('Child cycle through ' + item.id);
      return;
    }
    stack.add(item);
    for (const key of ['children', 'related'])
      for (const id of item[key]) {
        const target = active.get(id);
        if (!target) {
          const msg = item.id + ': missing or disabled ' + id;
          (strict && key === 'children' ? errors : warnings).push(msg);
        } else if (key === 'children') visit(target);
      }
    stack.delete(item);
    done.add(item);
  }
  for (const item of active.values()) visit(item);
  check(!errors.length, errors.join('\n'));
  return warnings;
}

function libraryEntry(text, options) {
  return parse(text, { ...options, 'updated-at': new Date().toISOString() });
}

export function lastUpdate(item) {
  return (
    item.meta['updated-at'] ??
    statSync(join(item.dir, 'SKILL.md')).mtime.toISOString()
  );
}

export function recordRevision(item, hash = item.meta.hash) {
  if (item.meta['updated-at'] && hash === item.meta.hash) return false;
  const date = lastUpdate(item);
  const doc = item.doc.clone();
  if (!item.meta['updated-at'])
    doc.setIn(['metadata', 'skillhub-updated-at'], date);
  if (hash !== item.meta.hash) doc.setIn(['metadata', 'skillhub-hash'], hash);
  atomic.sync(join(item.dir, 'SKILL.md'), render({ doc, body: item.body }));
  item.doc = doc;
  if (hash !== undefined) item.meta.hash = hash;
  item.meta['updated-at'] = date;
  return true;
}

function authorHeader(item) {
  const doc = item.doc.clone();
  const metadata = doc.get('metadata');
  if (metadata) {
    metadata.items = metadata.items.filter(
      ({ key }) => !String(key?.value ?? key).startsWith('skillhub-'),
    );
    if (!metadata.items.length) doc.delete('metadata');
  }
  return doc.toString({ lineWidth: 0 });
}

function sameContent(previous, item, source, paths) {
  if (
    previous.body !== item.body ||
    authorHeader(previous) !== authorHeader(item)
  )
    return false;
  if (!isDeepStrictEqual(paths, files(previous.dir, previous.dir, true)))
    return false;
  return paths.every(
    (p) =>
      p === 'SKILL.md' ||
      readFileSync(join(source, p)).equals(readFileSync(join(previous.dir, p))),
  );
}

export function create(root, name, options) {
  slug(name);
  const text =
    '---\n' +
    stringify({
      name,
      description: options.description || 'Describe when to use ' + name + '.',
    }) +
    '---\n\n# ' +
    name +
    '\n';
  const skill = libraryEntry(text, options);
  const warnings = validate([...scan(root, { optional: true }), skill], false);
  replaceDir(join(root, name), (stage) =>
    writeFileSync(join(stage, 'SKILL.md'), render(skill)),
  );
  return { id: skill.id, warnings };
}

export function add(
  root,
  source,
  options,
  previous,
  current = scan(root, { optional: true }),
) {
  let dir = resolve(source);
  if (basename(dir) === 'SKILL.md') dir = dirname(dir);
  const path = safePath(dir, 'SKILL.md');
  check(
    !inside(dir, root) && !inside(root, dir),
    'Source and library must be separate',
  );
  const text = readFileSync(path, 'utf8');
  const item = libraryEntry(text, { source: dir, ...options });
  const items = current.filter((x) => x.dir !== previous?.dir);
  const warnings = validate([...items, item], false);
  if (item.doc.getIn(['metadata', 'source']) === 'skillhub')
    warnings.push(
      'Skill Hub copy may depend on its MCP server. Prefer the original skill folder.',
    );
  let dest = join(root, item.id);
  if (previous) {
    check(
      previous.id === item.id,
      'Upstream name changed. Set skillhub-name to ' +
        previous.id +
        ' to keep the current name.',
    );
    dest = previous.dir;
  }
  const paths = files(dir);
  check(paths.includes('SKILL.md'), 'Expected exact filename SKILL.md');
  if (previous && sameContent(previous, item, dir, paths)) {
    const recorded = recordRevision(previous, item.meta.hash);
    return { id: item.id, warnings, unchanged: true, recorded };
  }
  replaceDir(
    dest,
    (stage) => {
      for (const p of paths) {
        if (p === 'SKILL.md') continue;
        const to = join(stage, p);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(join(dir, p), to);
      }
      writeFileSync(join(stage, 'SKILL.md'), render(item));
    },
    !!previous,
  );
  if (previous) current[current.indexOf(previous)] = { ...item, dir: dest };
  return { id: item.id, warnings };
}

export function find(items, id) {
  const matches = items.filter((item) => item.id === id);
  check(matches.length === 1, 'Unknown or ambiguous skill: ' + id);
  return matches[0];
}

export function remove(root, id, confirmed = false) {
  const items = scan(root);
  validate(items, false);
  const item = find(items, id);
  const remaining = items.filter((x) => x !== item);
  const parents = remaining.filter((x) => x.children.includes(id));
  check(
    confirmed || !parents.length,
    'Warning: ' +
      id +
      ' is included by ' +
      parents.map((x) => x.id).join(', ') +
      '. To remove it and clear references, confirm with: skill-installer --home "' +
      dirname(root) +
      '" remove ' +
      id +
      ' --confirm',
  );
  const edits = [];
  for (const x of remaining) {
    const path = join(x.dir, 'SKILL.md');
    let changed = false;
    for (const key of ['children', 'related']) {
      if (!x[key].includes(id)) continue;
      changed = true;
      x[key] = x[key].filter((name) => name !== id);
      const field = ['metadata', 'skillhub-' + key];
      if (x[key].length) x.doc.setIn(field, x[key].join(', '));
      else x.doc.deleteIn(field);
    }
    if (changed)
      edits.push({ path, before: readFileSync(path), after: render(x) });
  }
  validate(remaining, false);
  const dest = safePath(root, '.removed/' + item.id + '-' + randomUUID());
  mkdirSync(dirname(dest), { recursive: true });
  const saved = [];
  try {
    for (const edit of edits) {
      atomic.sync(edit.path, edit.after);
      saved.push(edit);
    }
    move(item.dir, dest);
  } catch (error) {
    for (const edit of saved) atomic.sync(edit.path, edit.before);
    throw error;
  }
  return dest;
}
