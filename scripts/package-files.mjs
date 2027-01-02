import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function packageFiles() {
  return [
    'package.json',
    'LICENSE',
    'bin/skill-installer-updater.exe',
    'src/auto-update.js',
    'src/archive.js',
    'src/lock.js',
    'README.md',
    'src/cli.js',
    'src/compiler/catalog.js',
    'src/compiler/document.js',
    'src/compiler/index.js',
    'src/compiler/markdown.js',
    'src/download/archive.js',
    'src/download/git.js',
    'src/download/github.js',
    'src/download/index.js',
    'src/download/location.js',
    'src/download/registry.js',
    'src/download/resource.js',
    'src/files.js',
    'src/help.js',
    'src/home.js',
    'src/installer/agents.js',
    'src/installer/index.js',
    'src/library.js',
    'src/metadata.js',
    'src/tags.js',
    'src/tree.js',
    'src/update-log.js',
    'src/work.js',
  ].sort();
}

export function checkArchive(cwd, archive) {
  const expected = packageFiles();
  // Some Windows tar builds cannot open Unicode paths passed as arguments.
  const input = readFileSync(archive);
  const actual = execFileSync('tar', ['-tzf', '-'], { input, encoding: 'utf8' })
    .trim()
    .split(/\r?\n/);
  assert.deepEqual(
    actual.sort(),
    expected.map((file) => 'package/' + file),
  );
  for (const file of expected) {
    const content = execFileSync('tar', ['-xOzf', '-', 'package/' + file], {
      input,
    });
    assert.deepEqual(
      content,
      readFileSync(join(cwd, file)),
      'Unexpected contents of ' + file,
    );
  }
  return 'sha512-' + createHash('sha512').update(input).digest('base64');
}
