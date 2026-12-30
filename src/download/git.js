import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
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
    fetch(dir, main) {
      const path = join(dir, 'repo');
      const partial =
        main !== 'SKILL.md' && /^https:\/\/(?:github|gitlab)\.com\//i.test(url);
      run([
        'clone',
        '--quiet',
        '--no-local',
        '--depth',
        '1',
        ...(partial ? ['--filter=blob:none', '--no-checkout'] : []),
        ...(ref ? ['--branch', ref] : []),
        '--',
        url,
        path,
      ]);
      const repo = {
        path,
        hash: identity(run(['-C', path, 'rev-parse', 'HEAD'])),
      };
      if (partial) {
        const selected = new Set();
        const sparse = (...args) =>
          run(['-C', path, 'sparse-checkout', ...args]);
        repo.select = (file) => {
          const folder = posix.dirname(file);
          if (selected.has('.') || selected.has(folder)) return;
          if (folder === '.') sparse('disable');
          else {
            // Non-cone mode excludes unrelated files in ancestor directories.
            const pattern = '/' + folder.replace(/[*?\[]/g, '\\$&') + '/';
            if (selected.size) sparse('add', '--', pattern);
            else {
              sparse('set', '--no-cone', '--', pattern);
              run(['-C', path, 'checkout', '--quiet', 'HEAD']);
            }
          }
          selected.add(folder);
        };
      }
      return repo;
    },
  };
}
