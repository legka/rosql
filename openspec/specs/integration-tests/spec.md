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
Against each live server, as a user granted only read access, the suite SHALL observe the fixture schema from `list_schemas`, the fixture table from `list_tables`, the fixture table's columns and primary key from `describe_table`, and the fixture row from `run_query`, and SHALL check that `list_schemas` and `list_tables` return the same shape on both dialects. One of those queries SHALL also be run through the `rosql` process.

#### Scenario: MySQL fixture row
- **WHEN** the live MySQL checks run
- **THEN** `run_query` for `app.users` returns the fixture name

#### Scenario: Postgres fixture row
- **WHEN** the live Postgres checks run
- **THEN** `run_query` for `app.users` returns the fixture name

#### Scenario: Same catalog shape
- **WHEN** `list_tables` runs for schema `app` on both servers
- **THEN** both results are `[{ "name": "users", "type": "table" }]`

#### Scenario: CLI process
- **WHEN** the integration command runs a query through `rosql run-query`
- **THEN** the process stdout contains the fixture name and the exit code is 0
