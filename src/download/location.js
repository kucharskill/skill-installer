import { basename, dirname, resolve, posix } from 'node:path';

const gitSource = /^(git:|git\+https:)|^https:\/\/.*\.git(?:#|$)/;
export function location(input, opts = {}) {
  let source = input
    .replace(/^npx:/, 'npm:')
    .replace(/^github:/, 'https://github.com/');
  let { ref, main, path } = opts;
  const git = gitSource.test(source);
  if (git && source.includes('#')) {
    const i = source.lastIndexOf('#');
    ref ||= decodeURIComponent(source.slice(i + 1));
    source = source.slice(0, i);
  }
  if (/^https?:|^git\+https:|^git:https:/.test(source) && /[?#]/.test(source))
    throw Error('Use a stable source URL without query or fragment');
  const github =
    /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)(?:\/(tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/.exec(
      source,
    );
  if (github) {
    const repo =
      'https://github.com/' + github[1].toLowerCase().replace(/\.git$/, '');
    ref ||= github[3] && decodeURIComponent(github[3]);
    if (github[2] === 'blob' && !/(^|\/)SKILL\.md$/.test(github[4]))
      throw Error('Expected GitHub blob for SKILL.md');
    const tail = decodeURIComponent(github[4] || '');
    const branchTail = ref?.split('/').slice(1).join('/');
    const embedded =
      branchTail && (tail === branchTail || tail.startsWith(branchTail + '/'))
        ? tail.slice(branchTail.length + 1)
        : tail;
    if (
      embedded &&
      (opts.main !== undefined || opts.path !== undefined) &&
      location(repo, { main, path }).main !==
        location(repo, { path: embedded }).main
    )
      throw Error('GitHub path conflicts with --main or --path');
    path ??= embedded;
    source = repo + (ref ? '/tree/' + encodeURIComponent(ref) : '');
  } else if (git) {
    if (source.startsWith('git:') && !source.startsWith('git:https:'))
      source = 'git:' + resolve(source.slice(4));
    if (ref) source += '#' + encodeURIComponent(ref);
  } else {
    if (ref) throw Error('Only Git sources support --ref');
    if (!/^(https?:|npm:|composer:)/.test(source)) {
      source = resolve(source);
      if (basename(source) === 'SKILL.md') source = dirname(source);
    }
  }
  if (main !== undefined && opts.path !== undefined)
    throw Error('Choose --main or --path');
  main = (main ?? path ?? '').replaceAll('\\', '/');
  if (/^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)/i.test(main))
    throw Error('Path outside source: ' + main);
  if (!/(^|\/)SKILL\.md$/.test(main)) {
    if (opts.main !== undefined)
      throw Error('Expected --main ending in SKILL.md');
    main = posix.join(main, 'SKILL.md');
  }
  return { source, main: posix.normalize(main) };
}

export function gitTarget(source) {
  const github =
    /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)(?:\/tree\/([^/]+))?$/.exec(
      source,
    );
  if (github)
    return {
      url: github[1] + '.git',
      ref: github[2] && decodeURIComponent(github[2]),
      repo: github[1],
    };
  if (gitSource.test(source)) {
    const [url, ref] = source.split('#');
    return { url, ref: ref && decodeURIComponent(ref) };
  }
}
