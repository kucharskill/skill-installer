import {
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  readFileSync,
} from 'node:fs';
import { join, relative, isAbsolute, dirname, resolve, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { check } from './metadata.js';

export const hash = (data) => createHash('sha256').update(data).digest('hex');
export function inside(root, file) {
  const rel = relative(root, file);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

export function safePath(root, path) {
  const dest = resolve(root, path);
  check(inside(root, dest), 'Path outside source: ' + path);
  for (let p = dest; ; p = dirname(p)) {
    check(
      !lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink(),
      'Unsupported symbolic link: ' + p,
    );
    if (p === dirname(p)) break;
  }
  return dest;
}

export function files(root, dir = root, all = false) {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      if (!all && (name === '.git' || name === 'node_modules')) return [];
      const file = join(dir, name);
      const stat = lstatSync(file);
      if (stat.isDirectory()) return files(root, file, all);
      check(stat.isFile(), 'Unsupported link or special file: ' + file);
      return [relative(root, file)];
    });
}

export function inventory(
  dir,
  { all = false, skip, load = readFileSync } = {},
) {
  return files(dir, dir, all)
    .filter((p) => p !== skip)
    .map((p) => [p.split(sep).join('/'), hash(load(join(dir, p)))]);
}
export const treeHash = (dir) => hash(JSON.stringify(inventory(dir)));

export function move(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (
        process.platform !== 'win32' ||
        !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) ||
        attempt >= 4
      )
        throw error;
      Atomics.wait(
        new Int32Array(new SharedArrayBuffer(4)),
        0,
        0,
        25 * 2 ** attempt,
      );
    }
  }
}

export function replaceDir(dest, build, replace = false) {
  safePath(dirname(dest), dest);
  mkdirSync(dirname(dest), { recursive: true });
  const stage = build ? mkdtempSync(join(dirname(dest), '.stage-')) : null;
  const backup = join(dirname(dest), '.previous-' + randomUUID());
  try {
    if (stage) build(stage);
    if (existsSync(dest)) {
      check(
        replace && lstatSync(dest).isDirectory(),
        'Already exists: ' + dest,
      );
      move(dest, backup);
    }
    try {
      if (stage) move(stage, dest);
    } catch (error) {
      if (existsSync(backup)) move(backup, dest);
      throw error;
    }
    if (existsSync(backup)) {
      try {
        rmSync(backup, { recursive: true, maxRetries: 3 });
      } catch (error) {
        console.warn('Could not clean up ' + backup + ': ' + error.message);
      }
    }
  } finally {
    if (stage) rmSync(stage, { recursive: true, force: true });
  }
}
