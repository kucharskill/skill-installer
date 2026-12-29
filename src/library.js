import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
  mkdirSync,
} from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { stringify } from 'yaml';
import { randomUUID } from 'node:crypto';
import { parse, render, check, slug } from './metadata.js';
import {
  hash,
  files,
  inventory,
  move,
  safePath,
  replaceDir,
  inside,
} from './files.js';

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
  for (const item of items) {
    if (active.has(item.id))
      errors.push(
        'Duplicate skill ID: ' +
          item.id +
          '. Set a different --author or --name.',
      );
    active.set(item.id, item);
  }
  for (const item of items) if (!item.enabled) active.delete(item.id);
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

export function create(root, name, options) {
  slug(name);
  const text =
    '---\n' +
    stringify({
      name,
      description: options.description || 'Describe when to use ' + name + '.',
    }) +
    '---\n\n# ' +
    (options.title || name) +
    '\n';
  const skill = parse(text, options);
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
  const meta = { source: dir, ...options };
  delete meta.snapshot;
  const item = parse(text, meta);
  const items = current.filter((x) => x.dir !== previous?.dir);
  check(
    !items.some(
      (x) => x.meta.source === meta.source && x.meta.main === meta.main,
    ),
    'Source already added',
  );
  const warnings = validate([...items, item], false);
  if (item.doc.getIn(['metadata', 'source']) === 'skillhub')
    warnings.push(
      'Skill Hub copy may depend on its MCP server. Prefer the original skill folder.',
    );
  const base = slug(item.meta.name ?? item.name);
  let dest = join(root, base);
  if (existsSync(dest))
    dest += '-' + hash(JSON.stringify([meta.source, meta.main])).slice(0, 10);
  if (previous) {
    check(
      previous.id === item.id && previous.name === item.name,
      'Upstream identity changed',
    );
    check(
      previous.meta.snapshot === snapshot(previous.dir),
      'Local changes in ' + previous.id,
    );
    dest = previous.dir;
  }
  const paths = files(dir);
  check(paths.includes('SKILL.md'), 'Expected exact filename SKILL.md');
  replaceDir(
    dest,
    (stage) => {
      for (const p of paths) {
        if (p === 'SKILL.md') continue;
        const to = join(stage, p);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(join(dir, p), to);
      }
      const target = join(stage, 'SKILL.md');
      writeFileSync(target, render(item));
      item.doc.setIn(['metadata', 'skillhub-snapshot'], snapshot(stage));
      writeFileSync(target, render(item));
    },
    !!previous,
  );
  if (previous) current[current.indexOf(previous)] = { ...item, dir: dest };
  return { id: item.id, warnings };
}

function snapshot(dir) {
  const item = parse(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
  for (const key of Object.keys(item.doc.toJS().metadata ?? {}))
    if (key.startsWith('skillhub-')) item.doc.deleteIn(['metadata', key]);
  return hash(
    JSON.stringify([
      render(item),
      inventory(dir, { all: true, skip: 'SKILL.md' }),
    ]),
  );
}

export function find(items, id) {
  const matches = items.filter((x) => x.id === id || x.name === id);
  check(matches.length === 1, 'Unknown or ambiguous skill: ' + id);
  return matches[0];
}

export function remove(root, id) {
  const items = scan(root);
  const item = find(items, id);
  const users = items.filter(
    (x) => x !== item && [...x.children, ...x.related].includes(item.id),
  );
  check(!users.length, 'Referenced by ' + users.map((x) => x.id).join(', '));
  const dest = safePath(root, '.removed/' + item.id + '-' + randomUUID());
  mkdirSync(dirname(dest), { recursive: true });
  move(item.dir, dest);
  return dest;
}
