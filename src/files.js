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

export function treeHash(dir) {
  return hash(
    JSON.stringify(
      files(dir).map((p) => [
        p.split(sep).join('/'),
        hash(readFileSync(join(dir, p))),
      ]),
    ),
  );
}

export function replaceDir(dest, build, replace = false) {
  safePath(dirname(dest), dest);
  mkdirSync(dirname(dest), { recursive: true });
  const stage = mkdtempSync(join(dirname(dest), '.stage-'));
  const backup = join(dirname(dest), '.previous-' + randomUUID());
  try {
    build(stage);
    if (existsSync(dest)) {
      check(
        replace && lstatSync(dest).isDirectory(),
        'Already exists: ' + dest,
      );
      renameSync(dest, backup);
    }
    try {
      renameSync(stage, dest);
    } catch (error) {
      if (existsSync(backup)) renameSync(backup, dest);
      throw error;
    }
    if (existsSync(backup)) rmSync(backup, { recursive: true });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
