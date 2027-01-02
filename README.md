# Skill Installer

Build a local collection of agent skills from local folders, repositories and packages. Keep one copy of a shared skill and link to it from multiple categories.

## Try a local build

Use Node.js 22.12 or later with npm, or run `bunx --bun @lkucharski/skill-installer@latest --help` with Bun. Start with a fresh `.tmp/demo` directory.

```sh
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo create guide --description "Review a web application."
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo validate
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo compile
```

Open `skills/guide/SKILL.md` under the temporary directory printed by `compile`. The generated `AGENTS.md` lists the guide as a standalone skill. Run the same compile command again to see `0 changes`. These commands leave agent profiles untouched.

## Inspect visibility before making changes

Run `npx -y --prefer-online @lkucharski/skill-installer@latest --installed-skills` for the default library or `npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo --installed-skills` for the example. The tree shows how the library would compile. It does not write files, fetch sources or check whether a target is up to date.

- **native** means a native `SKILL.md`. **hidden** means a document accessible by links.
- **AGENTS** identifies a direct entry in the agent file. **listed** names a skill in another entry. **described** means its name appears in a native skill description. A hidden skill can still appear in these places.
- The date shows when the skill was created, imported or last updated with different content (UTC). Add `--verbose` to `--installed-skills` for full timestamps and placement details. For older entries without `skillhub-updated-at`, the tree uses the library `SKILL.md` modification time as an estimate. The next successful `update` records it if the skill needs no replacement. Subsequent checks and builds preserve the recorded date.

Run `npx -y --prefer-online @lkucharski/skill-installer@latest --help` for all metadata tags and `npx -y --prefer-online @lkucharski/skill-installer@latest <command> --help` for command options. Before making changes, agents should discuss the effects on visibility with the user.

## Choose the home directory

Skill Installer uses one home directory for the library and agent paths. The first available setting wins.

1. `--home <dir>` accepts an absolute path or a path relative to the current directory.
2. `SKILL_INSTALLER_HOME` accepts an absolute directory. An empty value selects the default.
3. The default is `~/.skill-installer`.

For example, `--home E:/SkillData` selects `E:/SkillData/skills/` and `E:/SkillData/config.json`. To use an existing `./skills` directory, pass `--home .`.

## Choose the output

Run `compile` to rebuild configured targets or `compile --dry-run` to preview the plan. The same destination rules apply after `add`, `remove` and `update` unless you pass `--no-publish`.

- With no configured targets, the CLI prints a stable directory under the system temporary folder. It contains `skills/` and an `AGENTS.md` initialized with the generated section. Subsequent builds preserve text outside that section. On Windows the default home uses `%TEMP%/skill-installer/default/` under the temporary directory seen by Node. Launchers can override `TEMP`, so use the printed path. Other homes use a short hash of the home path. On Unix the parent directory includes the user ID. Temporary output can be cleared by the operating system.
- With targets, the CLI uses only the configured paths. An optional agent file must already exist. The CLI inserts or replaces its own section and preserves surrounding text. A missing file never redirects output to the temporary directory.
- The compiler resolves Markdown links against the document and installed files first. For external GitHub files it builds links using the downloaded commit. For packages and archives without a direct file URL it prints the source and relative path as text. Local sources use the original local path. If no location can be derived, the label remains. The compiler does not contact external resources to verify links.
- Generated skills use absolute paths. If you move a target, rebuild the skills for the new location.

## Import and update

The library uses `--name` when supplied and the skill's YAML `name` otherwise. This name identifies the skill in commands, links, output folders and agent files. Names must be unique, including disabled skills. Use `add <source> --name <new-name>` to resolve a name conflict. A source and its `--main` file can be imported only once, regardless of the name. Use `update <name>` for an existing import. Edit the source library and treat compiled files as generated output.

```sh
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo add https://github.com/statelyai/skills/tree/main/skills/xstate-v5
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo list
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo update xstate-v5
```

Git imports require Git on PATH. The example downloads the repository and copies the selected folder with its resources. Use a public repository URL with `--ref feature/example --main skills/demo/SKILL.md` for a branch containing a slash. A direct HTTP link to a raw `SKILL.md` downloads only that file.

| Source | Example input for add |
| --- | --- |
| Local folder | `./my-skill` |
| Local archive | `./release.zip --main bundle/demo/SKILL.md` |
| Git over HTTPS | `https://example.org/team/project.git --main skills/demo/SKILL.md` |
| npm | `npm:@team/package@latest --main skills/demo/SKILL.md` |
| Composer | `composer:vendor/package --main skills/demo/SKILL.md` |

