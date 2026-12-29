#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import pkg from '../package.json' with { type: 'json' };

const cli = new Command()
  .name(pkg.name)
  .description(pkg.description)
  .version(pkg.version)
  .showHelpAfterError('Run with --help for usage.')
  .exitOverride();

import { homedir } from 'node:os';
import { isAbsolute, resolve, parse } from 'node:path';
import { scan, create, add, remove, validate } from './library.js';
cli.option(
  '--library <dir>',
  'override the source library (default: SKILL_INSTALLER_HOME/skills or ~/.skill-installer/skills)',
);
function root() {
  const { library } = cli.opts();
  if (library !== undefined) return resolve(library);
  const home = process.env.SKILL_INSTALLER_HOME?.trim();
  if (!home) return resolve(homedir(), '.skill-installer', 'skills');
  if (
    !isAbsolute(home) ||
    (process.platform === 'win32' && parse(home).root.length === 1)
  )
    throw Error(
      'Set SKILL_INSTALLER_HOME to an absolute directory or use --library.',
    );
  return resolve(home, 'skills');
}
cli
  .option('--no-publish', 'skip explicitly registered targets')
  .hook('postAction', (_, cmd) => {
    if (
      cli.opts().publish &&
      ['add', 'remove', 'update'].includes(cmd.name())
    ) {
      try {
        const results = refresh(root());
        if (cmd.name() === 'add')
          console.log(
            'Library ' +
              root() +
              ' (' +
              results.length +
              ' registered targets)',
          );
        for (const result of results) report(result);
      } catch (error) {
        throw new Error(
          'Library saved at ' +
            root() +
            '. Sync failed: ' +
            error.message +
            '. Resolve the conflict and run sync, without repeating ' +
            cmd.name() +
            '.',
        );
      }
    }
  });
cli
  .command('sync')
  .description('Rebuild registered targets')
  .option('--dry-run')
  .action((opts) => {
    const results = refresh(root(), opts.dryRun);
    if (!results.length) console.log('No registered targets');
    for (const result of results) report(result);
  });
function options(command) {
  return command
    .option('--author <author>', 'author or product slug')
    .option('--title <text>')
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
).action((name, opts) =>
  report(create(root(), name, { author: 'local', ...opts })),
);
options(
  cli
    .command('add <source>')
    .description(
      'Import a folder, ZIP, tarball, URL, github:owner/repo, git:URL, npm:package or composer:vendor/package',
    ),
)
  .option('--name <name>')
  .option('--main <file>', 'relative path to SKILL.md inside source')
  .option('--path <folder>', 'skill folder inside source')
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
  .command('update [id]')
  .description('Refresh one or all imported sources')
  .action((id) =>
    withSources(root(), async (load) => {
      const items = scan(root());
      for (const item of id ? [find(items, id)] : items) {
        if (!item.meta.source) continue;
        try {
          const d = await load(item.meta.source, item.meta);
          if (d.options.hash === item.meta.hash)
            console.log(item.id + ' unchanged');
          else report(add(root(), d.path, d.options, item, items));
        } catch (error) {
          console.error(item.id + ': ' + error.message);
          process.exitCode = 1;
        }
      }
    }),
  );
cli
  .command('list')
  .description('List skill IDs and folders')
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
  .command('remove <id>')
  .description('Move an unreferenced skill to .removed')
  .action((id) => console.log(remove(root(), id)));

import { compile } from './installer/index.js';
cli
  .command('compile')
  .description('Build a portable skill library')
  .option('--out <dir>', 'managed output folder', 'dist')
  .option('--toc <lines>', 'add contents above this line count', Number, 200)
  .action((opts) =>
    report(compile(root(), resolve(opts.out), { limit: opts.toc })),
  );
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
