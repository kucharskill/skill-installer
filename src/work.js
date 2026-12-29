import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { temporaryOutput } from './home.js';
import { safePath } from './files.js';

function workspace(root, create) {
  const parent = safePath(temporaryOutput(root, !create), 'work');
  if (create) mkdirSync(parent, { recursive: true, mode: 0o700 });
  return parent;
}

export function startWork(root, kind) {
  return mkdtempSync(
    join(workspace(root, true), kind + '-' + process.pid + '-'),
  );
}

export function finishWork(path) {
  try {
    rmSync(safePath(path, '.'), {
      recursive: true,
      force: true,
      maxRetries: 3,
    });
  } catch (error) {
    console.warn('Could not clean up ' + path + ': ' + error.message);
  }
}

export function cleanOrphans(root) {
  const parent = workspace(root, false);
  if (!existsSync(parent)) return;
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    const match = /^(?:download|build)-([1-9]\d{0,9})-[a-zA-Z0-9]{6}$/.exec(
      entry.name,
    );
    if (!match || !entry.isDirectory()) continue;
    try {
      process.kill(Number(match[1]), 0);
    } catch (error) {
      // Only a missing process proves that this operation has ended.
      if (error.code !== 'ESRCH') continue;
      finishWork(join(parent, entry.name));
    }
  }
}
