import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname, posix, resolve } from 'node:path';
import { origin, commitKey, resolveResource } from '../download/resource.js';
import { stringify } from 'yaml';
import { scan, validate } from '../library.js';
import { check } from '../metadata.js';
import { files, safePath } from '../files.js';
import { catalog, links, nativeDescription } from './catalog.js';
import {
  documentIndex,
  lineCount,
  fragment,
  implicitAnchor,
} from './document.js';
import { contents, href, rewrite, slash } from './markdown.js';

export function build(root, stage, { base, items = scan(root) } = {}) {
  const warnings = validate(items, false);
  const all = catalog(items);
  const discoverable = new Set(
    [...all.values()].flatMap((x) => [
      ...x.children,
      ...x.related,
      ...(x.members ?? []).map((s) => s.id),
    ]),
  );
  for (const item of all.values()) {
    if (!item.visible && !discoverable.has(item.id))
      warnings.push(
        'Hidden skill without a category, parent or related entry: ' + item.id,
      );
    if (!item.dir)
      warnings.push(
        'Generated category without a custom description: ' + item.id,
      );
  }

  const paths = new Map(),
    aliases = new Map(),
    skillNames = new Map(),
    outputs = new Set(),
    entries = [];
  for (const item of all.values()) {
    for (const name of new Set([item.meta.name, item.name, item.id])) {
      if (name) skillNames.set(name, skillNames.has(name) ? null : item);
    }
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
        function register(part, dest) {
          const key = origin(item, part);
          paths.set(key, dest);
          paths.set(slash(resolve(item.dir, part)), dest);
          const alias = commitKey(item, key);
          if (alias)
            aliases.set(
              alias,
              aliases.has(alias) && aliases.get(alias) !== dest ? null : dest,
            );
        }
        register(slash(p), out);
        let folder = posix.dirname(slash(p)),
          target = posix.dirname(out);
        while (true) {
          register(folder, target);
          if (folder === '.') break;
          folder = posix.dirname(folder);
          target = posix.dirname(target);
        }
      }
      entries.push({ item, p, main, out });
    }
  }
  const targets = new Map(),
    references = [];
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
        description: nativeDescription(item, all),
        metadata: { ...metadata, 'skillhub-origin': 'skill-installer' },
      });
      prefix = '---\n' + stringify(header, { lineWidth: 0 }) + '---\n';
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
    const existing = new Set();
    function localLink(target, suffix = '') {
      if (target !== out && suffix.includes('#') && /\.md$/i.test(target))
        references.push({
          from: out,
          target,
          id: fragment(suffix.slice(suffix.indexOf('#') + 1)),
        });
      return href(target, base).replace(/>$/, () => suffix + '>');
    }
    const sourceDoc = documentIndex(original);
    let body = rewrite(sourceDoc, (url, image) => {
      const skill = /^skill:\/\/skillhub\/([^/]+)\/SKILL\.md(#.*)?$/.exec(url);
      if (skill) {
        const linked = skillNames.get(skill[1]);
        if (linked) {
          existing.add(linked.output);
          return localLink(linked.output, skill[2] === '#toc' ? '' : skill[2]);
        }
        return null;
      }
      if (url.startsWith('skill:')) return null;
      const [, raw, suffix] = /^([^?#]*)(.*)$/.exec(url);
      let path;
      try {
        path = decodeURIComponent(raw);
      } catch {
        return null;
      }
      const key = origin(
        item,
        posix.join(posix.dirname(slash(p)), slash(path)),
      );
      const target =
        paths.get(key.replace(/\/$/, '')) ??
        paths.get(key) ??
        aliases.get(commitKey(item, key)) ??
        (item.meta.source && !path.startsWith('../')
          ? paths.get(origin(item, slash(path), true))
          : undefined) ??
        (item.dir && paths.get(slash(resolve(item.dir, dirname(p), path))));
      if (target) return localLink(target, suffix);

      return resolveResource(item.meta, p, path, suffix, image);
    });
    const authorLines = lineCount(body);
    if (main) body += links(item, all, base, existing);
    const doc = body === original ? sourceDoc : documentIndex(body);
    targets.set(out, doc.anchors);
    writeFileSync(
      dest,
      contents(
        doc,
        prefix,
        out,
        base,
        200,
        (msg) => warnings.push(msg),
        authorLines,
      ),
    );
  }
  for (const { from, target, id } of references)
    if (
      id &&
      !implicitAnchor(id) &&
      targets.has(target) &&
      !targets.get(target).has(id)
    )
      warnings.push(from + ': unknown anchor ' + target + '#' + id);
  return { all, warnings: [...new Set(warnings)] };
}
