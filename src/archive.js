import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';

export const archiveCommands = ['create', 'add', 'remove', 'update', 'compile'];

export function archiveLibrary(root) {
  try {
    const dir = join(root, '.git');
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;

    // Never use the calling repository's index or object store.
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
    for (const key of [
      'GIT_DIR',
      'GIT_WORK_TREE',
      'GIT_COMMON_DIR',
      'GIT_INDEX_FILE',
      'GIT_OBJECT_DIRECTORY',
      'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    ])
      delete env[key];
    function git(...args) {
      const command = ['--git-dir=.git', '--work-tree=.', ...args];
      const result = spawnSync('git', command, {
        cwd: root,
        env,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
      if (result.error) throw result.error;
      if (result.status !== 0)
        throw Error(
          result.stderr.trim() || result.stdout.trim() || 'git ' + args[0] + ' failed',
        );
      return result.stdout;
    }

    // Staging a conflicted file would mark it as resolved.
    if (git('ls-files', '--unmerged', '-z'))
      return console.warn('Warning: Git auto-commit skipped: unresolved conflicts.');
    for (const marker of [
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'REBASE_HEAD',
      'rebase-apply',
      'rebase-merge',
      'sequencer',
      'BISECT_START',
      'index.lock',
    ])
      if (lstatSync(join(dir, marker), { throwIfNoEntry: false }))
        return console.warn('Warning: Git auto-commit skipped: ' + marker);

    git('add', '-A');
    if (git('diff', '--cached', '--name-only', '-z'))
      git('commit', '-m', 'Skill Installer: update library');
  } catch (error) {
    if (error.code !== 'ENOENT')
      console.warn('Warning: Git auto-commit failed: ' + error.message);
  }
}
