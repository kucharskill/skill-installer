import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';
import { safePath } from './files.js';
import { temporaryOutput } from './home.js';

function directory(root, preview) {
  return safePath(temporaryOutput(root, preview), 'logs');
}

export function logStatus(root) {
  const dir = directory(root, true);
  let latest;
  try {
    latest = readdirSync(dir, { withFileTypes: true })
      .filter(
        (f) => f.isFile() && /^update-\d{8}-\d{6}(-\d+)?\.log$/.test(f.name),
      )
      .map((f) => f.name)
      .sort((a, b) =>
        a.slice(0, -4).localeCompare(b.slice(0, -4), 'en', { numeric: true }),
      )
      .at(-1);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return (
    'Logs (current TEMP): ' +
    dir +
    (latest ? '\nLatest log: ' + join(dir, latest) : '')
  );
}

export function startLog(root) {
  const dir = directory(root, false);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  const stamp = local
    .toISOString()
    .slice(0, 19)
    .replace(/[-:]/g, '')
    .replace('T', '-');
  let fd;
  for (let n = 0; ; n++) {
    const file = join(dir, 'update-' + stamp + (n ? '-' + n : '') + '.log');
    try {
      fd = openSync(file, 'wx', 0o600);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  function write(text) {
    try {
      writeFileSync(fd, text + '\n');
    } catch (error) {
      Object.assign(console, original);
      original.error('Could not write update log: ' + error.message);
    }
  }
  for (const [key, print] of Object.entries(original)) {
    console[key] = (...args) => {
      print(...args);
      write(format(...args));
    };
  }
  return (code) => {
    Object.assign(console, original);
    write('Exit code: ' + code);
    closeSync(fd);
  };
}
