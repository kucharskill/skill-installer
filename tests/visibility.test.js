import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { fixture } from './fixture.js';
import { parse, render } from '../src/metadata.js';
import { tags } from '../src/tags.js';
import { temporaryOutput } from '../src/home.js';

test('help follows parser tags and command options and explains manual edits', (t) => {
  const { run } = fixture(t);
  const help = run('--help'),
    add = run('add', '--help'),
    create = run('help', 'create');
  for (const [key, tag] of Object.entries(tags)) {
    assert.ok(help.includes('skillhub-' + key + ' ('), key);
    if (tag.arg) {
      assert.ok(add.includes('--' + key + ' <' + tag.arg + '>'));
      assert.equal(
        create.includes('--' + key + ' <' + tag.arg + '>'),
        !tag.addOnly,
      );
    }
  }
  assert.match(help, /skillhub-origin/);
  assert.match(help, /manual edits/);
  assert.match(help, /discuss the visibility impact/);
  for (const text of [help, create, run('update', '--help')]) {
    assert.match(text, /Independent skills \(create, no skillhub-source\)/);
    assert.match(text, /Edit the content, YAML, scripts/);
  }
  for (const text of [help, add, run('update', '--help')]) {
    assert.match(text, /Do not manually edit imported content/);
    assert.match(text, /Only edit local skillhub-\* settings/);
  }
  assert.doesNotMatch(run('remove', '--help'), /--confirm/);
});

test('help reports the selected home and registered paths without publishing', (t) => {
  const { dir, root, run } = fixture(t);
  const help = run('--help');
  assert.ok(help.includes('HOME: ' + dir));
  assert.ok(help.includes('Library: ' + root));
  assert.ok(
    help.includes(
      'No registered targets. TEMP: ' + temporaryOutput(root, true),
    ),
  );
  const home = join(dir, 'custom home');
  mkdirSync(home);
  const config = join(home, 'config.json');
  const target = join(dir, 'target'),
    agent = join(dir, 'CLAUDE.md');
  writeFileSync(
    config,
    JSON.stringify({
      targets: [{ target, agent }, { target: join(dir, 'other') }],
    }),
  );
  for (const args of [['--help'], ['install', '--help']]) {
    const text = run('--home', home, ...args);
    assert.ok(text.includes('Library: ' + join(home, 'skills')));
    assert.ok(text.includes('Target: ' + target));
    assert.ok(text.includes('Agent: ' + agent));
    assert.match(text, /no agent file/);
    assert.doesNotMatch(text, /No registered targets/);
  }
  assert.ok(!existsSync(target) && !existsSync(agent) && !existsSync(root));
  writeFileSync(config, '{');
  assert.match(
    run('--home', home, '--help'),
    /Invalid JSON[\s\S]*How visibility works/,
  );
});

test('tree uses the agent placement and native description rules without publishing', (t) => {
  const { run, root, dir } = fixture(t);
  const file = (id) => join(root, id, 'SKILL.md');
  const make = (id, meta = {}) => {
    mkdirSync(join(root, id), { recursive: true });
    const skill = parse(
      '---\nname: ' + id + '\ndescription: Test\n---\n',
      meta,
    );
    writeFileSync(file(id), render(skill));
  };
  make('parent', {
    category: 'web',
    children: 'hidden',
    priority: 'mandatory',
  });
  make('hidden', { visible: false });
  make('off', { enabled: false });
  make('rules', { visible: false, 'global-rules': true });
  make('quiet', {
    children: 'helper',
    'show-children': false,
    priority: 'high',
    related: 'parent',
  });
  make('helper', { visible: false });
  const tmp = temporaryOutput(root, true);
  const compact = run('--installed-skills');
  assert.match(
    compact,
    /6 library skills \| 2 native \| 3 hidden \| 1 disabled \| 1 generated/,
  );
  assert.match(compact, /parent \(native, AGENTS, .*mandatory, local\)/);
  assert.match(compact, /quiet \(native, AGENTS, high, local\)/);
  assert.match(compact, /└─ Related: parent/);
  assert.match(compact, /helper \(hidden, described, local\)/);
  assert.match(compact, /hidden \(hidden, listed, described, described in web, local\)/);
  assert.doesNotMatch(compact, /medium|updated: |T\d\d:\d\d/);
  assert.throws(() => run('--verbose', 'remove', 'off'), /Use --verbose with/);
  const tree = run('--installed-skills', '--verbose');
  assert.equal(existsSync(tmp), false);
  assert.match(tree, /web \(auto category; as skill; section: Categories/);
  assert.match(tree, /parent \(as skill; section: Mandatory skills/);
  assert.match(tree, /child: hidden \(hidden: _assets; Includes: parent/);
  assert.match(
    tree,
    /helper \(hidden: _assets; not named in section; description of quiet/,
  );
  assert.match(tree, /off \(disabled, library only/);
  assert.match(tree, /rules \(hidden: _assets; section: global rules/);
  assert.match(tree, /skillhub-\* tags/);
  assert.throws(
    () => run('--installed-skills', 'remove', 'off'),
    /without a subcommand/,
  );
  assert.ok(existsSync(file('off')));
  const preview = run('compile', '--dry-run');
  assert.match(preview, /Includes hidden/);
  assert.doesNotMatch(preview, /Includes helper/);
  writeFileSync(
    join(dir, 'config.json'),
    JSON.stringify({ targets: [{ target: join(dir, 'target') }] }),
  );
  assert.match(run('--installed-skills'), /no agent file/);
});

test('missing dates use original file time once, actual replacements advance the date', (t) => {
  const { run, root, dir } = fixture(t);
  const source = join(dir, 'original');
  mkdirSync(source);
  const original = join(source, 'SKILL.md');
  writeFileSync(original, '---\nname: remote\ndescription: Sample\n---\nBody');
  run('--no-publish', 'add', source);
  run('create', 'local');
  const path = (id) => join(root, id, 'SKILL.md');
  const stamp = (id) =>
    parse(readFileSync(path(id), 'utf8')).meta['updated-at'];
  const old = '2024-01-02T03:04:05.000Z';
  for (const id of ['local', 'remote']) {
    assert.match(stamp(id), /Z$/);
    const item = parse(readFileSync(path(id), 'utf8'));
    item.doc.deleteIn(['metadata', 'skillhub-updated-at']);
    if (id === 'local') item.doc.delete('metadata');
    writeFileSync(path(id), render(item));
    utimesSync(path(id), new Date(old), new Date(old));
  }
  assert.match(run('--installed-skills'), /remote .*folder\) +2024-01-02$/m);
  assert.match(
    run('--installed-skills', '--verbose'),
    /2024-01-02T03:04:05.000Z/,
  );
  assert.equal(stamp('local'), undefined);
  run('update');
  for (const id of ['local', 'remote']) assert.equal(stamp(id), old);
  run('update');
  assert.equal(stamp('remote'), old);
  run('update', 'remote', '--force');
  const forced = stamp('remote');
  assert.ok(forced > old);
  writeFileSync(original, readFileSync(original, 'utf8') + ' v2');
  run('update');
  assert.ok(stamp('remote') > forced);
  assert.equal(stamp('local'), old);
  assert.doesNotMatch(
    readFileSync(
      join(temporaryOutput(root, true), 'skills/remote/SKILL.md'),
      'utf8',
    ),
    /updated-at/,
  );
});
