import { githubPackage } from './github.js';
import { startWork, finishWork } from '../work.js';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { location, gitTarget } from './location.js';
import { resolve, join, dirname } from 'node:path';
import { git } from './git.js';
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

async function prepare(source, probe) {
  const target = gitTarget(source);
  if (target) return git(target.url, target.ref, probe);
  const json = async (url) => JSON.parse(await request(url));
  const registered = /^(composer|npm):/.test(source);
  const pkg = registered
    ? await registry(source, json)
    : ((await githubPackage(source, json)) ?? { url: source });
  let data;
  if (!/^https?:/.test(pkg.url)) {
    check(pkg.url === source, 'Expected HTTP(S) download');
    const path = safePath(resolve(source), '.');
    if (statSync(path).isDirectory()) return { path };
    data = readFileSync(path);
  }
  const id = pkg.integrity || pkg.reference || pkg.digest;
  if (!id) data ??= await request(pkg.url);
  return {
    author: pkg.author,
    hash: id || 'sha256:' + hash(data),
    async fetch(dir) {
      const bytes = data ?? (await request(pkg.url));
      if (pkg.integrity)
        check(ssri.checkData(bytes, pkg.integrity), 'npm integrity mismatch');
      if (pkg.digest)
        check('sha256:' + hash(bytes) === pkg.digest, 'GitHub digest mismatch');
      if (/\/SKILL\.md$/i.test(pkg.url))
        writeFileSync(join(dir, 'SKILL.md'), bytes);
      else await unpack(bytes, dir);
      const top = readdirSync(dir, { withFileTypes: true });
      const strip =
        (registered || pkg.strip) && top.length === 1 && top[0].isDirectory();
      return { path: strip ? join(dir, top[0].name) : dir };
    },
  };
}

export async function withSources(root, fn) {
  let work;
  const cache = new Map();
  try {
    return await fn(async (input, opts = {}) => {
      const { source, main } = location(input, opts);
      if (!cache.has(source)) cache.set(source, prepare(source, !!opts.hash));
      const d = await cache.get(source);
      if (d.hash && d.hash === opts.hash)
        return { changed: false, hash: d.hash };
      if (d.fetch) {
        work ??= startWork(root, 'download');
        d.result ??= Promise.resolve().then(() =>
          d.fetch(mkdtempSync(join(work, 'item-'))),
        );
        Object.assign(d, await d.result);
      }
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
      const id = d.hash ?? 'sha256:' + treeHash(path);
      if (id === opts.hash) return { changed: false, hash: id };
      const { ref, ...tags } = opts;
      const author =
        opts.author || d.author?.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      check(author, 'Specify --author <slug>');
      return {
        changed: true,
        path,
        hash: id,
        options: { ...tags, source, main, author, hash: id },
      };
    });
  } finally {
    if (work) finishWork(work);
  }
}
