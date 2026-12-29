import npa from 'npm-package-arg';
import semver from 'semver';
import { check } from '../metadata.js';

export async function registry(source, json) {
  if (source.startsWith('npm:')) {
    const spec = npa(source.slice(4));
    check(spec.registry && spec.name, 'Expected npm:package[@version]');
    const data = await json('https://registry.npmjs.org/' + spec.escapedName);
    const version =
      data['dist-tags']?.[spec.rawSpec === '*' ? 'latest' : spec.rawSpec] ??
      semver.maxSatisfying(Object.keys(data.versions), spec.rawSpec);
    const dist = data.versions[version]?.dist;
    check(
      dist?.tarball && dist.integrity,
      'No matching npm release with integrity',
    );
    return {
      version,
      url: dist.tarball,
      integrity: dist.integrity,
      author: spec.scope?.slice(1) || spec.name,
    };
  }
  const [, name, requested] =
    /^composer:([\w.-]+\/[\w.-]+)(?:@([^/]+))?$/.exec(source) || [];
  check(name, 'Expected composer:vendor/package[@version]');
  const data = await json('https://packagist.org/packages/' + name + '.json');
  const versions = data.package.versions;
  const key =
    requested ||
    Object.keys(versions)
      .filter((v) => semver.valid(v) && !semver.prerelease(v))
      .sort(semver.rcompare)[0];
  const release = versions[key];
  check(release?.dist?.url, 'No matching Composer distribution');
  return {
    version: key,
    url: release.dist.url,
    revision: release.dist.reference,
    author: name.split('/')[0],
  };
}
