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
import { location, gitTarget } from './location.js';
import { resolve, join, dirname } from 'node:path';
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
  return Buffer.concat(chunks);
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
    hash: (revision.length === 40 ? 'sha1:' : 'sha256:') + revision,
    author: url.split('/').at(-2),
  };
}

async function download(source, dir) {
  const target = gitTarget(source);
  if (target) return git(target.url, dir, target.ref);
  let pkg = { url: source };
  if (/^(composer|npm):/.test(source))
    pkg = await registry(source, async (url) => JSON.parse(await request(url)));
  let data;
  if (/^https?:/.test(pkg.url)) {
    data = await request(pkg.url);
  } else {
    const path = safePath(resolve(source), '.');
    if (statSync(path).isDirectory()) return { path, local: true };
    data = readFileSync(path);
  }

  if (pkg.integrity)
    check(ssri.checkData(data, pkg.integrity), 'npm integrity mismatch');
  if (/\/SKILL\.md$/i.test(pkg.url)) writeFileSync(join(dir, 'SKILL.md'), data);
  else await unpack(data, dir);
  const top = readdirSync(dir, { withFileTypes: true });
  const path =
    pkg.author && top.length === 1 && top[0].isDirectory()
      ? join(dir, top[0].name)
      : dir;
  return {
    path,
    hash: pkg.integrity || pkg.reference || 'sha256:' + hash(data),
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
      const { source, main } = location(input, opts);
      if (!cache.has(source))
        cache.set(source, download(source, mkdtempSync(join(work, 'item-'))));
      const d = await cache.get(source);
      const file = safePath(d.path, main);
      check(
        statSync(file, { throwIfNoEntry: false })?.isFile(),
        'Missing ' +
          main +
          ' in ' +
          source +
          '. Use --main with the full relative path to SKILL.md.',
      );
      const path = dirname(file);
      const { ref, path: oldPath, revision, version, sha256, ...tags } = opts;
      const author =
        opts.author || d.author?.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      check(author, 'Specify --author <slug>');
      return {
        path,
        options: {
          ...tags,
          source,
          main,
          author,
          hash: d.local ? 'sha256:' + treeHash(path) : d.hash,
        },
      };
    });
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
