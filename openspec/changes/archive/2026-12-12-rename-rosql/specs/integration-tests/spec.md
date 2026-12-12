# Spec Delta

## MODIFIED Requirements

### Requirement: Live catalog and query checks
Against each live server, as a user granted only read access, the suite SHALL observe the fixture database or schema from `show_databases`, the fixture table from `show_tables`, a `CREATE TABLE` statement from `show_create_table`, and the fixture row from `run_select_query`. One of those queries SHALL also be run through the `rosql` process.

#### Scenario: MySQL fixture row
- **WHEN** the live MySQL checks run
- **THEN** `run_select_query` for `app.users` returns the fixture name

#### Scenario: Postgres fixture row
- **WHEN** the live Postgres checks run
- **THEN** `run_select_query` for `app.users` returns the fixture name

#### Scenario: CLI process
- **WHEN** the integration command runs a query through `rosql`
- **THEN** the process stdout contains the fixture name and the exit code is 0
