#!/usr/bin/env node
import { Command, CommanderError, Option } from 'commander';
import { dirname } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import { tagOptions } from './tags.js';
import { commandHelp } from './help.js';
import { installedSkills } from './tree.js';
import { lock } from './lock.js';
import { archiveCommands, archiveLibrary } from './archive.js';
import { autoUpdate } from './auto-update.js';
import { startLog } from './update-log.js';

const cli = new Command()
  .name(Object.keys(pkg.bin)[0])
  .description(pkg.description)
  .version(pkg.version)
  .configureHelp({ showGlobalOptions: true })
  .addHelpCommand(true)
  .showHelpAfterError('Run with --help for usage.')
  .exitOverride();

import { cleanOrphans } from './work.js';
import { libraryRoot } from './home.js';
import {
  scan,
  create,
  add,
  remove,
  validate,
  recordRevision,
} from './library.js';
cli.option(
  '--home <dir>',
  'base directory for skills/ and config.json (default: SKILL_INSTALLER_HOME or ~/.skill-installer)',
);
const root = () => libraryRoot(cli.opts().home);
let unlock;
let finishLog;
let archive = false;
if (process.platform === 'win32')
  cli.option(
    '--auto-update-skills [true|false]',
    'Windows: show status, enable or disable automatic skill updates at login and every 12 hours',
  );
let updated = false;
cli
  .option(
    '--installed-skills',
    'standalone view of the library tree, projected visibility and last update times (read only)',
  )
  .option(
    '--verbose',
    'with --installed-skills, show full timestamps, relationships and visibility details',
  )
  .option(
    '--no-publish',
    'skip automatic compilation after add, update or remove',
  )
  .hook('preAction', async (_, cmd) => {
    const auto = cli.opts().autoUpdateSkills;
    if (
      auto !== undefined &&
      (cmd !== cli ||
        cli.opts().installedSkills ||
        ![true, 'true', 'false'].includes(auto))
    )
      cli.error(
        'Use --auto-update-skills alone, optionally with true or false.',
      );
    if (cli.opts().verbose && !cli.opts().installedSkills)
      cli.error('Use --verbose with --installed-skills.');
    if (cmd === cli) {
      const changesAutostart = typeof auto === 'string';
      if (cli.args.length || (!cli.opts().installedSkills && !changesAutostart))
        return;
    } else if (cli.opts().installedSkills)
      cli.error('Use --installed-skills without a subcommand.');
    if (cmd.name() === 'update' && cmd.opts().log) finishLog = startLog(root());
    unlock = await lock(root());
    if (cmd !== cli) cleanOrphans(root());
  })
  .hook('postAction', (_, cmd) => {
    archive = archiveCommands.includes(cmd.name()) && !cmd.opts().dryRun;
    const changed = ['create', 'add', 'remove'].includes(cmd.name()) || updated;
    if (cmd.name() === 'create' || !cli.opts().publish) {
      if (changed) {
        const home = cli.opts().home ? ' --home "' + dirname(root()) + '"' : '';
        console.log(
          'To sync your changes, run: ' + cli.name() + home + ' compile',
        );
      }
    } else if (changed || cmd.name() === 'update') {
      try {
        const results = refresh(root());
        if (cmd.name() === 'add')
          console.log(
            'Library ' +
              root() +
              ' (' +
              results.filter((r) => !r.temporary).length +
              ' registered targets)',
          );
        for (const result of results) report(result);
      } catch (error) {
        throw new Error(
          'Library saved at ' +
            root() +
            '. Sync failed: ' +
            error.message +
            '. Resolve the conflict and run compile, without repeating ' +
            cmd.name() +
            '.',
        );
      }
    }
  });
function report({ id, warnings }) {
  for (const msg of warnings) console.error('Warning: ' + msg);
  console.log(id);
}
tagOptions(
  cli
    .command('create <name>')
    .description(
      'Create an independent library skill without a source. Edit SKILL.md, then run compile.',
    ),
).action((name, opts) => report(create(root(), name, opts)));
tagOptions(
  cli
    .command('add <source>')
    .description(
      'Import one skill folder and compile. Accepts a folder, SKILL.md, ZIP, tarball, HTTP(S) URL, github:owner/repo, git:URL, npm:package or composer:vendor/package. Each source + main must be unique.',
    ),
)
  .option(
    '--ref <ref>',
    'Git branch or tag saved in the source address. Defaults to the repository default branch.',
  )
  .action((source, opts) =>
    withSources(root(), async (load) => {
      const d = await load(source, opts);
      report(add(root(), d.path, d.options));
    }),
  );
