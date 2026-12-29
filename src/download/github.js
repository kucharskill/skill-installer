import { git } from './git.js';
// Pin downloads to the revision or release reported by the metadata request.
export async function githubPackage(source, json) {
  const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(.+)$/.exec(
    source,
  );
  if (!match) return;
  const [, repo, path] = match;
  const api = 'https://api.github.com/repos/' + repo;
  const author = repo.split('/')[0];
  const archive = /^archive\/(.+)\.(zip|tar\.gz)$/.exec(path);
  if (archive) {
    const ref = decodeURIComponent(archive[1]);
    let sha = ref;
    if (!/^[a-f0-9]{40}$/.test(ref)) {
      try {
        ({ sha } = await json(api + '/commits/' + encodeURIComponent(ref)));
      } catch {
        try {
          sha = git(
            'https://github.com/' + repo + '.git',
            ref,
            true,
          ).hash.slice(5);
        } catch {
          return { author, url: source, strip: true };
        }
      }
    }
    if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid GitHub commit');
    return {
      author,
      url: 'https://github.com/' + repo + '/archive/' + sha + '.' + archive[2],
      reference: 'sha1:' + sha,
      strip: true,
    };
  }
  const release =
    /^releases\/(latest\/download|download\/([^/]+))\/([^/]+)$/.exec(path);
  if (!release) return;
  const data = await json(
    api + '/releases/' + (release[2] ? 'tags/' + release[2] : 'latest'),
  ).catch(() => null);
  if (!data) return { author, url: source };
  const asset = data.assets.find(
    (a) => a.name === decodeURIComponent(release[3]),
  );
  if (!asset) throw Error('Missing GitHub release asset: ' + source);
  return {
    author,
    url: asset.browser_download_url,
    digest: /^sha256:[a-f0-9]{64}$/.test(asset.digest)
      ? asset.digest
      : undefined,
  };
}
