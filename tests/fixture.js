import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function fixture(t) {
  const base = fileURLToPath(new URL('../.tmp/', import.meta.url));
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'test ł '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const key of ['TEMP', 'TMP', 'TMPDIR']) {
    const previous = process.env[key];
    process.env[key] = dir;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const root = join(dir, 'skills');
  const bin = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  function run(...args) {
    const r = spawnSync(process.execPath, [bin, ...args], {
      cwd: dir,
      env: {
        ...process.env,
        SKILL_INSTALLER_HOME: dir,
        TEMP: dir,
        TMP: dir,
        TMPDIR: dir,
        HOME: dir,
        USERPROFILE: dir,
      },
      encoding: 'utf8',
    });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  }
  return { root, dir, run };
}
