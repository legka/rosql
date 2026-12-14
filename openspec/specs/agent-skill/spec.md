# agent-skill Specification

## Purpose

Gives AI agents one skill file that teaches them to use rosql through the CLI or the MCP tools, shipped with the release so the installed skill matches the installed binaries.

## Requirements

### Requirement: One skill file
The repository SHALL keep the skill at `skills/rosql/SKILL.md` and SHALL NOT keep another copy. The file SHALL start with `name` and `description` frontmatter.

#### Scenario: Single copy
- **WHEN** the repository is searched for files named `SKILL.md` outside `skills/` and gitignored directories
- **THEN** none is a rosql skill

### Requirement: Skill ships with the CLI
`rosql print-skill` SHALL print the skill file bundled into `dist/cli.cjs` on stdout and exit 0. It SHALL take no arguments, SHALL NOT read the config file, and SHALL work from a copy of `dist/cli.cjs` in an empty directory.

#### Scenario: Printed from a copy
- **WHEN** `dist/cli.cjs` is copied alone into an empty directory and run as `rosql print-skill`
- **THEN** stdout equals `skills/rosql/SKILL.md` and the exit code is 0

#### Scenario: No config needed
- **WHEN** no config file exists and the user runs `rosql print-skill`
- **THEN** the exit code is 0

### Requirement: Skill covers the CLI and the tools
The skill SHALL name every MCP tool and its CLI command, SHALL say to use the MCP tools when they are available and the CLI otherwise, and SHALL use only the vocabulary in `interface-conventions`. For the config file it SHALL give the rules an agent must follow, including never inventing or printing a password, and SHALL point to `rosql help config` for the full reference instead of repeating it.

#### Scenario: Every tool and command named
- **WHEN** the test suite reads the skill
- **THEN** it contains every tool name and every tool's CLI command name

#### Scenario: Config reference is not copied
- **WHEN** the test suite reads the skill
- **THEN** it contains `rosql help config` and does not contain the full parameter list
