import assert from 'node:assert/strict';

export const name = '@lkucharski/skill-installer';
export const repository = 'kucharskill/skill-installer';
export const reserved = '0.1.0';
// The initial local prototype predates public packaging and has private metadata.
export const baseline = '2e3962aae8657b8ed10c38e347b7411383bdd439';

function nextVersion(previous, message) {
  const values = message
    .split(/\r?\n/)
    .filter((line) => line.startsWith('Release-Bump:'));
  assert.ok(values.length <= 1, 'Multiple Release-Bump directives');
  const bump = values.length
    ? values[0].slice('Release-Bump:'.length).trim()
    : 'patch';
  const index = ['major', 'minor', 'patch'].indexOf(bump);
  assert.notEqual(index, -1, 'Invalid Release-Bump');
  const parts = previous.split('.').map(Number);
  parts[index]++;
  return parts.fill(0, index + 1).join('.');
}

export function sources(git, head) {
  return git('rev-list', '--reverse', '--topo-order', baseline + '..' + head)
    .split('\n')
    .filter(Boolean);
}

export function plan({ commits, tags, released, event, message, assignment }) {
  // Dispatch after configuring npm trust. Keep the reservation until the
  // first public version is verified in the registry.
  const prior = [];
  const pending = [];
  for (const source of commits) {
    const marker = 'release-source-' + source;
    const target = tags.get(marker);
    if (!target) {
      pending.push({ source, marker });
      continue;
    }
    const { parent, version } = assignment(target);
    assert.equal(parent, source, 'Release marker points at the wrong commit');
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.notEqual(version, reserved, 'Reserved package version');
    const tag = 'v' + version;
    assert.equal(tags.get(tag), target, 'Inconsistent version tag');
    prior.push({ source, marker, target, version, tag });
  }
  if (!prior.length && event !== 'workflow_dispatch') return [];
  prior.sort((a, b) =>
    a.version.localeCompare(b.version, 'en', { numeric: true }),
  );
  let previous = prior.at(-1)?.version ?? reserved;
  const queue = prior.filter((item) => !released.has(item.tag));
  for (const item of pending) {
    const version = nextVersion(previous, message(item.source));
    const tag = 'v' + version;
    assert.ok(
      !tags.has(tag) && !released.has(tag),
      'Version already assigned: ' + tag,
    );
    queue.push({ ...item, version, tag });
    previous = version;
  }
  return queue;
}

export function versioned(pkg, lock, version) {
  assert.equal(pkg.name, name);
  assert.ok(
    !pkg.private &&
      pkg.license === 'MIT' &&
      pkg.publishConfig?.access === 'public',
    'Release requires public package metadata',
  );
  assert.equal(
    pkg.repository.url,
    'git+https://github.com/' + repository + '.git',
  );
  assert.deepEqual(pkg.bin, { 'skill-installer': 'src/cli.js' });
  assert.equal(lock.name, name);
  assert.equal(lock.packages[''].name, name);
  assert.deepEqual(lock.packages[''].bin, pkg.bin);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.notEqual(version, reserved, 'Reserved package version');
  pkg.version = lock.version = lock.packages[''].version = version;
  return { pkg, lock };
}

export async function publishOnce({
  version,
  integrity,
  lookup,
  publish,
  wait,
}) {
  assert.notEqual(version, reserved, 'Reserved package version');
  const exact = async () => {
    const record = await lookup(version);
    return record?.version?.startsWith('0.0.0-stage') ? null : record;
  };
  let found = await exact();
  if (!found) await publish();
  for (let i = 0; i < 60; i++) {
    found ??= await exact();
    if (found) {
      assert.equal(found.version, version);
      assert.equal(found.dist.integrity, integrity, 'npm archive mismatch');
      if ((await lookup('latest'))?.version === version) return;
    }
    await wait(10000);
  }
  throw Error('Registry confirmation timed out for ' + version);
}
