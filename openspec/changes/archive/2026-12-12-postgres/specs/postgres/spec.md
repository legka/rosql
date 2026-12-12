# Spec Delta

## Purpose

Lets a named profile speak Postgres: catalog inspection instead of MySQL `SHOW`, and a read-only `SELECT` gate that understands Postgres SQL.

## ADDED Requirements

### Requirement: Dialect selection
A profile SHALL read `MYSQL_DIALECT`, or `MYSQL_<NAME>_DIALECT` for a named profile. Unset SHALL mean `mysql`. The values `postgres` and `postgresql` SHALL select Postgres. Any other value SHALL fail the tool call with an error that quotes the value, and SHALL NOT open a pool.

#### Scenario: Unset dialect stays MySQL
- **WHEN** `MYSQL_DIALECT` is unset and a tool call uses the default profile
- **THEN** the server uses the MySQL driver and MySQL statements

#### Scenario: Named Postgres profile
- **WHEN** `MYSQL_PG1_DIALECT` is `postgres` and the call sets `connection` to `pg1`
- **THEN** the server uses the Postgres driver for that profile only

#### Scenario: Bad dialect
- **WHEN** `MYSQL_DIALECT` is `sqlite`
- **THEN** the tool call fails with an invalid-parameter error quoting `sqlite` and no pool is opened

### Requirement: Postgres connection defaults
A Postgres profile SHALL default the port to 5432 and the database name to `postgres`. `MYSQL_PORT` / `MYSQL_<NAME>_PORT` and `MYSQL_DATABASE` / `MYSQL_<NAME>_DATABASE` SHALL override those defaults. TLS settings SHALL use the same `SSL`, `SSL_CA`, and `SSL_REJECT_UNAUTHORIZED` suffixes as a MySQL profile.

#### Scenario: Defaults
- **WHEN** a Postgres profile sets neither port nor database
- **THEN** the pool uses port 5432 and database `postgres`

#### Scenario: Overrides
- **WHEN** `MYSQL_PG1_PORT` is `5433` and `MYSQL_PG1_DATABASE` is `app`
- **THEN** the pg1 pool uses that port and database

### Requirement: Postgres catalog tools
On a Postgres profile, `show_databases` SHALL list schemas and SHALL omit `pg_toast` and `pg_temp` schemas. `show_tables` SHALL treat `database` as a schema name and list relations in that schema. `show_create_table` SHALL require `schema.table` and SHALL return a reconstructed `CREATE TABLE` statement for that relation.

#### Scenario: List schemas
- **WHEN** a client calls `show_databases` on a Postgres profile
- **THEN** the server queries `pg_catalog` for schema names and does not run `SHOW DATABASES`

#### Scenario: List tables in a schema
- **WHEN** a client calls `show_tables` with `database` set to `app` on a Postgres profile
- **THEN** the server lists relations in schema `app`

#### Scenario: Create table requires a schema
- **WHEN** a client calls `show_create_table` on a Postgres profile with `table` set to `users`
- **THEN** the call fails as an invalid parameter asking for `schema.table`

### Requirement: Postgres SELECT validation
On a Postgres profile, `run_select_query` SHALL accept one `SELECT` whose table references are `schema.table`. It SHALL reject other statement types, a second statement, `SELECT INTO`, and dangerous functions including `pg_sleep`, `pg_read_file`, `lo_import`, `lo_export`, and `dblink`. A semicolon that appears only inside a dollar-quoted string SHALL NOT count as a second statement.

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
An accepted statement SHALL run inside `BEGIN READ ONLY` with `statement_timeout` taken from `MYSQL_QUERY_TIMEOUT_MS`. The preflight SHALL be `EXPLAIN (FORMAT JSON)` and SHALL NOT use `EXPLAIN ANALYZE`. A sequential scan or a plan whose estimated rows exceed `MYSQL_QUERY_MAX_EXPLAIN_ROWS` SHALL follow `MYSQL_QUERY_EXPLAIN_MODE`. The JSON envelope SHALL match MySQL `run_select_query`.

#### Scenario: Qualified select runs read-only
- **WHEN** the SQL is `SELECT id FROM app.users` on a Postgres profile
- **THEN** the server starts a read-only transaction, explains the plan as JSON, and runs the select

### Requirement: MySQL profiles stay on the MySQL path
A profile whose dialect is `mysql` SHALL keep `SHOW DATABASES`, `SHOW TABLES`, `SHOW CREATE TABLE`, the MySQL parser, and MySQL `EXPLAIN` rows.

#### Scenario: MySQL profile beside a Postgres profile
- **WHEN** one call uses a MySQL profile and another uses a Postgres profile
- **THEN** the MySQL call still runs `SHOW` statements and does not open a Postgres pool
