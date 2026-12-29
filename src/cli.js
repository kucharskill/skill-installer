#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import pkg from '../package.json' with { type: 'json' };

const cli = new Command()
  .name(pkg.name)
  .description(pkg.description)
  .version(pkg.version)
  .showHelpAfterError('Run with --help for usage.')
  .exitOverride();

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
