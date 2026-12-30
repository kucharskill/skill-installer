#!/usr/bin/env node
import { Command, CommanderError, Option } from 'commander';
import { dirname } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const cli = new Command()
  .name(pkg.name)
  .description(pkg.description)
  .version(pkg.version)
  .showHelpAfterError('Run with --help for usage.')
  .exitOverride();

import { cleanOrphans } from './work.js';
import { libraryRoot } from './home.js';
import { scan, create, add, remove, validate } from './library.js';
cli.option(
  '--home <dir>',
  'base directory for skills/ and config.json (default: SKILL_INSTALLER_HOME or ~/.skill-installer)',
);
const root = () => libraryRoot(cli.opts().home);
let updated = false;
cli
  .option('--no-publish', 'skip automatic publication')
  .hook('preAction', () => cleanOrphans(root()))
  .hook('postAction', (_, cmd) => {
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
function options(command) {
  return command
    .option('--description <text>')
    .option('--category <list>')
    .option('--type <type>', 'declare a category with --type category')
    .option('--priority <level>')
    .option('--children <list>')
    .option('--related <list>')
    .option('--visible <boolean>')
    .option('--enabled <boolean>');
}
function report({ id, warnings }) {
  for (const msg of warnings) console.error('Warning: ' + msg);
  console.log(id);
}
options(
  cli.command('create <name>').description('Create a starter SKILL.md'),
).action((name, opts) => report(create(root(), name, opts)));
options(
  cli
    .command('add <source>')
    .description(
      'Import a folder, ZIP, tarball, URL, github:owner/repo, git:URL, npm:package or composer:vendor/package',
    ),
)
  .option('--name <name>')
  .option('--main <file>', 'relative path to SKILL.md inside source')
  .option('--ref <ref>', 'Git branch or tag')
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
  .description('Refresh one or all imported sources')
  .option(
    '--force',
    'replace local edits even when the source hash is unchanged',
  )
  .action((id, { force }) =>
    withSources(root(), async (load) => {
      const items = scan(root());
      validate(items, false);
      for (const item of id ? [find(items, id)] : items) {
        if (!item.meta.source) continue;
        try {
          const d = await load(
            item.meta.source,
            force ? { ...item.meta, hash: undefined } : item.meta,
          );
          if (!d.changed) console.log(item.id + ' unchanged');
          else {
            report(add(root(), d.path, d.options, item, items));
            updated = true;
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
  .description('List skill names and folders')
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
  .description('Check metadata and dependencies')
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
  .description('Move a skill to .removed')
  .addOption(new Option('--confirm').hideHelp())
  .action((id, opts) => console.log(remove(root(), id, opts.confirm)));

cli
  .command('compile')
  .description('Build configured targets or the temporary output')
  .option('--dry-run', 'preview changes without writing to the target')
  .action((opts) => {
    for (const result of refresh(root(), opts)) report(result);
  });
import { install, refresh } from './installer/index.js';
cli
  .command('install <target>')
  .description('Build for an explicit skills directory')
  .option('--agent <file>', 'existing agent Markdown file')
  .option('--dry-run', 'preview changes without writing to the target')
  .option('--register', 'remember target for future library changes')
  .action((target, opts) => report(install(root(), target, opts)));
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
}
