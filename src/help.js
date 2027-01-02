import { locationRows } from './tree.js';
import { tags } from './tags.js';
import { archiveCommands } from './archive.js';

const consent = `For agents
  Before creating, adding, editing, removing, updating or installing a skill,
  discuss the visibility impact with the user. Cover native skills, agent
  sections, category and parent listings, hidden files and global rules.
  Compare --installed-skills with the proposed changes and wait for approval.`;

const independent = `Independent skills (create, no skillhub-source)
  Edit the content, YAML, scripts and other library files directly.
  Keep name and description. Run compile after edits. Even update --force
  leaves independent content intact.`;

const imports = `Imported skills (add, with skillhub-source)
  Do not manually edit imported content, author YAML, scripts or other files
  in the library. Only edit local skillhub-* settings under metadata.
  Leave source, main, hash and updated-at to the CLI. Make content changes
  upstream, or use create for an independent skill you can edit freely.
  A new source hash or --force triggers a folder comparison. If only the
  hash changed, update records it and preserves the skill date. If content
  differs, update replaces the folder, discarding manual edits and extra
  files while keeping local Skill Installer settings.`;

const editing = `Editing and rebuilding
  HOME below is the Skill Installer directory selected by --home, then
  SKILL_INSTALLER_HOME (absolute), then ~/.skill-installer.
  Edit HOME/skills/<folder>/SKILL.md, never a generated copy. Use list for
  actual folders. Keep YAML name and description. Put skillhub-* keys under
  metadata. Use lowercase letters, digits and single internal hyphens for names
  (1-64 characters, no reserved device names). Use comma-separated names for lists.
  Example for a parent with two children:
    metadata:
      skillhub-category: webdev
      skillhub-children: "tailwindcss-3, tailwindcss-4"
      skillhub-instructions: |
        Check the project's Tailwind version.
  Set skillhub-visible: false on each child to hide its native entry.

  Use add, update and remove to manage sources. Use skillhub-instructions
  for local additions and skillhub-description for a custom description.
  If renaming a skill, fix references too. The library folder keeps its name.
  After manual edits run validate, compile --dry-run, then compile.

Where output goes
  add, remove and update compile automatically unless --no-publish is set.
  create only writes the library. update compiles once even with no changes
  or individual download failures. A failed import keeps its previous copy,
  later imports continue and the command exits nonzero.
  compile uses HOME/config.json targets. Without targets it generates skills/
  and AGENTS.md in system TEMP. Configured targets only update the marked
  section of an existing agent file when specified. Other text is preserved.
  Output uses absolute paths. Changed or obsolete managed folders are replaced
  or removed. A conflicting unmanaged folder blocks that target.
  install publishes the current library to a skills folder. Use add to import.

How visibility works
  Only enabled skills compile. Visibility controls native discovery separately
  from links and global rules. Hidden skills can be read through links.
  The agent section lists visible Mandatory skills first, then Categories,
  then Standalone skills. Lists use (+ a, b) and group children in [].
  Agent lists have no 1024-character limit. In (file: {skills}/name/SKILL.md),
  replace {skills} with the target directory printed above the lists.
  Repeated names may be summarized. A category without a definition is
  generated while members exist. Removing its definition keeps memberships.
  Native descriptions list children even when the parent belongs to a
  category. Categories list members and their children. Both append whole
  names, including hidden skills. At 1024 characters, the list shows how many
  names were omitted, e.g. (+ a and 3 more). If necessary the compiler shortens
  the description to fit "... (+ 4 more)". The library stays unchanged.
  Included skills and Other related skills show the same descriptions as YAML.
  Documents link back to categories and parents. Duplicate links appear once.

Reading --installed-skills
  Dates use YYYY-MM-DD (UTC). Source labels distinguish local (independent)
  from folder imports, github, git, npm, composer, zip, tar.gz and http.
  Only high and mandatory priorities have labels. Generated categories
  are extra native entries outside the library counts.
  native / hidden    Native skill / linked document under _assets
  AGENTS / listed    Direct agent entry / name in the (+ ...) list
  described          Named in a native description
  listed and described refer to the parent unless another name is shown.
  Use --installed-skills --verbose for full UTC timestamps and these details:
  as skill           Native entry, even without a separate agent listing
  hidden: _assets    Linked document, no native entry
  section: ...       Direct listing or global rules in the agent file
  listed in webdev   Name in the webdev listing, without its own link there
  description of X   Name appended to the native description of X
  related: X         Optional link in the document, no parent relationship
  Example: a hidden tailwindcss-3 under tailwindcss in webdev can appear
  in the webdev listing and in both the webdev and tailwindcss descriptions.`;

function reference(helper) {
  const lines = ['Library tags under metadata (YAML)'];
  for (const [key, { arg, addOnly, text }] of Object.entries(tags)) {
    const source = arg
      ? '--' + key + ' on ' + (addOnly ? 'add' : 'create/add')
      : ['source', 'hash', 'updated-at'].includes(key)
        ? 'automatic'
        : 'edit YAML';
    lines.push(
      '  skillhub-' + key + ' (' + source + ')',
      '    ' + helper.boxWrap(text, 72).replaceAll('\n', '\n    '),
    );
  }
  lines.push(
    '  skillhub-origin (output only)',
    '    skill-installer marks managed folders. Other skillhub-* tags stay in the library.',
  );
  return lines.join('\n');
}

const history = `Git history
  With Git available and a .git directory in HOME/skills, create, add,
  remove, update and compile automatically commit all changes, including
  manual edits. Git hooks run normally, including configured pushes.
  Dry runs skip commits. Git errors warn without changing the exit code.`;

export function commandHelp(cli, root) {
  const paths = () => {
    try {
      return '\n' + locationRows(root()).join('\n');
    } catch (error) {
      return '\nCannot show configured paths: ' + error.message;
    }
  };
  cli.addHelpText('after', paths);
  cli.addHelpText(
    'after',
    () =>
      '\n' +
      [
        consent,
        independent,
        imports,
        editing,
        history,
        reference(cli.createHelp()),
        'Run ' +
          cli.name() +
          ' <command> --help for its arguments and options.',
      ].join('\n\n'),
  );
  for (const command of cli.commands) {
    command.addHelpText('after', paths);
    if (
      ['create', 'add', 'update', 'remove', 'install'].includes(command.name())
    )
      command.addHelpText('after', '\n' + consent);
    if (['create', 'update'].includes(command.name()))
      command.addHelpText('after', '\n' + independent);
    if (['add', 'update'].includes(command.name()))
      command.addHelpText('after', '\n' + imports);
    if (archiveCommands.includes(command.name()))
      command.addHelpText('after', '\n' + history);
    command.addHelpText(
      'after',
      '\nSee ' +
        cli.name() +
        ' --help for tag effects, visibility and manual edits.',
    );
  }
}
