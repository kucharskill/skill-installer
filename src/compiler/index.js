import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
} from 'node:fs';
import { join, dirname, relative, posix, resolve } from 'node:path';
import { gitTarget } from '../download/location.js';
import { stringify } from 'yaml';
import { scan, validate } from '../library.js';
import { check } from '../metadata.js';
import { files, inside, replaceDir, hash, safePath } from '../files.js';
import { catalog, links } from './catalog.js';
import { contents, href, rewrite, slash } from './markdown.js';

function origin(item, p) {
  const { source, main } = item.meta;
  const path = main && posix.dirname(main);
  if (source && /^(github:|git:|git\+|https?:|npm:|composer:)/.test(source))
    return source + '|' + posix.normalize(posix.join(path || '.', p));
  return slash(resolve(source || item.dir, path || '.', p));
}

export function build(root, stage, { base, limit = 200 } = {}) {
  check(Number.isSafeInteger(limit) && limit >= 0, 'Invalid TOC threshold');
  const items = scan(root);
  check(items.length || (base && existsSync(root)), 'No skills in ' + root);
  const warnings = validate(items);
  const all = catalog(items);
  for (const item of all.values()) {
    if (!item.dir)
      warnings.push(
        'Generated category without a custom description: ' + item.id,
      );
    if (item.children.length)
      item.description += ' Also includes: ' + item.children.join(', ') + '.';
  }
  check(all.size || base, 'No enabled skills');
  const paths = new Map(),
    outputs = new Set(),
    entries = [];
  for (const item of all.values()) {
    const list = item.dir ? files(item.dir) : ['SKILL.md'];
    for (const p of list) {
      const main = p === 'SKILL.md';
      const out = main
        ? item.output
        : posix.join(
            posix.dirname(item.output),
            slash(p).replace(/(^|\/)SKILL\.md$/i, '$1index.md'),
          );
      check(!outputs.has(out.toLowerCase()), 'Output collision: ' + out);
      outputs.add(out.toLowerCase());
      if (item.dir) {
        paths.set(origin(item, slash(p)), out);
        let folder = posix.dirname(slash(p)),
          target = posix.dirname(out);
        while (true) {
          paths.set(origin(item, folder), target);
          if (folder === '.') break;
          folder = posix.dirname(folder);
          target = posix.dirname(target);
        }
      }
      entries.push({ item, p, main, out });
    }
  }
  for (const { item, p, main, out } of entries) {
    const dest = safePath(stage, out);
    mkdirSync(dirname(dest), { recursive: true });
    const src = item.dir && join(item.dir, p);
    if (!main && !/\.md$/i.test(p)) {
      copyFileSync(src, dest);
      continue;
    }
    let prefix = '';
    if (main) {
      const header = item.doc?.toJS() ?? {};
      const metadata = Object.fromEntries(
        Object.entries(header.metadata ?? {}).filter(
          ([k]) => !k.startsWith('skillhub-'),
        ),
      );
      Object.assign(header, {
        name: item.id,
        description: item.description,
        metadata: { ...metadata, 'skillhub-origin': 'skill-installer' },
      });
      prefix = '---\n' + stringify(header, { lineWidth: 0 }) + '---\n';
      if (base)
        prefix += 'Skill folder: ' + slash(join(base, dirname(out))) + '\n\n';
    }
    let original = main ? item.body : readFileSync(src, 'utf8');
    if (!main) {
      prefix =
        /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\n---[ \t]*(?:\r?\n|$)/.exec(
          original,
        )?.[0] ?? '';
      original = original.slice(prefix.length);
    }
    let body = rewrite(original, (url) => {
      const [, raw, suffix] = /^([^?#]*)(.*)$/.exec(url);
      let path;
      try {
        path = decodeURIComponent(raw);
      } catch {
        return;
      }
      const key = origin(
        item,
        posix.join(posix.dirname(slash(p)), slash(path)),
      );
      const target = paths.get(key.replace(/\/$/, '')) ?? paths.get(key);
      if (target)
        return href(out, target, base).replace(/>$/, () => suffix + '>');
      warnings.push(out + ': unresolved ' + url);
      const { source } = item.meta;
      const repo = source && gitTarget(source)?.repo;
      const revision =
        item.meta.hash?.replace(/^sha(?:1|256):/, '') ?? item.meta.revision;
      if (repo && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(revision)) {
        const part = key.slice(source.length + 1);
        if (!part.startsWith('..'))
          return (
            '<' +
            repo +
            '/blob/' +
            revision +
            '/' +
            part.split('/').map(encodeURIComponent).join('/') +
            suffix +
            '>'
          );
      }
      return null;
    });
    if (main) body += links(item, all, base);
    writeFileSync(dest, contents(body, prefix, out, base, limit));
  }
  return { all, warnings };
}

const marker = '.skill-installer.json';
function digest(dir) {
  return hash(
    JSON.stringify(
      files(dir, dir, true)
        .filter((p) => p !== marker)
        .map((p) => [p, hash(readFileSync(join(dir, p)))]),
    ),
  );
}
export function compile(root, dest, opts) {
  check(
    !inside(root, dest) && !inside(dest, root),
    'Output and library must be separate',
  );
  safePath(dest, '.');
  if (existsSync(dest) && readdirSync(dest).length) {
    const manifest = safePath(dest, marker);
    check(
      existsSync(manifest) &&
        JSON.parse(readFileSync(manifest, 'utf8')).digest === digest(dest),
      'Unmanaged or edited output: ' + dest,
    );
  }
  let result;
  replaceDir(
    dest,
    (stage) => {
      result = build(root, stage, opts);
      writeFileSync(
        join(stage, marker),
        JSON.stringify({ digest: digest(stage) }),
      );
    },
    true,
  );
  return {
    id: result.all.size + ' entries compiled to ' + dest,
    warnings: result.warnings,
  };
}
