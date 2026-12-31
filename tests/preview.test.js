import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basename, join } from 'node:path';
import {
  existsSync,
  statSync,
  utimesSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { fixture } from './fixture.js';
import { frontmatter, render } from '../src/metadata.js';
import { merge, section } from '../src/installer/agents.js';
import { refresh } from '../src/installer/index.js';
import { rewrite } from '../src/compiler/markdown.js';

test('skill management instructions do not require a global rules skill', () => {
  const block = section(new Map(), '/skills');
  assert.match(block, /## Skill Installer\n\n### Managing skills\n/);
  assert.match(
    block,
    /Create or install[\s\S]*skill-installer --help[\s\S]*Wait for approval/,
  );
  assert.match(
    block,
    /Edit, update or remove[\s\S]*SKILL\.md or index\.md[\s\S]*metadata\.skillhub-origin: skill-installer/,
  );
  assert.match(block, /Project skills[\s\S]*without Skill Installer/);
});

test('only active global rules exempt unlinked hidden skills from warnings', (t) => {
  const { root, run } = fixture(t);
  run('create', 'guide', '--visible', 'false');
  const path = join(root, 'guide/SKILL.md');
  const skill = frontmatter(readFileSync(path, 'utf8'));
  const warnings = () => refresh(root, { dryRun: true })[0].warnings;
  const expected = [
    'Hidden skill without a category, parent or related entry: guide',
  ];
  assert.deepEqual(warnings(), expected);
  for (const enabled of [true, false]) {
    skill.doc.setIn(['metadata', 'skillhub-global-rules'], enabled);
    writeFileSync(path, render(skill));
    assert.deepEqual(warnings(), enabled ? [] : expected);
  }
});

test('global rules supplement visible and hidden skills independently of the catalog', (t) => {
  const { dir, root, run } = fixture(t);
  const source = join(dir, 'source');
  mkdirSync(source);
  const path = join(source, 'SKILL.md');
  const upstream =
    '---\nname: original\ndescription: Original\nmetadata:\n  skillhub-global-rules: true\n---\nLong procedure';
  writeFileSync(path, upstream);
  run(
    'add',
    source,
    '--name',
    'child',
    '--description',
    'Short guide',
    '--visible',
    'false',
  );
  run('create', 'parent', '--children', 'child', '--priority', 'high');
  const base = run('compile').match(/Temporary output: (.+)/)[1];
  const agent = join(base, 'AGENTS.md');
  const read = () => readFileSync(agent, 'utf8');
  const initial = read();
  assert.doesNotMatch(initial, /### child/);
  const child = join(root, 'child/SKILL.md');
  const parent = join(root, 'parent/SKILL.md');
  const tag = '  skillhub-global-rules: true';
  for (const f of [child, parent]) {
    const text = readFileSync(f, 'utf8');
    writeFileSync(f, text.replace('metadata:', 'metadata:\n' + tag));
  }
  const local = readFileSync(child, 'utf8').replace(
    tag,
    tag + '\n  skillhub-instructions: |\n    First\n    Second',
  );
  writeFileSync(child, local);
  writeFileSync(path, upstream + ' updated');
  run('update', 'child');
  assert.match(
    read(),
    /### parent\n[\s\S]*### child\n\nShort guide\n\nFirst\nSecond\n\nRead a local skill/,
  );
  assert.doesNotMatch(
    read().replace('metadata.skillhub-origin: skill-installer', ''),
    /Long procedure|Original|skillhub-/,
  );
  assert.match(initial, /Standalone skills[\s\S]*parent \(file:/);
  assert.doesNotMatch(read(), /Standalone skills|parent \(file:/);
  assert.match(
    readFileSync(join(base, 'skills/_assets/child/index.md'), 'utf8'),
    /Long procedure updated/,
  );
  assert.match(
    readFileSync(join(base, 'skills/parent/SKILL.md'), 'utf8'),
    /Included skills[\s\S]*child/,
  );
  assert.match(run('compile'), /0 changes/);
  const updated = readFileSync(child, 'utf8');
  writeFileSync(
    child,
    updated.replace('First', '<!-- SKILL_INSTALLER_END -->'),
  );
  assert.throws(() => run('compile'), /Reserved agent marker/);
  const skill = frontmatter(updated);
  skill.doc.setIn(['metadata', 'skillhub-global-rules'], false);
  writeFileSync(child, render(skill));
  run('compile');
  assert.doesNotMatch(read(), /### child|^First$/m);
  assert.doesNotMatch(read(), /parent \(file:/);
  writeFileSync(
    parent,
    readFileSync(parent, 'utf8').replace(
      tag,
      tag + '\n  skillhub-enabled: false',
    ),
  );
  run('compile');
  assert.doesNotMatch(read(), /### parent/);
});

test('mandatory global rules keep native files and category links without a separate entry', (t) => {
  const { root, run } = fixture(t);
  run(
    'create',
    'registry',
    '--priority',
    'mandatory',
    '--category',
    'projects',
  );
  const path = join(root, 'registry/SKILL.md');
  const skill = frontmatter(readFileSync(path, 'utf8'));
  skill.doc.setIn(['metadata', 'skillhub-global-rules'], true);
  writeFileSync(path, render(skill));
  const base = run('compile').match(/Temporary output: (.+)/)[1];
  const agent = readFileSync(join(base, 'AGENTS.md'), 'utf8');
  assert.match(
    agent,
    /### registry[\s\S]*### Categories[\s\S]*projects \(file:.*\(\+ registry/,
  );
  assert.doesNotMatch(
    agent,
    /### Mandatory skills|### Standalone skills|registry \(file:/,
  );
  assert.ok(existsSync(join(base, 'skills/registry/SKILL.md')));
  assert.match(
    readFileSync(join(base, 'skills/projects/SKILL.md'), 'utf8'),
    /registry\/SKILL.md/,
  );
  assert.match(
    run('--installed-skills', '--verbose'),
    /registry \(as skill; section: global rules; listed in projects/,
  );
});

test('categories deduplicate previous entries and children only in the agent file', (t) => {
  const { run, root } = fixture(t);
  run(
    'create',
    'helper',
    '--visible',
    'false',
    '--category',
    'writing,other,extra',
  );
  run(
    'create',
    'editor',
    '--priority',
    'mandatory',
    '--category',
    'writing,other',
    '--children',
    'helper',
  );
  run('create', 'review', '--priority', 'mandatory', '--category', 'writing');
  run('create', 'proofreading', '--category', 'other,writing');
  assert.deepEqual(refresh(root, { dryRun: true })[0].warnings, []);
  const base = run('compile').match(/Temporary output: (.+)/)[1];
  const agent = readFileSync(join(base, 'AGENTS.md'), 'utf8');
  const [mandatory, categories] = agent.split('### Categories');
  assert.match(
    mandatory,
    /- editor \(file:.*Describe when to use editor \(\+ helper\)/,
  );
  assert.match(mandatory, /- review \(file:/);
  assert.doesNotMatch(categories, /editor|review|Standalone skills/);
  assert.match(categories, /- extra \(file:.* \(\+ helper\)/);
  assert.match(
    categories,
    /- other \(file:.* \(\+ proofreading and skills listed above\)/,
  );
  assert.match(
    categories,
    /- writing \(file:.* \(\+ proofreading and skills listed above\)/,
  );
  const writing = readFileSync(join(base, 'skills/writing/SKILL.md'), 'utf8');
  for (const id of ['editor', 'review', 'helper'])
    assert.ok(writing.includes('[' + id + ']('));
  assert.doesNotMatch(writing, /listed above/);
});

test('a fully listed category names the parent without repeating its children', (t) => {
  const { run } = fixture(t);
  run('create', 'helper', '--visible', 'false', '--category', 'writing');
  run(
    'create',
    'editor',
    '--priority',
    'mandatory',
    '--category',
    'writing',
    '--children',
    'helper',
  );
  const base = run('compile').match(/Temporary output: (.+)/)[1];
  const agent = readFileSync(join(base, 'AGENTS.md'), 'utf8');
  assert.match(
    agent,
    /- writing \(file: \{skills\}\/writing\/SKILL\.md\) \(\+ editor\)/,
  );
  assert.doesNotMatch(agent, /This main skill consists|and its children/);
  assert.equal(agent.match(/\bhelper\b/g).length, 1);
});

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
    assert.ok(preview.includes('{skills} = ' + target.replaceAll('\\', '/')));
    assert.match(
      preview,
      /Mandatory skills\s+For matching tasks, you MUST read and follow the mandatory skills before acting\.\s+- demo \(file:[\s\S]*Categories[\s\S]*- tools \(file:/,
    );
    assert.ok(
      preview.includes('- tools (file: {skills}/tools/SKILL.md) (+ demo)'),
    );
    assert.doesNotMatch(preview, /demo \(mandatory\)/);
    assert.ok(!existsSync(target));
    assert.equal(readFileSync(agent, 'utf8'), original);
    const block = preview.slice(preview.indexOf('<!-- SKILL_INSTALLER_START'));
    const once = merge(original, block);
    assert.ok(once.startsWith(original));
    assert.equal(merge(once, block), once);
    assert.throws(() => merge(once + '<!-- SKILL_INSTALLER_END -->', block));
    mkdirSync(join(target, 'demo'), { recursive: true });
    writeFileSync(join(target, 'demo', 'SKILL.md'), 'own');
    assert.throws(() => run('install', target, '--dry-run'), /Unmanaged/);
  }
  assert.match(run('compile', '--dry-run'), /Temporary output/);
  const refs = join(root, 'demo', 'references');
  mkdirSync(refs);
  const head = '---\nname: text\n---\n';
  writeFileSync(
    join(refs, 'notes.md'),
    head + 'Body\n'.repeat(201) + '# Title\n\n## Read\n## Write\n## Check\n',
  );
  const output = run('compile').match(/Temporary output: (.+)/)[1];
  assert.ok(
    readFileSync(
      join(output, 'skills', 'demo', 'references', 'notes.md'),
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
  run('create', 'games', '--category', 'web', '--children', 'state');
  assert.throws(() => run('validate'), /missing/);
  const preview = () =>
    run('install', join(dir, 'target'), '--dry-run').split(
      '<!-- SKILL_INSTALLER_START -->',
    )[1];
  assert.doesNotMatch(preview(), /state/);
  run('create', 'state', '--visible', 'false');
  run('create', 'web', '--type', 'category');
  const text = preview();
  assert.equal(text.match(/state/g).length, 1);
  assert.match(text, /web/);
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
  const sync = () => run('--home', home, 'compile', '--dry-run');
  run('create', 'isolated');
  assert.match(run('compile', '--dry-run'), /Temporary output/);
  assert.equal(sync().match(/Preview only/g).length, 2);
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

test('unconfigured homes produce isolated temporary bundles with just the managed block', (t) => {
  const { dir, run } = fixture(t);
  const home = join(dir, '.skill-installer');
  const cmd = (...args) => run('--home', home, ...args);
  cmd('create', 'guide');
  const pathOf = (result) => result.match(/Temporary output: (.+)/)[1];
  const preview = cmd('compile', '--dry-run');
  const output = pathOf(preview);
  assert.equal(basename(output), 'default');
  assert.deepEqual(readdirSync(output), ['work']);
  assert.deepEqual(readdirSync(join(output, 'work')), []);
  assert.equal(pathOf(cmd('compile')), output);
  const agent = join(output, 'AGENTS.md'),
    skill = join(output, 'skills', 'guide', 'SKILL.md');
  const block = readFileSync(agent, 'utf8');
  assert.equal(
    block.trim(),
    preview.slice(preview.indexOf('<!-- SKILL_INSTALLER_START')),
  );
  const roots = [...block.matchAll(/^\{skills\} = (.+)$/gm)];
  assert.equal(roots.length, 1);
  const ref = block.match(/- guide \(file: ([^\n)]+)\)/)[1];
  assert.equal(
    ref.replace('{skills}', roots[0][1]),
    skill.replaceAll('\\', '/'),
  );
  assert.ok(existsSync(skill));
  assert.ok(!existsSync(join(home, 'config.json')));
  assert.ok(!existsSync(join(dir, 'dist')));
  assert.match(cmd('compile'), /0 changes/);
  assert.throws(() => cmd('sync'), /unknown command/);
  const other = pathOf(
    run('add', join(home, 'skills', 'guide'), '--name', 'copy'),
  );
  assert.notEqual(other, output);
  assert.ok(readFileSync(join(other, 'AGENTS.md'), 'utf8').includes('copy'));
  assert.equal(readFileSync(agent, 'utf8'), block);
  writeFileSync(agent, 'Local');
  cmd('compile');
  assert.equal(readFileSync(agent, 'utf8'), 'Local\n' + block);
  const wrapped = '\ufeffBefore\r\n' + block + 'After\r\n';
  writeFileSync(agent, wrapped.replace('## Skill Installer', '## Changed'));
  cmd('compile');
  assert.equal(readFileSync(agent, 'utf8'), wrapped);
  utimesSync(agent, 1000000000, 1000000000);
  const modified = statSync(agent).mtimeMs;
  assert.match(cmd('compile'), /0 changes/);
  assert.equal(statSync(agent).mtimeMs, modified);
});
test('configured paths never create missing agent files or fall back to temp', (t) => {
  const { dir, run } = fixture(t);
  run('create', 'demo');
  const agent = join(dir, 'missing.md'),
    target = join(dir, 'target');
  const temp = run('compile', '--dry-run').match(/Temporary output: (.+)/)[1];
  writeFileSync(
    join(dir, 'config.json'),
    JSON.stringify({ targets: [{ target, agent }] }),
  );
  assert.throws(() => run('compile'), /Missing agent file/);
  assert.throws(() => run('update'), /Missing agent file/);
  assert.doesNotThrow(() => run('--no-publish', 'update'));
  assert.throws(() => run('compile', '--dry-run'), /Missing agent file/);
  assert.ok(
    !existsSync(agent) &&
      !existsSync(join(temp, 'skills')) &&
      !existsSync(join(temp, 'AGENTS.md')) &&
      !existsSync(target),
  );
  for (const flag of ['--out', '--toc'])
    assert.throws(() => run('compile', flag, 'export'), /unknown option/);
});

test('temporary output does not retain disabled skills or fail on an empty library', (t) => {
  const { dir, run } = fixture(t);
  run('create', 'demo', '--enabled', 'false');
  const bundle = run('compile').match(/Temporary output: (.+)/)[1];
  assert.doesNotMatch(readFileSync(join(bundle, 'AGENTS.md'), 'utf8'), /demo/);
  assert.match(run('remove', 'demo'), /0 changes/);
  assert.ok(!existsSync(join(dir, 'config.json')));
});

test('sync replaces and removes only tagged skill directories, including hidden ones', (t) => {
  const { run } = fixture(t);
  run('create', 'guide', '--category', 'web');
  run('create', 'hidden', '--visible', 'false');
  const bundle = run('compile').match(/Temporary output: (.+)/)[1];
  assert.deepEqual(readdirSync(bundle).sort(), ['AGENTS.md', 'skills', 'work']);
  const skills = join(bundle, 'skills'),
    guide = join(skills, 'guide'),
    assets = join(skills, '_assets');
  const extra = join(guide, 'extra');
  writeFileSync(extra, 'generated locally');
  for (const [parent, name] of [
    [skills, 'SKILL.md'],
    [assets, 'index.md'],
  ]) {
    const dir = join(parent, 'other');
    mkdirSync(dir);
    writeFileSync(
      join(dir, name),
      '---\nmetadata: {skillhub-origin: other}\n---',
    );
  }
  run('compile');
  assert.ok(!existsSync(extra));
  assert.match(run('compile'), /0 changes/);
  run('remove', 'guide');
  run('remove', 'hidden');
  assert.deepEqual(readdirSync(skills).sort(), ['_assets', 'other']);
  assert.deepEqual(readdirSync(assets), ['other']);
  assert.ok(existsSync(join(assets, 'other', 'index.md')));
  assert.ok(existsSync(join(skills, 'other', 'SKILL.md')));
});

test('removing the origin tag releases a folder even when its skill disappears', (t) => {
  const { run } = fixture(t);
  run('create', 'guide');
  const bundle = run('compile').match(/Temporary output: (.+)/)[1];
  const file = join(bundle, 'skills', 'guide', 'SKILL.md');
  const text = readFileSync(file, 'utf8').replace(
    'skillhub-origin: skill-installer',
    'source: skillhub',
  );
  writeFileSync(file, text);
  assert.throws(() => run('compile'), /Unmanaged folder/);
  run('remove', 'guide');
  assert.equal(readFileSync(file, 'utf8'), text);
});

test('standalone and categorized parents list hidden children in the agent file', (t) => {
  const { run, root } = fixture(t);
  run('create', 'guide', '--visible', 'false');
  run('create', 'parent', '--children', 'guide');
  run('create', 'sibling', '--category', 'tools');
  const file = join(root, 'parent', 'SKILL.md');
  const skill = frontmatter(readFileSync(file, 'utf8'));
  for (const categorized of [false, true]) {
    if (categorized)
      skill.doc.setIn(['metadata', 'skillhub-category'], 'tools');
    writeFileSync(file, render(skill));
    const base = run('compile').match(/Temporary output: (.+)/)[1];
    const read = (path) => readFileSync(join(base, path), 'utf8');
    assert.match(
      read('AGENTS.md'),
      categorized ? /parent \[guide\]/ : /\(\+ guide\)/,
    );
    assert.doesNotMatch(read('AGENTS.md'), /- guide \(file:/);
    assert.match(read('skills/parent/SKILL.md'), /\[guide\]\(/);
    assert.match(read('skills/_assets/guide/index.md'), /\[parent\]\(/);
    if (categorized)
      assert.match(read('skills/sibling/SKILL.md'), /\(\+ parent \[guide\]/);
  }
});
