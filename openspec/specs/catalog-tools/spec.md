# catalog-tools Specification

## Purpose

Lets a caller find its way around a database before querying it: the schemas, the tables in a schema, and one table's columns and keys, with the same JSON on MySQL and Postgres.

## Requirements

### Requirement: List schemas
`list_schemas` SHALL return a JSON array of `{ name }` objects sorted by name: the databases on a MySQL profile, the schemas on a Postgres profile. It SHALL omit system schemas: `information_schema`, `mysql`, `performance_schema`, and `sys` on MySQL; `information_schema`, `pg_catalog`, and schemas starting with `pg_toast` or `pg_temp` on Postgres.

#### Scenario: MySQL
- **WHEN** a MySQL server has databases `app`, `mysql`, and `information_schema` and a client calls `list_schemas`
- **THEN** the result is `[{ "name": "app" }]`

#### Scenario: Postgres
- **WHEN** a Postgres database has schemas `public`, `app`, and `pg_catalog` and a client calls `list_schemas`
- **THEN** the result is `[{ "name": "app" }, { "name": "public" }]`

### Requirement: List tables
`list_tables` SHALL take a required string `schema` and return a JSON array of `{ name, type }` objects sorted by name. `type` SHALL be `table`, `view`, `materialized_view`, or `foreign_table`. A partitioned Postgres table SHALL be `table`. A schema that does not exist SHALL fail as an invalid parameter naming the schema.

#### Scenario: Table and view
- **WHEN** schema `app` holds table `users` and view `active_users`
- **THEN** the result is `[{ "name": "active_users", "type": "view" }, { "name": "users", "type": "table" }]`

#### Scenario: Unknown schema
- **WHEN** a client calls `list_tables` with `schema` set to `missing`
- **THEN** the call fails as an invalid parameter and the message names `missing`

### Requirement: Describe table
`describe_table` SHALL take a required string `table` written `schema.table` and return `{ schema, table, columns, primary_key, indexes, foreign_keys }`. A table that does not exist SHALL fail as an invalid parameter naming it. A view SHALL return its columns with empty `primary_key`, `indexes`, and `foreign_keys`.

#### Scenario: Unknown table
- **WHEN** a client calls `describe_table` with `table` set to `app.missing`
- **THEN** the call fails as an invalid parameter and the message names `app.missing`

#### Scenario: View
- **WHEN** a client describes view `app.active_users`
- **THEN** `columns` lists the view's columns and the other lists are empty

### Requirement: Describe table columns
`columns` SHALL list every column in table order as `{ name, type, nullable, default, comment }`. `type` SHALL be the dialect's full type text, such as `varchar(255)` or `character varying(255)`. `nullable` SHALL be a boolean. `default` and `comment` SHALL be the text of the default expression and the comment, or `null` when unset.

#### Scenario: Column details
- **WHEN** `app.users` has `id` as a non-null integer primary key and `email` as a nullable `varchar(255)` with comment `login`
- **THEN** `columns` holds `id` with `nullable` false and `email` with `nullable` true and `comment` `login`, in that order

### Requirement: Describe table keys
`primary_key` SHALL be the primary key's column names in key order, or an empty array. `indexes` SHALL list every index except the primary key's as `{ name, columns, unique }`, with `columns` in index order and an expression written as its text. `foreign_keys` SHALL list `{ name, columns, references: { table, columns } }`, with `references.table` written `schema.table`.

#### Scenario: Keys
- **WHEN** `app.orders` has primary key `id`, a unique index `orders_number` on `number`, and foreign key `orders_user` from `user_id` to `app.users(id)`
- **THEN** `primary_key` is `["id"]`, `indexes` is `[{ "name": "orders_number", "columns": ["number"], "unique": true }]`, and `foreign_keys` is `[{ "name": "orders_user", "columns": ["user_id"], "references": { "table": "app.users", "columns": ["id"] } }]`

### Requirement: Catalog reads are bound
Schema and table names SHALL reach the database as bound parameters or quoted identifiers, never as unquoted SQL text.

#### Scenario: Quote in a schema name
- **WHEN** a client calls `list_tables` with `schema` set to `app' OR '1'='1`
- **THEN** the call fails as an invalid parameter or returns no tables, and no other schema's tables are returned
