import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
  mkdirSync,
  renameSync,
} from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { stringify } from 'yaml';
import { randomUUID } from 'node:crypto';
import { parse, render, check, slug } from './metadata.js';
import { hash, files, safePath, replaceDir, inside } from './files.js';

export function scan(root) {
  if (!existsSync(root)) return [];
  safePath(root, '.');
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') && e.isDirectory())
    .map((e) => {
      const dir = join(root, e.name);
      const file = safePath(dir, 'SKILL.md');
      try {
        return { ...parse(readFileSync(file, 'utf8')), dir };
      } catch (error) {
        throw new Error(file + ': ' + error.message);
      }
    });
}

export function validate(items, strict = true) {
  const active = new Map(),
    warnings = [];
  for (const item of items) {
    check(
      !active.has(item.id),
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
    check(!stack.has(item), 'Child cycle through ' + item.id);
    stack.add(item);
    for (const key of ['children', 'related'])
      for (const id of item[key]) {
        const target = active.get(id);
        if (!target) {
          const msg = item.id + ': missing or disabled ' + id;
          check(!strict || key === 'related', msg);
          warnings.push(msg);
        } else if (key === 'children') visit(target);
      }
    stack.delete(item);
    done.add(item);
  }
  for (const item of active.values()) visit(item);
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
  const warnings = validate([...scan(root), skill], false);
  replaceDir(join(root, name), (stage) =>
    writeFileSync(join(stage, 'SKILL.md'), render(skill)),
  );
  return { id: skill.id, warnings };
}

export function add(root, source, options, previous) {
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
  const items = scan(root).filter((x) => x.dir !== previous?.dir);
  check(
    !items.some(
      (x) => x.meta.source === meta.source && x.meta.main === meta.main,
    ),
    'Source already added',
  );
  const warnings = validate([...items, item], false);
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
  for (const [, url] of item.body.matchAll(/\]\(<?([.][.][^)> ]*)/g)) {
    if (!inside(dir, resolve(dir, url)))
      warnings.push('External relative link: ' + url);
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
      const target = join(stage, 'SKILL.md');
      writeFileSync(target, render(item));
      item.doc.setIn(['metadata', 'skillhub-snapshot'], snapshot(stage));
      writeFileSync(target, render(item));
    },
    !!previous,
  );
  return { id: item.id, warnings };
}

function snapshot(dir) {
  const item = parse(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
  for (const key of Object.keys(item.doc.toJS().metadata ?? {}))
    if(key.startsWith('skillhub-'))item.doc.deleteIn(['metadata',key]);
  return hash(
    JSON.stringify([
      render(item),
      files(dir, dir, true)
        .filter((p) => p !== 'SKILL.md')
        .map((p) => [
          p.replaceAll('\\', '/'),
          hash(readFileSync(join(dir, p))),
        ]),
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
  renameSync(item.dir, dest);
  return dest;
}