Paths in ordinary archives include any top-level folder. For GitHub source archives and registry packages the installer strips a single enclosing folder. Use lowercase letters, digits and hyphens. Names can contain up to 64 characters.

Imported YAML records `skillhub-source`, `skillhub-main` and `skillhub-hash` in `metadata`. Updates check the Git commit, npm integrity, Composer reference or GitHub release digest when available. For ordinary archives, the CLI compares the downloaded bytes by SHA-256 before extraction. It hashes local skill folders directly. If the hash stays the same, local edits remain in place. Skills without a source are compiled from the library.

When the source hash changes, the CLI compares each skill folder separately. It checks file paths, file contents and the author's YAML, ignoring `metadata.skillhub-*` in the main `SKILL.md`. If the files match, it records the new hash, keeps `skillhub-updated-at` and reports `unchanged`. Otherwise it replaces the folder, preserves local Skill Installer settings and reports `updated`. A commit that changes one skill in a shared repository advances only that skill's date.

Run `update` without a name to check every import. Failures are reported per skill. Multiple skills can share one download. After processing the queue, `update` rebuilds the entire library once, even when sources are unchanged or individual downloads fail. Use `compile` to publish local edits without checking sources.

Use `update guide --force` to restore one import or `update --force` to compare every import regardless of its saved hash. Identical folders keep their dates. Replacing a folder discards local edits and extra files. If a download or validation fails, the previous copy stays in place and the queue continues. Standalone skills keep their local content and participate in the final build.

Downloads and builds use a temporary `work/` folder for the selected home. Each command cleans up its own files and checks for abandoned work from earlier runs. A preview uses scratch space and leaves agent files and skill targets untouched.

## Git history

If Git is available and `HOME/skills/.git` is a directory, `create`, `add`, `remove`, `update` and `compile` run `git add -A` and commit pending changes as `Skill Installer: update library`. This includes manual edits and new files that Git tracks or allows, even when an update finds no new content. Set up `.gitignore` before using this feature. Git hooks run normally, including any automatic push you configured.

The CLI never initializes a repository or pushes directly. Dry runs skip archiving. A clean library produces no commit. Conflicts, ongoing Git operations and Git errors produce warnings without changing the command's exit code. If a commit fails, changes may remain staged.

## Update logs

Run `update --log` to keep a copy of the CLI output, errors and exit code
alongside the normal terminal output. Each run creates a file such as
`logs/update-20261230-225422.log` using local time. Runs in the same second
get a numeric suffix. Plain `update` creates no log.

Logs use the same temporary directory as the library preview, even when
you publish to agent directories. On Windows the default location is
`%TEMP%\skill-installer\default\logs`. Custom homes have separate directories.
Launchers can set different temporary directories. The operating system
may clear these files at any time.

## Automatic updates on Windows

Only one command can change a given home at a time. If another writer
is active, the command exits immediately. You can still inspect the library.

Automatic updates are off by default. To enable them for the current home, run

```sh
npx -y --prefer-online @lkucharski/skill-installer@latest --auto-update-skills true
```

This copies the Windows x64 helper into your home directory and registers
it for your Windows account. It runs `update --log` on startup, including at sign-in,
then every 12 hours. It uses `chub bunx --bun` when available and otherwise
uses `npx` to run the latest package. If the CLI cannot start, no log is created.

Run `--auto-update-skills` without a value to check registration, running
status and the latest log in the current TEMP directory. Use `false` to stop the helper and
remove its startup entry and executable. Use `true` again to refresh the
helper after upgrading. Pass the same `--home` for a custom library.

## Organize and compile

**Do not manually edit imported content.** For skills with `skillhub-source`, edit only local Skill Installer settings in the library copy of `SKILL.md`. Leave source, main, hash and updated-at to the CLI. Change the author's content, scripts and supporting files upstream. For an independent skill made with `create`, edit the library files directly. Never edit generated copies.

After importing XState, add these fields under `metadata` in the independent `guide` skill. Keep its other fields intact. Run `validate`, then `compile --dry-run` and `compile`.

```yaml
  skillhub-category: "web, 3d"
  skillhub-children: xstate-v5
  skillhub-instructions: |
    Prefer local project configuration.
    Use the project's installed version.
```

Add `skillhub-instructions` to the library copy to put Markdown under **Local instructions** immediately after the compiled YAML. Updates preserve your instructions and ignore this field in upstream files.

