# integration-tests

## Purpose

Checks the tools and the CLI against MySQL and Postgres processes started in Docker, separate from the mocked unit suite.

## Requirements

### Requirement: Opt-in integration command
`npm run test:integration` SHALL start a MySQL container and a Postgres container, run the live checks, and remove the containers afterwards. `npm test` SHALL NOT start those containers.

#### Scenario: Default suite stays mocked
- **WHEN** `npm test` runs
- **THEN** it does not start a database container

#### Scenario: Integration command uses Docker
- **WHEN** `npm run test:integration` runs and Docker is available
- **THEN** it starts MySQL and Postgres, runs the checks, and removes the containers

### Requirement: Live catalog and query checks
Against each live server, as a user granted only read access, the suite SHALL observe the fixture database or schema from `show_databases`, the fixture table from `show_tables`, a `CREATE TABLE` statement from `show_create_table`, and the fixture row from `run_select_query`. One of those queries SHALL also be run through the `mysql-mcp-cli` process.

#### Scenario: MySQL fixture row
- **WHEN** the live MySQL checks run
- **THEN** `run_select_query` for `app.users` returns the fixture name

#### Scenario: Postgres fixture row
- **WHEN** the live Postgres checks run
- **THEN** `run_select_query` for `app.users` returns the fixture name

#### Scenario: CLI process
- **WHEN** the integration command runs a query through `mysql-mcp-cli`
- **THEN** the process stdout contains the fixture name and the exit code is 0
