import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../metadata.js';
export function git(source, ref, probe) {
  const url = source.replace(/^git\+|^git:/, '');
  check(
    /^https:\/\//.test(url) || existsSync(url),
    'Use Git over HTTPS or a local Git repository',
  );
  if (url.startsWith('https:')) {
    const u = new URL(url);
    check(
      !u.username && !u.password,
      'Use a public Git URL without credentials',
    );
  }
  const run = (args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.longpaths=true',
        '-c',
        'core.hooksPath=' +
          (process.platform === 'win32' ? 'NUL' : '/dev/null'),
        ...args,
      ],
      {
        encoding: 'utf8',
        timeout: 90000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim();
  const identity = (sha) => (sha.length === 40 ? 'sha1:' : 'sha256:') + sha;
  let remote;
  if (probe) {
    const refs = ref?.startsWith('refs/heads/')
      ? [ref]
      : ref?.startsWith('refs/tags/')
        ? [ref + '^{}', ref]
        : ref
          ? [
              'refs/heads/' + ref,
              'refs/tags/' + ref + '^{}',
              'refs/tags/' + ref,
            ]
          : ['HEAD'];
    const entries = new Map(
      run(['ls-remote', '--', url, ...refs])
        .split('\n')
        .map((line) => line.split('\t').reverse()),
    );
    remote = refs.map((name) => entries.get(name)).find(Boolean);
    check(remote, 'Missing Git ref: ' + (ref || 'HEAD'));
  }
  return {
    hash: remote && identity(remote),
    author: url.split('/').at(-2),
    fetch(dir) {
      const path = join(dir, 'repo');
      run([
        'clone',
        '--quiet',
        '--no-local',
        '--depth',
        '1',
        ...(ref ? ['--branch', ref] : []),
        '--',
        url,
        path,
      ]);
      return { path, hash: identity(run(['-C', path, 'rev-parse', 'HEAD'])) };
    },
  };
}
