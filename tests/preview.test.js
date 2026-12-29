import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fixture } from './fixture.js';
import { merge } from '../src/installer/agents.js';
import { rewrite } from '../src/compiler/markdown.js';

test('preview respects absolute paths and leaves target and agent untouched', (t) => {
  const { dir, root, run } = fixture(t);
  run('create', 'demo', '--category', 'tools', '--priority', 'mandatory');
  const original = '\ufeffLocal\r\n<!-- CLIHUB_END -->\r\n';
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const agent = join(dir, name);
    const target = join(dir, name + ' próba');
    writeFileSync(agent, original);
    const preview = run(
      'install',
      target,
      '--agent',
      agent,
      '--dry-run',
      '--register',
    );
    assert.ok(
      preview.includes(
        target.replaceAll('\\', '/') + '/demo-by-local/SKILL.md',
      ),
    );
    assert.ok(!existsSync(target));
    assert.equal(readFileSync(agent, 'utf8'), original);
    const block = preview.slice(preview.indexOf('<!-- SKILL_INSTALLER_START'));
    const once = merge(original, block);
    assert.ok(once.startsWith(original));
    assert.equal(merge(once, block), once);
    assert.throws(() => merge(once + '<!-- SKILL_INSTALLER_END -->', block));
    mkdirSync(join(target, 'demo-by-local'), { recursive: true });
    writeFileSync(join(target, 'demo-by-local', 'SKILL.md'), 'own');
    assert.throws(() => run('install', target, '--dry-run'), /Unmanaged/);
  }
  assert.equal(run('sync', '--dry-run'), 'No registered targets');
  const refs = join(root, 'demo', 'references');
  mkdirSync(refs);
  const head = '---\nname: text\n---\n';
  writeFileSync(
    join(refs, 'notes.md'),
    head + '# Title\n\n## Read\n## Write\n## Check\n',
  );
  run('compile', '--toc', '1');
  assert.ok(
    readFileSync(
      join(dir, 'dist', 'demo-by-local', 'references', 'notes.md'),
      'utf8',
    ).startsWith(head + '## Generated table of contents'),
  );
});
test('nested edits cannot corrupt following text', () => {
  assert.equal(
    rewrite('[![logo](img.png)](missing.md) TAIL', (url) =>
      url === 'img.png' ? '<new>' : null,
    ),
    'logo TAIL',
  );
});

test('parent before child, unique discovery via category, strict validation', (t) => {
  const { run, dir } = fixture(t);
  run('create', 'games', '--category', 'web', '--children', 'state-by-local');
  assert.throws(() => run('validate'), /missing/);
  const preview = () =>
    run('install', join(dir, 'target'), '--dry-run').split(
      '<!-- SKILL_INSTALLER_START -->',
    )[1];
  assert.doesNotMatch(preview(), /state-by-local/);
  run('create', 'state', '--visible', 'false');
  run('create', 'web', '--type', 'category');
  const text = preview();
  assert.equal(text.match(/state-by-local/g).length, 1);
  assert.match(text, /web-by-local/);
  run('validate');
});

test('sync reads only the selected home and validates the target paths before preview', (t) => {
  const { dir, run } = fixture(t);
  const home = join(dir, 'second home'),
    config = join(home, 'config.json'),
    agent = join(dir, 'AGENTS.md'),
    target = join(dir, 'preview');
  run('--home', home, 'create', 'demo');
  writeFileSync(agent, 'original');
  const save = (targets) =>
    writeFileSync(config, '\ufeff' + JSON.stringify({ targets }));
  save([{ target, agent }, { target: join(dir, 'other') }]);
  const sync = () => run('--home', home, 'sync', '--dry-run');
  assert.equal(run('sync', '--dry-run'), 'No registered targets');
  assert.equal(sync().match(/Preview only/g).length, 2);
  assert.match(run('--home', home, 'update'), /Pending target/);
  const preview = run(
    '--home',
    home,
    'install',
    target,
    '--register',
    '--dry-run',
  );
  assert.ok(preview.includes('write ' + agent));
  assert.equal(readFileSync(agent, 'utf8'), 'original');
  assert.ok(!existsSync(target));
  save([
    { target, agent },
    { target: join(dir, 'other'), agent },
  ]);
  assert.throws(sync, /Duplicate agent/);
  save([{ target }, { target: target + '/.' }]);
  assert.throws(sync, /Duplicate target/);
  save([{ target: 'relative' }]);
  assert.throws(sync, /absolute/);
});
