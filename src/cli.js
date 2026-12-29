#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import pkg from '../package.json' with { type: 'json' };

const cli = new Command()
  .name(pkg.name)
  .description(pkg.description)
  .version(pkg.version)
  .showHelpAfterError('Run with --help for usage.')
  .exitOverride();

import { resolve } from 'node:path';
import { scan, create, add, remove, validate } from './library.js';
cli.option('--library <dir>', 'source library', 'skills');
const root = () => resolve(cli.opts().library);
function options(command) {
  return command
    .requiredOption('--author <author>', 'author or product slug')
    .option('--title <text>')
    .option('--description <text>')
    .option('--category <list>')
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
options(cli.command('add <source>').description('Import a skill directory'))
  .option('--name <name>')
  .action((source, opts) => report(add(root(), source, opts)));
cli
  .command('list')
  .description('List skill IDs and folders')
  .action(() => {
    for (const x of scan(root()))
      console.log(
        x.id,
        x.enabled ? (x.visible ? 'visible' : 'hidden') : 'disabled',
        x.dir,
      );
  });
cli
  .command('validate')
  .description('Check metadata and dependencies')
  .action(() => {
    const items = scan(root());
    report({
      id: items.length + ' skills validated',
      warnings: validate(items),
    });
  });
cli
  .command('remove <id>')
  .description('Move an unreferenced skill to .removed')
  .action((id) => console.log(remove(root(), id)));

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
