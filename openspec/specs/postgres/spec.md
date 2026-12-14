# postgres

## Purpose

Lets a named profile speak Postgres: catalog inspection instead of MySQL `SHOW`, and a read-only `SELECT` gate that understands Postgres SQL.

## Requirements

### Requirement: Dialect selection
A profile SHALL read `dialect` from the config file. Unset SHALL mean `mysql`. The values `postgres` and `postgresql` SHALL select Postgres. Any other value SHALL fail configuration with an error that quotes the value, and SHALL NOT open a pool.

#### Scenario: Unset dialect stays MySQL
- **WHEN** a profile omits `dialect`
- **THEN** the server uses the MySQL driver and MySQL statements

#### Scenario: Named Postgres profile
- **WHEN** section `pg1` sets `dialect` to `postgres` and the call sets `profile` to `pg1`
- **THEN** the server uses the Postgres driver for that profile only

#### Scenario: Bad dialect
- **WHEN** a profile sets `dialect` to `sqlite`
- **THEN** loading the file fails with an error quoting `sqlite` and no pool is opened

### Requirement: Postgres connection defaults
A Postgres profile SHALL default the port to 5432 and the database name to `postgres`. `port` and `database` SHALL override those defaults.

#### Scenario: Defaults
- **WHEN** a Postgres profile sets neither port nor database
- **THEN** the pool uses port 5432 and database `postgres`

#### Scenario: Overrides
- **WHEN** section `pg1` sets `port` to `5433` and `database` to `app`
- **THEN** the pg1 pool uses that port and database

### Requirement: Postgres SELECT validation
On a Postgres profile, `run_query` SHALL accept one `SELECT` whose table references are `schema.table`. It SHALL reject other statement types, a second statement, `SELECT INTO`, and dangerous functions including `pg_sleep`, `pg_read_file`, `lo_import`, `lo_export`, and `dblink`. A semicolon that appears only inside a dollar-quoted string SHALL NOT count as a second statement.

#### Scenario: Dollar quote is one statement
- **WHEN** the SQL contains a semicolon only inside a dollar-quoted string and is otherwise one qualified `SELECT`
- **THEN** validation accepts it as a single statement

#### Scenario: Dangerous function
- **WHEN** the SQL calls `pg_sleep`
- **THEN** the call fails as an invalid parameter and the function is not executed

#### Scenario: Unqualified table
- **WHEN** the SQL is `SELECT * FROM users`
- **THEN** the call fails as an invalid parameter requiring `schema.table`

### Requirement: Postgres SELECT execution
An accepted statement SHALL run inside `BEGIN READ ONLY` with `statement_timeout` taken from the profile's `query_timeout_ms`. The preflight SHALL be `EXPLAIN (FORMAT JSON)` and SHALL NOT use `EXPLAIN ANALYZE`. A sequential scan or a plan whose estimated rows exceed `max_explain_rows` SHALL follow `explain_mode`. The JSON envelope SHALL match MySQL `run_query`.

#### Scenario: Qualified select runs read-only
- **WHEN** the SQL is `SELECT id FROM app.users` on a Postgres profile
- **THEN** the server starts a read-only transaction, explains the plan as JSON, and runs the select

### Requirement: MySQL profiles stay on the MySQL path
A profile whose dialect is `mysql` SHALL use the MySQL driver, the MySQL parser, and MySQL `EXPLAIN` rows, and SHALL NOT open a Postgres pool.

#### Scenario: MySQL profile beside a Postgres profile
- **WHEN** one call uses a MySQL profile and another uses a Postgres profile
- **THEN** the MySQL call uses the MySQL driver and does not open a Postgres pool
