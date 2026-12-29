import {
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  lstatSync,
} from 'node:fs';
import {
  temporaryOutput,
  readConfig,
  validateTargets,
  pathKey,
} from '../home.js';
import { join, resolve, dirname } from 'node:path';
import atomic from 'write-file-atomic';
import { scan } from '../library.js';
import { isDeepStrictEqual as same } from 'node:util';
import { files, replaceDir, inside, safePath } from '../files.js';
import { check, frontmatter } from '../metadata.js';
import { build } from '../compiler/index.js';

import { section, merge } from './agents.js';

function folders(base) {
  const names = [];
  for (const prefix of ['', '_assets']) {
    const dir = safePath(base, prefix);
    if (!lstatSync(dir, { throwIfNoEntry: false })) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.isDirectory() &&
        !entry.name.startsWith('.') &&
        entry.name !== '_assets'
      )
        names.push(join(prefix, entry.name));
    }
  }
  return names;
}

function read(path, marker) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (marker) {
    if (!stat.isDirectory()) return false;
    const main = join(path, marker);
    if (!lstatSync(main, { throwIfNoEntry: false })?.isFile()) return false;
    const text = readFileSync(main, 'utf8');
    try {
      if (
        frontmatter(text).doc.getIn(['metadata', 'skillhub-origin']) !==
        'skill-installer'
      )
        return false;
    } catch {
      return false;
    }
    return new Map(
      files(path, path, true).map((name) => [
        name,
        readFileSync(join(path, name)),
      ]),
    );
  }
  check(stat.isFile(), 'Expected regular file: ' + path);
  return readFileSync(path);
}
function save(path, data, marker) {
  if (marker) {
    if (data === null) return replaceDir(path, null, true);
    return replaceDir(
      path,
      (stage) => {
        for (const [name, bytes] of data) {
          const dest = join(stage, name);
          mkdirSync(dirname(dest), { recursive: true });
          writeFileSync(dest, bytes);
        }
      },
      true,
    );
  }
  if (data === null) rmSync(path, { force: true });
  else {
    mkdirSync(dirname(path), { recursive: true });
    atomic.sync(path, data);
  }
}
export function apply(plan, { readCurrent = read, write = save } = {}) {
  const undo = [];
  try {
    for (const entry of plan) {
      const { path, before, after, marker } = entry;
      const current = readCurrent(path, marker);
      check(same(current, before), 'Concurrent edit: ' + path);
      write(path, after, marker);
      undo.unshift(entry);
    }
  } catch (error) {
    const failures = [];
    for (const { path, before, after, marker } of undo) {
      try {
        const current = readCurrent(path, marker);
        check(same(current, after), 'Concurrent edit during rollback: ' + path);
        write(path, before, marker);
      } catch (e) {
        failures.push(e.message);
      }
    }
    if (failures.length)
      throw new Error(
        error.message + '; rollback failed: ' + failures.join(', '),
      );
    throw error;
  }
}
export function refresh(root, { dryRun = false } = {}) {
  const { targets } = readConfig(root, read);
  if (!targets.length) {
    const target = temporaryOutput(root, dryRun);
    return [publish(root, target, { temporary: true, dryRun })];
  }
  const errors = [];
  const items = scan(root);
  const results = targets.map(({ target, agent }) => {
    try {
      return publish(root, target, {
        agent,
        dryRun,
        items,
      });
    } catch (error) {
      errors.push(target + ': ' + error.message);
    }
  });
  check(!errors.length, errors.join('\n'));
  return results;
}
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
export function install(root, target, options = {}, io) {
  return publish(root, target, options, io);
}
function publish(
  root,
  target,
  { agent, dryRun, register, temporary, items } = {},
  io = {},
) {
  const readTarget = io.readCurrent ?? read;
  const base = resolve(target);
  const config = register ? readConfig(root, readTarget) : undefined;
  const index = config?.targets.findIndex(
    (t) => pathKey(t.target) === pathKey(base),
  );
  if (register) agent ??= config.targets[index]?.agent;
  safePath(base, '.');
  check(
    !inside(root, base) && !inside(base, root),
    'Target and library must be separate',
  );
  const temp = safePath(dirname(root), '.tmp');
  mkdirSync(temp, { recursive: true });
  const stage = mkdtempSync(join(temp, 'skill-preview-'));
  try {
    const skills = temporary ? join(base, 'skills') : base;
    const { all, warnings } = build(root, stage, { base: skills, items });
    const block = temporary || agent || dryRun ? section(all, skills) : '';
    const plan = [];
    function change(path, before, after, marker) {
      if (!same(before, after)) plan.push({ path, before, after, marker });
    }
    const key = (name) => pathKey(join(skills, name));
    const wanted = new Map(folders(stage).map((name) => [key(name), name]));
    const names = new Map(folders(skills).map((name) => [key(name), name]));
    for (const [id, name] of new Map([...names, ...wanted])) {
      const marker = dirname(name) === '.' ? 'SKILL.md' : 'index.md';
      const path = safePath(skills, name);
      const before = readTarget(path, marker);
      if (before === false) {
        check(!wanted.has(id), 'Unmanaged folder: ' + path);
        continue;
      }
      const after = wanted.has(id) ? read(join(stage, name), marker) : null;
      check(after !== false, 'Missing generated skill tag: ' + name);
      change(path, before, after, marker);
    }
    if (temporary) {
      const path = safePath(base, 'AGENTS.md');
      const before = readTarget(path);
      const after = Buffer.from(block + '\n');
      check(
        !before || merge(before.toString(), block) === after.toString(),
        'Unmanaged temporary agent file: ' + path,
      );
      change(path, before, after);
    } else if (agent) {
      agent = resolve(agent);
      safePath(dirname(agent), agent);
      check(
        !inside(root, agent) && !inside(base, agent) && /\.md$/i.test(agent),
        'Specify an existing Markdown file outside the library and target',
      );
      const before = readTarget(agent);
      check(before, 'Missing agent file: ' + agent);
      change(agent, before, Buffer.from(merge(before.toString('utf8'), block)));
    }

    if (register) {
      const { path, before, targets } = config;
      targets[index < 0 ? targets.length : index] = { target: base, agent };
      change(path, before, json({ targets: validateTargets(targets, path) }));
    }
    if (!dryRun) apply(plan, io);
    return {
      warnings,
      temporary,
      id: [
        dryRun ? 'Preview only' : 'Applied',
        ...(temporary ? ['Temporary output: ' + base] : []),
        ...plan.map((x) => (x.after ? 'write ' : 'remove ') + x.path),
        plan.length + ' changes',
        ...(dryRun ? [block] : []),
      ].join('\n'),
    };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
