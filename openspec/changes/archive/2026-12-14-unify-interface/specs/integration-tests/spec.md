# Spec Delta

## MODIFIED Requirements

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
