import { homedir } from 'node:os';
import { dirname, isAbsolute, parse, resolve } from 'node:path';
import { check } from './metadata.js';
import { safePath } from './files.js';

const absolute = (path) =>
  typeof path === 'string' &&
  isAbsolute(path) &&
  (process.platform !== 'win32' || parse(path).root.length > 1);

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
  return resolve(
    configured || resolve(homedir(), '.skill-installer'),
    'skills',
  );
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