import { withSources } from './download/index.js';
import { find } from './library.js';
cli
  .command('update [name]')
  .description(
    'Compare skill files when the source hash changes. Keep the date for unchanged content. Fill missing dates from SKILL.md modification times, including independent skills. Continue after individual failures, then compile the whole library once.',
  )
  .option(
    '--force',
    'replace local edits even when the source hash is unchanged',
  )
  .option(
    '--log',
    'also save output, errors and exit code to a dated file in this home’s TEMP logs directory',
  )
  .action((id, { force }) =>
    withSources(root(), async (load) => {
      const items = scan(root());
      validate(items, false);
      for (const item of id ? [find(items, id)] : items) {
        try {
          const d =
            item.meta.source &&
            (await load(
              item.meta.source,
              force ? { ...item.meta, hash: undefined } : item.meta,
            ));
          if (!d?.changed) {
            if (recordRevision(item)) {
              updated = true;
              console.log(item.id + ' date restored from SKILL.md');
            } else if (d) console.log(item.id + ' unchanged');
          } else {
            const result = add(root(), d.path, d.options, item, items);
            report({
              id: item.id + (result.unchanged ? ' unchanged' : ' updated'),
              warnings: result.warnings,
            });
            if (!result.unchanged || result.recorded) updated = true;
          }
        } catch (error) {
          console.error(item.id + ': ' + error.message);
          process.exitCode = 1;
        }
      }
    }),
  );
cli
  .command('list')
  .description(
    'List library names, native visibility and library folders. Use --installed-skills for the tree.',
  )
  .action(() => {
    const errors = [];
    for (const x of scan(root(), { errors }))
      console.log(
        x.id,
        x.enabled ? (x.visible ? 'visible' : 'hidden') : 'disabled',
        x.dir,
      );
    if (errors.length) throw Error(errors.join('\n'));
  });
cli
  .command('validate')
  .description(
    'Check YAML, duplicate names and sources, child cycles and missing links. Missing children fail validation. Missing related skills warn.',
  )
  .action(() => {
    const errors = [];
    const items = scan(root(), { errors });
    report({
      id: items.length + ' skills validated',
      warnings: validate(items, true, errors),
    });
  });
cli
  .command('remove <name>')
  .description(
    'Permanently delete the skill folder from the library and compile. Clear related links. Removing a child stops for explicit approval before clearing parent links.',
  )
  .addOption(new Option('--confirm').hideHelp())
  .action((id, opts) => console.log(remove(root(), id, opts.confirm)));

cli
  .command('compile')
  .description(
    'Rebuild enabled skills and agent sections from local files, without fetching sources. Use configured targets or TEMP.',
  )
  .option('--dry-run', 'preview changes without writing to the target')
  .action((opts) => {
    for (const result of refresh(root(), opts)) report(result);
  });
import { install, refresh } from './installer/index.js';
cli
  .command('install <target>')
  .description(
    'Publish enabled library skills to one explicit skills directory. Does not fetch sources.',
  )
  .option(
    '--agent <file>',
    'insert or update only the Skill Installer section in an existing Markdown file outside the library and target',
  )
  .option('--dry-run', 'preview changes without writing to the target')
  .option(
    '--register',
    'save this target and optional agent file in HOME/config.json for future builds',
  )
  .action((target, opts) => report(install(root(), target, opts)));
// Set only on the root after creating subcommands, which inherit argument policy.
cli
  .allowExcessArguments()
  .action(({ installedSkills: show, verbose, autoUpdateSkills }) => {
    if (cli.args.length) cli.unknownCommand();
    if (autoUpdateSkills !== undefined)
      return autoUpdate(root(), autoUpdateSkills);
    if (show) report(installedSkills(root(), verbose));
    else cli.help();
  });
commandHelp(cli, root);
try {
  if (process.argv.length === 2) cli.outputHelp();
  else await cli.parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : 2;
  } else {
    console.error(error.message);
    process.exitCode = 1;
  }
} finally {
  if (archive) archiveLibrary(root());
  unlock?.();
  finishLog?.(process.exitCode ?? 0);
}
