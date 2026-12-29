import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import ssri from 'ssri';
import { unpack } from './archive.js';
import { registry } from './registry.js';
import { check } from '../metadata.js';
import { safePath, treeHash, hash } from '../files.js';

function urlOf(address) {
  const u = new URL(address);
  check(
    ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password,
    'Use a public HTTP(S) URL without credentials',
  );
  return u;
}
async function request(address, limit = 128 * 1024 * 1024) {
  const res = await fetch(urlOf(address), {
    signal: AbortSignal.timeout(60000),
  });
  check(res.ok, 'HTTP ' + res.status + ' from ' + new URL(address).hostname);
  const chunks = [];
  let size = 0;
  for await (const part of res.body) {
    check((size += part.length) <= limit, 'Download too large');
    chunks.push(part);
  }
  return {
    data: Buffer.concat(chunks),
    revision: res.headers.get('etag') || res.headers.get('last-modified'),
  };
}

function git(source, dir, ref) {
  const url = source.replace(/^git\+|^git:/, '');
  check(
    /^https:\/\//.test(url) || existsSync(url),
    'Use Git over HTTPS or a local Git repository',
  );
  if (url.startsWith('https:')) urlOf(url);
  const run = (args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.hooksPath=' + join(dir, 'no-hooks'),
        ...args,
      ],
      {
        encoding: 'utf8',
        timeout: 90000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim();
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
  const revision = run(['-C', path, 'rev-parse', 'HEAD']);
  return {
    path,
    revision,
    author: url.split('/').at(-2),
    sha256: treeHash(path),
  };
}

async function download(source, dir, ref) {
  if (/^github:/.test(source)) {
    const repo = source.slice(7).replace(/\.git$/, '');
    check(/^[\w.-]+\/[\w.-]+$/.test(repo), 'Expected github:owner/repository');
    return git('https://github.com/' + repo + '.git', dir, ref);
  }
  if (/^(git:|git\+https:)|^https:\/\/.*\.git$/.test(source))
    return git(source, dir, ref);
  let pkg = { url: source };
  if (/^(composer|npm):/.test(source))
    pkg = await registry(source, async (url) =>
      JSON.parse((await request(url)).data),
    );
  let data, revision;
  if (/^https?:/.test(pkg.url)) {
    ({ data, revision } = await request(pkg.url));
  } else {
    const path = safePath(resolve(source), '.');
    if (statSync(path).isDirectory()) return { path, sha256: treeHash(path) };
    data = readFileSync(path);
  }
  const sha256 = hash(data);
  if (pkg.integrity)
    check(ssri.checkData(data, pkg.integrity), 'npm integrity mismatch');
  if (/\/SKILL\.md$/i.test(pkg.url)) writeFileSync(join(dir, 'SKILL.md'), data);
  else await unpack(data, dir);
  const top = readdirSync(dir, { withFileTypes: true });
  const path =
    top.length === 1 && top[0].isDirectory() ? join(dir, top[0].name) : dir;
  return {
    path,
    sha256,
    version: pkg.version,
    revision: pkg.revision || revision || sha256,
    author: pkg.author,
  };
}

export async function withSources(root, fn) {
  const temp = safePath(dirname(root), '.tmp');
  mkdirSync(temp, { recursive: true });
  const work = mkdtempSync(join(temp, 'skill-download-'));
  const cache = new Map();
  try {
    return await fn(async (input, opts) => {
      let source = input.replace(/^npx:/, 'npm:');
      if (!/^(github:|git:|git\+https:|https?:|npm:|composer:)/.test(source)) {
        source = resolve(source);
        if (basename(source) === 'SKILL.md') source = dirname(source);
      }
      if (/^https?:|^git\+https:|^git:https:/.test(source))
        check(
          !/[?#]/.test(source),
          'Use a stable source URL without query or fragment',
        );
      if (source.startsWith('git:') && !source.startsWith('git:https:'))
        source = 'git:' + resolve(source.slice(4));
      if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(source))
        source = 'github:' + source.slice(19).replace(/\/$/, '');
      if (source.startsWith('github:'))
        source = source.toLowerCase().replace(/\.git$/, '');
      const github =
        /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(tree|blob)\/([^/]+)\/?(.*)$/.exec(
          source,
        );
      if (github) {
        source = 'github:' + github[1].toLowerCase();
        opts = {
          ...opts,
          ref: opts.ref || github[3],
          path:
            opts.path ||
            decodeURIComponent(github[4]).replace(/(^|\/)SKILL\.md$/, ''),
        };
      }
      const key = JSON.stringify([source, opts.ref]);
      if (!cache.has(key))
        cache.set(
          key,
          download(source, mkdtempSync(join(work, 'item-')), opts.ref),
        );
      const d = await cache.get(key);
      const sub = opts.path || '.';
      const path = safePath(d.path, sub);
      const author =
        opts.author || d.author?.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      check(author, 'Specify --author <slug>');
      return {
        path,
        options: {
          ...opts,
          source,
          path: sub,
          author,
          sha256: d.sha256,
          revision: d.revision,
          version: d.version,
        },
      };
    });
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
