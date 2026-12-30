import { posix, resolve } from 'node:path';
import { gitTarget } from './location.js';

const slash = (path) => path.replaceAll('\\', '/');
const remote = /^(?:git:|git\+|https?:|npm:|composer:)/;
const archive =
  /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/archive\/.+\.(?:zip|tar\.gz)$/;
const outside = (path) => path === '..' || path.startsWith('../');

export function origin(item, part, fromRoot = false) {
  const { source, main } = item.meta;
  const base = fromRoot || !main ? '.' : posix.dirname(main);
  if (source && remote.test(source))
    return source + '|' + posix.join(base, part);
  return slash(resolve(source || item.dir, base, part));
}

export function commitKey({ meta }, key) {
  const repo = meta.source && gitTarget(meta.source)?.repo;
  if (repo && meta.hash)
    return repo + '@' + meta.hash + key.slice(meta.source.length);
}

// Use the recorded source only. Resolution never fetches a referenced file.
export function resolveResource(
  { source, main = 'SKILL.md', hash },
  document,
  path,
  suffix = '',
  image = false,
) {
  if (!source || !path || /[\u0000-\u001f]/.test(path)) return null;
  const folder = posix.dirname(main);
  const collection = posix.dirname(folder);
  const link = slash(path);
  // Some guides link siblings by their full path from the source root.
  // Local matches take precedence. Explicit ./ and ../ stay document-relative.
  const part =
    collection !== '.' && link.startsWith(collection + '/')
      ? posix.normalize(link)
      : posix.join(folder, posix.dirname(slash(document)), link);
  if (remote.test(source) && outside(part) && !/\/SKILL\.md$/i.test(source))
    return null;
  const encoded = part.split('/').map(encodeURIComponent).join('/');
  const github = archive.exec(source);
  const repo = github
    ? 'https://github.com/' + github[1]
    : gitTarget(source)?.repo;
  const revision = hash?.replace(/^sha(?:1|256):/, '');
  if (
    repo &&
    !outside(part) &&
    /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(revision)
  )
    return (
      '<' +
      repo +
      (image ? '/raw/' : '/blob/') +
      revision +
      '/' +
      encoded +
      suffix +
      '>'
    );
  if (/^https?:\/\/.+\/SKILL\.md$/i.test(source))
    return '<' + new URL(encoded, source).href + suffix + '>';
  if (!remote.test(source) && !/\.(zip|tgz|tar(?:\.gz)?)$/i.test(source))
    return { location: slash(resolve(source, part)) + suffix };
  return { location: source + ' → ' + part + suffix };
}
