import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

mkdirSync('bin', { recursive: true });
const windows = process.platform === 'win32';
const flags = windows
  ? ['--target', 'x86_64-pc-windows-msvc', '-C', 'link-arg=/Brepro']
  : [
      '--target',
      'x86_64-pc-windows-gnu',
      '-C',
      'link-arg=-Wl,--no-insert-timestamp',
    ];
const args = [
  '--edition=2021',
  '-C',
  'opt-level=z',
  '-C',
  'panic=abort',
  '-C',
  'strip=symbols',
  ...flags,
  'updater/main.rs',
  '-o',
  'bin/skill-installer-updater.exe',
];
if (windows)
  execFileSync(process.env.ComSpec, ['/d', '/c', 'rustc', ...args], {
    stdio: 'inherit',
  });
else execFileSync('rustc', args, { stdio: 'inherit' });