Set `skillhub-global-rules: true` in the same `metadata` block to print the skill name, description and optional local instructions before the catalog in each managed agent file. The full body stays in the compiled skill. Rules follow priority and then name. Hidden skills can contribute rules. The catalog skips separate Mandatory and Standalone entries for these skills. Native visibility, category membership and links stay unchanged.

Set the flag to `false` or remove it to stop printing the rule. Disabling the skill also removes its rule. Only the local library can opt in. Updates preserve the flag and ignore upstream values.

Set `skillhub-visible: "false"` on XState if you want to reach it through the guide or category. Rebuild with `compile` or preview registered targets with `compile --dry-run`.

- Pass comma-separated category names to `--category` and skill names to `--children` or `--related`. Use `--priority mandatory`, `high`, `medium` or `low`.
- Use `--visible false` for a shared skill that should be reached through links. It compiles to `_assets/<name>/index.md`. Use `--enabled false` to omit a skill.
- Use `validate` to check the library. Missing children fail validation but allow a partial build with warnings while you add the remaining skills. Resolve cycles and duplicate names before building.
- The compiler considers a contents list when the author’s text exceeds 200 lines and at least three headings share a level. The compiler keeps the author's navigation. It adds a separate outline with a reading hint and a divider when no single list, table or paragraph covers at least 70% of the headings on the first qualifying level. A section counts if that block links to it or to at least 70% of its direct subsections. Repeated links count once. Sections longer than the same threshold expand recursively. Each long section with at least two subsections needs 70% coverage of its own direct children, even when the main navigation is complete. Generated ranges use the final file’s line numbers, starting at 1. Each section includes its subsections and ends before the next heading at the same or a higher level.
- `remove <name>` permanently deletes the skill folder from the library and clears references from related skills, including disabled ones. If any parent includes the skill as a child, the command lists the parents and asks for confirmation before changing any files. Commit or back up any work you want to keep before removal. The automatic Git commit records the deletion and cannot recover uncommitted edits.
- When you supply `--description`, the compiled YAML, agent file and related entries use your description. A different original description appears under **Author description** at the start of the skill. Generated links use the library name. Included skills take precedence over other related skills. The compiler also links back to categories and parents, listing each destination once.
- The agent file defines `{skills}` once per target. To read `(file: {skills}/guide/SKILL.md)`, substitute the directory shown above the lists. Links inside skills still use absolute paths.
- Visible mandatory skills get their own path and description in the agent file unless they appear as global rules. Categories list members and their children with priorities. Each category replaces names already listed individually above with one shared note. Names mentioned only in a list such as `(+ a, b)` can appear in other categories. The category files retain all their links.
- Agent files show the full list after deduplication. Native descriptions and linked skill descriptions fit the list into 1024 characters, for example `(+ a and 3 more)`. When even the count needs room, the compiler shortens the displayed description and adds `... (+ 4 more)`. The source text stays intact.
- Mandatory categories keep their lists in the mandatory group. Those printed as global rules keep their lists under Categories. Removing a custom category leaves its members assigned, so the compiler generates a category for them. An empty generated category disappears. A custom category without members or active children appears as an ordinary skill.

## Preview an agent directory

```sh
npx -y --prefer-online @lkucharski/skill-installer@latest --home .tmp/demo install .tmp/demo/preview --dry-run
```

The preview shows the folder plan and the proposed agent section. Add `--agent path/to/AGENTS.md` to check an existing Markdown file outside the library and target. Agent builds use absolute links. Review any imported instructions and scripts before enabling them.

Omitting `--dry-run` writes to the selected target. Add `--register` to remember it for future `add`, `update` and `remove` commands. Keep the home directory's `config.json` private. It stores only absolute paths. Each target has its own optional agent file.

```json
{
  "targets": [
    { "target": "E:/Agent/skills", "agent": "E:/Agent/AGENTS.md" },
    { "target": "E:/Other/skills" }
  ]
}
```

You can also edit this file directly. The next compile or automatic publication uses the paths immediately. Removing or changing a path leaves the old copies and instructions in place. Use `compile --dry-run` to preview changes.

Skill Installer manages entire folders marked with `metadata.skillhub-origin: skill-installer` in `<name>/SKILL.md` or `_assets/<name>/index.md`. A rebuild replaces changed folders and removes obsolete ones, including local edits and extra files inside them. Keep your changes in the library. Unmarked folders stay untouched. A name collision stops the build for that target. Use a separate target for each library.
