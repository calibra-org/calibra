import { describe, expect, it } from "vitest";

import { decideSeed, isPreRenameDatabase, parseExistsOutput } from "../src/core/migrate";

/**
 * The seed gate trusts the database over spin's own `seeded` flag: a recreated volume must reseed
 * even when the flag says otherwise, and the flag is only a fallback when the probe can't answer.
 */
describe("decideSeed", () => {
    it.each([
        { probe: false, flag: true, expected: { action: "seed", staleFlag: true } },
        { probe: false, flag: false, expected: { action: "seed", staleFlag: false } },
        { probe: true, flag: true, expected: { action: "skip", adoptFlag: false } },
        { probe: true, flag: false, expected: { action: "skip", adoptFlag: true } },
        { probe: null, flag: true, expected: { action: "skip-unverified" } },
        { probe: null, flag: false, expected: { action: "seed", staleFlag: false } },
    ] as const)("probe=$probe flag=$flag", ({ probe, flag, expected }) => {
        expect(decideSeed(probe, flag)).toEqual(expected);
    });
});

describe("parseExistsOutput", () => {
    it.each([
        ["t\n", true],
        ["f", false],
        ["  t  ", true],
        ["some notice\nf\n", false],
        ["", null],
        ['ERROR:  relation "tenants" does not exist', null],
    ])("%j → %s", (output, expected) => {
        expect(parseExistsOutput(output)).toBe(expected);
    });
});

/**
 * A spin whose Postgres volume was initialised before the Raayti rename lacks the new superuser or
 * database; only those two errors stop the bring-up, anything else falls through to the normal path.
 */
describe("isPreRenameDatabase", () => {
    it.each([
        [
            'psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: FATAL:  role "raayti" does not exist',
            true,
        ],
        [
            'psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: FATAL:  database "raayti" does not exist',
            true,
        ],
        ['FATAL:  role "raayti_app" does not exist', false],
        ['service "db" is not running', false],
        ["", false],
    ])("%j → %s", (output, expected) => {
        expect(isPreRenameDatabase(output)).toBe(expected);
    });
});
