import {
  existsSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  lstatSync,
} from 'node:fs';
import { readConfig, validateTargets, pathKey } from '../home.js';
import { join, resolve, dirname } from 'node:path';
import atomic from 'write-file-atomic';
import { scan } from '../library.js';
import { files, inventory, hash, inside, safePath } from '../files.js';
import { check } from '../metadata.js';
import { build } from '../compiler/index.js';

import { section, merge } from './agents.js';

const manifestName = '.skill-installer-manifest.json';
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
const same = (a, b) => a === b || (a !== null && b !== null && a.equals(b));
export function apply(plan, { readCurrent = read, write = save } = {}) {
  const undo = [];
  try {
    for (const entry of plan) {
      const { path, before, after } = entry;
      const current = readCurrent(path);
      check(same(current, before), 'Concurrent edit: ' + path);
      write(path, after);
      undo.unshift(entry);
    }
  } catch (error) {
    const failures = [];
    for (const { path, before, after } of undo) {
      try {
        const current = readCurrent(path);
        check(same(current, after), 'Concurrent edit during rollback: ' + path);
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
export function refresh(root, { dryRun = false, automatic = false } = {}) {
  const { targets } = readConfig(root, read);
  if (!targets.length) return [];
  const errors = [];
  const items = scan(root);
  const results = targets.map(({ target, agent }) => {
    try {
      return publish(root, target, {
        agent,
        dryRun,
        items,
        automatic,
        configured: true,
      });
    } catch (error) {
      errors.push(target + ': ' + error.message);
    }
  });
  check(!errors.length, errors.join('\n'));
  return results;
}
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
export function compile(root, target, { limit } = {}) {
  return publish(root, target, { portable: true, limit });
}
export function install(root, target, options = {}, io) {
  return publish(root, target, { ...options, portable: false }, io);
}
function publish(
  root,
  target,
  {
    agent,
    dryRun,
    register,
    limit = 200,
    portable,
    items,
    automatic,
    configured,
  } = {},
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
    const { all, warnings } = build(root, stage, {
      base: portable ? undefined : base,
      limit,
      items,
    });
    const marker = manifestName;
    const manifest = safePath(base, marker);
    const old = readTarget(manifest);
    check(
      all.size || (old && existsSync(join(root, '.removed'))),
      'Refusing to sync an empty library',
    );
    const owner = portable ? { portable: true } : { library: root };
    const previous = old ? JSON.parse(old) : { ...owner, files: {} };
    check(
      portable
        ? previous.portable === true
        : typeof previous.library === 'string' &&
            pathKey(previous.library) === pathKey(root),
      'Target belongs to another library or mode',
    );
    if (automatic && (!old || (agent && !previous.agent)))
      return {
        id:
          'Pending target ' +
          base +
          '. Preview with sync --dry-run, then run sync.',
        warnings: [],
      };
    const known = { ...previous.files, ...previous.pending };
    if (portable && existsSync(base)) {
      for (const name of files(base, base, true))
        check(
          name === marker || Object.hasOwn(known, name.replaceAll('\\', '/')),
          'Unmanaged or edited output: ' + name,
        );
    }
    check(
      !portable || !previous.agent,
      'Portable manifest cannot specify an agent',
    );
    if (configured && previous.agent && !agent)
      throw Error(
        'Registered agent path missing from config.json for ' +
          base +
          '. Restore ' +
          previous.agent,
      );
    if (previous.agent) {
      check(
        !agent || pathKey(agent) === pathKey(previous.agent),
        'Agent file differs from previous target',
      );
      agent = previous.agent;
    }
    const next = {
      ...owner,
      agent: agent ? resolve(agent) : undefined,
      files: {},
    };
    const plan = [];
    function change(path, before, after) {
      if (!same(before, after)) plan.push({ path, before, after });
    }
    const payload = new Map();
    next.files = Object.fromEntries(
      inventory(stage, {
        load: (path) => {
          const data = readFileSync(path);
          payload.set(path, data);
          return data;
        },
      }),
    );
    const actual = {};
    const wanted = Object.keys(next.files);
    for (const name of new Set([...wanted, ...Object.keys(known)])) {
      check(
        /^(?:_assets\/)?[a-z0-9-]+-by-[a-z0-9-]+\/.+/.test(name) &&
          !name.split('/').some((s) => !s || s === '.' || s === '..') &&
          !/[\\:]/.test(name),
        'Invalid manifest path',
      );
      const path = safePath(base, name);
      const before = readTarget(path);
      if (before) {
        const digest = (actual[name] = hash(before));
        check(
          previous.files[name] === digest ||
            previous.pending?.[name] === digest,
          (portable
            ? 'Unmanaged or edited output: '
            : 'Unmanaged or edited file: ') +
            path +
            '. Preserve local edits and move the conflicting file aside before retrying',
        );
      }
      const after = payload.get(join(stage, name)) ?? null;
      change(path, before, after);
    }
    const block = agent || dryRun ? section(all, base) : '';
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

    if (register) {
      const { path, before, targets } = config;
      targets[index < 0 ? targets.length : index] = { target: base, agent };
      change(path, before, json({ targets: validateTargets(targets, path) }));
    }
    const output = json(next);
    const operations = [...plan];
    if (operations.length) {
      const pending = json({ ...next, files: actual, pending: next.files });
      operations.unshift({ path: manifest, before: old, after: pending });
      operations.push({ path: manifest, before: pending, after: output });
    }
    if (!old?.equals(output)) {
      const entry = { path: manifest, before: old, after: output };
      if (!operations.length) operations.push(entry);
      plan.push(entry);
    }
    if (!dryRun) apply(operations, io);
    if (portable)
      return {
        warnings,
        id:
          all.size +
          ' entries compiled to ' +
          base +
          ' (' +
          plan.length +
          ' changes)',
      };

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
