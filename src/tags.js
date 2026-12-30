// Keys are the accepted metadata suffixes. An argument enables the CLI option.
export const tags = {
  name: {
    arg: 'name',
    addOnly: true,
    text: 'Override the original YAML name for commands, output folders and links. Defaults to name. Must be unique, even for disabled skills.',
  },
  description: {
    arg: 'text',
    text: 'Override the original description in output YAML, agent listings and links. A different original appears under Author description in the document.',
  },
  instructions: {
    text: 'Markdown under Local instructions before the author text. Also printed in the agent section when global-rules is true.',
  },
  'global-rules': {
    text: 'true prints the name, description and instructions directly in the agent section even when hidden. Default false. Only enable for trusted rules.',
  },
  enabled: {
    arg: 'boolean',
    text: 'false excludes the skill from all generated output, including rules and links. It stays in the library and can update. Default true.',
  },
  visible: {
    arg: 'boolean',
    text: 'true (default) creates <name>/SKILL.md. false creates _assets/<name>/index.md without a native entry. Links, child lists and global rules can still expose it.',
  },
  priority: {
    arg: 'level',
    text: 'mandatory, high, medium (default) or low. Controls order. Visible mandatory entries always get a Mandatory skills link. Only high and mandatory get priority labels.',
  },
  category: {
    arg: 'list',
    text: 'Join categories by name. Each links to its members, which link back. A visible category lists members and their children in the With: list. They keep native visibility but lose separate Standalone entries unless omitted from the category list.',
  },
  type: {
    arg: 'type',
    text: 'category defines a category with its own text. Without members or enabled children it acts as an ordinary skill. Otherwise omit this tag for ordinary skills.',
  },
  children: {
    arg: 'list',
    text: 'Link component skills in Included skills with Parent skills backlinks. Children keep their own visibility. Child cycles are invalid.',
  },
  'show-children': {
    text: 'false omits child names from this parent’s With: list in the agent section only. Document links and native descriptions remain. Default true.',
  },
  related: {
    arg: 'list',
    text: 'One-way links under Other related skills. Included skills take precedence. No automatic listing in the agent section.',
  },
  source: {
    text: 'Source used by update, including any selected Git ref. Absent for locally authored skills.',
  },
  main: {
    arg: 'file',
    addOnly: true,
    text: 'Path to SKILL.md relative to the source root, e.g. skills/demo/SKILL.md. Defaults to SKILL.md or the path in a GitHub URL.',
  },
  hash: {
    text: 'Source revision or digest used to skip unchanged imports. It does not track library edits.',
  },
  'updated-at': {
    text: 'UTC time of creation, import or successful source replacement (including --force). Checks, failures, edits, compile and install preserve it. For older entries update saves the library SKILL.md modification time if no replacement is needed.',
  },
};

export function tagOptions(command) {
  for (const [key, { arg, addOnly, text }] of Object.entries(tags)) {
    if (arg && (!addOnly || command.name() === 'add'))
      command.option('--' + key + ' <' + arg + '>', text);
  }
  return command;
}
