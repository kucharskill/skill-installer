import {
  existsSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  lstatSync,
} from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import atomic from 'write-file-atomic';
import { files, hash, inside, safePath } from '../files.js';
import { check } from '../metadata.js';
import { build } from '../compiler/index.js';
import { slash } from '../compiler/markdown.js';
import { section, merge } from './agents.js';

function read(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  check(stat.isFile(), 'Expected regular file: ' + path);
  return readFileSync(path);
}
function save(path, data) {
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
      const { path, before, after } = entry;
      const current = readCurrent(path);
      check(
        current === null ? before === null : before?.equals(current),
        'Concurrent edit: ' + path,
      );
      write(path, after);
      undo.unshift(entry);
    }
  } catch (error) {
    const failures = [];
    for (const { path, before } of undo) {
      try {
        write(path, before);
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
export function refresh(root, dryRun = false) {
  const registry = safePath(
    dirname(root),
    '.' + basename(root) + '.skill-targets.json',
  );
  if (!existsSync(registry)) return [];
  const errors = [];
  const results = JSON.parse(read(registry)).map(({ target, agent }) => {
    try {
      const manifest = read(safePath(target, '.skill-installer-manifest.json'));
      check(
        manifest &&
          JSON.parse(manifest).library === root &&
          JSON.parse(manifest).agent === agent,
        'Target registration mismatch: ' + target,
      );
      return install(root, target, { agent, dryRun });
    } catch (error) {
      errors.push(target + ': ' + error.message);
    }
  });
  check(!errors.length, errors.join('\n'));
  return results;
}
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
export function install(
  root,
  target,
  { agent, dryRun, register, limit = 200 } = {},
  io = {},
) {
  const readTarget = io.readCurrent ?? read;
  const base = resolve(target);
  safePath(base, '.');
  check(
    !inside(root, base) && !inside(base, root),
    'Target and library must be separate',
  );
  const temp = safePath(dirname(root), '.tmp');
  mkdirSync(temp, { recursive: true });
  const stage = mkdtempSync(join(temp, 'skill-preview-'));
  try {
    const { all, warnings } = build(root, stage, { base, limit });
    const manifest = safePath(base, '.skill-installer-manifest.json');
    const old = readTarget(manifest);
    check(
      all.size || (old && existsSync(join(root, '.removed'))),
      'Refusing to sync an empty library',
    );
    const previous = old ? JSON.parse(old) : { library: root, files: {} };
    check(previous.library === root, 'Target belongs to another library');
    if (previous.agent) {
      check(
        !agent || resolve(agent) === previous.agent,
        'Agent file differs from previous target',
      );
      agent = previous.agent;
    }
    const next = {
      library: root,
      agent: agent ? resolve(agent) : undefined,
      files: {},
    };
    const plan = [];
    function change(path, before, after) {
      if (before === null ? after !== null : !after?.equals(before))
        plan.push({ path, before, after });
    }
    const wanted = new Set(files(stage).map(slash));
    for (const name of new Set([...wanted, ...Object.keys(previous.files)])) {
      check(
        /^(?:_assets\/)?[a-z0-9-]+-by-[a-z0-9-]+\/.+/.test(name) &&
          !name.split('/').some((s) => !s || s === '.' || s === '..') &&
          !/[\\:]/.test(name),
        'Invalid manifest path',
      );
      const path = safePath(base, name);
      const before = readTarget(path);
      if (before)
        check(
          previous.files[name] === hash(before),
          'Unmanaged or edited file: ' +
            path +
            '. Preserve local edits and move the conflicting file aside before retrying',
        );
      const after = wanted.has(name) ? readFileSync(join(stage, name)) : null;
      if (after) next.files[name] = hash(after);
      change(path, before, after);
    }
    const block = section(all, base);
    if (agent) {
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
    change(manifest, old, json(next));
    if (register) {
      const path = safePath(
        dirname(root),
        '.' + basename(root) + '.skill-targets.json',
      );
      const before = readTarget(path);
      const registry = before ? JSON.parse(before) : [];
      change(
        path,
        before,
        json([
          ...registry.filter((x) => x.target !== base),
          { target: base, agent },
        ]),
      );
    }
    if (!dryRun) apply(plan, io);
    return {
      warnings,
      id: [
        dryRun ? 'Preview only' : 'Applied',
        ...plan.map((x) => (x.after ? 'write ' : 'remove ') + x.path),
        plan.length + ' changes',
        ...(dryRun ? [block] : []),
      ].join('\n'),
    };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
