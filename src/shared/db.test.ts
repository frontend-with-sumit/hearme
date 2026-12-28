import { describe, expect, it } from "vitest";

import { isLocalDatabaseUrl } from "./db";

/// Which database client the app uses (spec 0005, task 9 and the amended
/// "DB connection" decision): plain Postgres for this machine, Neon elsewhere.
describe("isLocalDatabaseUrl", () => {
  it.each([
    "postgresql://u:p@localhost:5432/db",
    "postgresql://u:p@127.0.0.1:54330/db?sslmode=disable",
    "postgres://u:p@[::1]:5432/db",
  ])("treats %s as this machine", (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(true);
  });

  it.each([
    "postgresql://u:p@ep-cool-name-123456-pooler.c-9.us-east-2.aws.neon.tech/db",
    "postgresql://u:p@db.example.com:5432/db",
    // A name that only starts with localhost is not this machine.
    "postgresql://u:p@localhost.example.com/db",
    "not a url",
    "",
  ])("sends %j to Neon", (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false);
  });
});
