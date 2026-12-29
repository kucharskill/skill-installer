import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, parse, resolve } from 'node:path';
import { check } from './metadata.js';
import { realpathSync, lstatSync, mkdirSync } from 'node:fs';
import { hash, safePath } from './files.js';

const absolute = (path) =>
  typeof path === 'string' &&
  isAbsolute(path) &&
  (process.platform !== 'win32' || parse(path).root.length > 1);

const defaultHome = () => resolve(homedir(), '.skill-installer');

export function temporaryOutput(root, dryRun) {
  const key = pathKey(dirname(root));
  const name =
    key === pathKey(defaultHome()) ? 'default' : hash(key).slice(0, 16);
  const temp = realpathSync.native(tmpdir());
  const uid = process.getuid?.();
  const parent = safePath(
    temp,
    uid === undefined ? 'skill-installer' : 'skill-installer-' + uid,
  );
  const output = safePath(parent, name);
  if (uid !== undefined)
    for (const dir of [parent, output]) {
      if (!dryRun) mkdirSync(dir, { recursive: true, mode: 0o700 });
      const stat = lstatSync(dir, { throwIfNoEntry: false });
      if (stat)
        check(
          stat.isDirectory() && stat.uid === uid && !(stat.mode & 0o077),
          'Expected a private temporary directory: ' + dir,
        );
    }
  return output;
}
export function libraryRoot(home) {
  if (home !== undefined) {
    check(home.trim(), 'Expected a non-empty --home directory');
    return resolve(home, 'skills');
  }
  const configured = process.env.SKILL_INSTALLER_HOME?.trim();
  check(
    !configured || absolute(configured),
    'Set SKILL_INSTALLER_HOME to an absolute directory or use --home.',
  );
  return resolve(configured || defaultHome(), 'skills');
}

export const pathKey = (path) =>
  process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
export function validateTargets(targets, path) {
  const dirs = new Set(),
    agents = new Set();
  for (const entry of targets) {
    check(
      absolute(entry?.target) &&
        (entry.agent === undefined || absolute(entry.agent)) &&
        Object.keys(entry).every((k) => k === 'target' || k === 'agent'),
      'Expected absolute target and optional agent paths in ' + path,
    );
    for (const [value, seen, key] of [
      [entry.target, dirs, 'target'],
      [entry.agent, agents, 'agent'],
    ]) {
      if (!value) continue;
      const id = pathKey(value);
      check(!seen.has(id), 'Duplicate ' + key + ' in ' + path);
      seen.add(id);
    }
  }
  return targets;
}
export function readConfig(root, read) {
  const path = safePath(dirname(root), 'config.json');
  const before = read(path);
  if (!before) return { path, before, targets: [] };
  let config;
  try {
    config = JSON.parse(before.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw Error('Invalid JSON in ' + path);
  }
  check(
    Array.isArray(config?.targets) && Object.keys(config).length === 1,
    'Expected { "targets": [...] } in ' + path,
  );
  return { path, before, targets: validateTargets(config.targets, path) };
}
