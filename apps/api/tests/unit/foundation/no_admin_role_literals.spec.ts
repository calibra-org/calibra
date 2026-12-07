import app from "@adonisjs/core/services/app";
import { test } from "@japa/runner";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

/**
 * Static guard for the multi-shop cutover (`docs/multi-workspace.md` §7, P1-data): a staff row is a
 * membership linked to a global account, so a spec that writes `role: "admin"` straight onto a
 * `users` row builds a row the database refuses, or worse, a shape production never has. Staff in
 * specs come from `createMember({ role })` / `makeUser(...)` (`#tests/helpers/members`), which create
 * the account first.
 *
 * A `role: "admin"` literal is allowed on a line that calls `createMember(` or `makeUser(`, in the
 * helper itself, and in the files listed in {@link ALLOWLIST}, each with its reason.
 */
const ROLE_ADMIN_RE = /role\s*:\s*["']admin["']/;
const ALLOWED_CALLS = ["createMember(", "makeUser("];

/** Files that deliberately write the literal, relative to `tests/`. */
const ALLOWLIST = new Map<string, string>([
    ["helpers/members.ts", "the helper that turns a member role into an account plus a membership"],
    ["unit/foundation/no_admin_role_literals.spec.ts", "this guard"],
    ["functional/foundation/users_membership_constraints.spec.ts", "asserts the CHECKs refuse raw staff rows"],
    ["functional/admin/customers_staff_rows.spec.ts", "asserts the customers API refuses role admin (request bodies)"],
    ["functional/team/members.spec.ts", "promotes members through the team API (request bodies)"],
    [
        "functional/team/invitations.spec.ts",
        "invites admins and changes invite roles through the team API (request bodies, responses)",
    ],
    ["functional/platform/members.spec.ts", "attaches and promotes members through the console API (request bodies)"],
    ["functional/admin/shop_close.spec.ts", "demotes an existing account-linked owner membership in place (no new row)"],
    [
        "functional/team/ai_grant_revocation.spec.ts",
        "promotes a member through the team API to revoke its AI grants (request body)",
    ],
    ["functional/admin/mcp/context_feedback.spec.ts", "asserts the role the MCP context answers for an admin member (response)"],
]);

async function walk(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...(await walk(path)));
        else if (/\.(ts|js)$/.test(entry.name)) out.push(path);
    }
    return out;
}

test.group("tests never write a raw admin role", () => {
    test("no role: 'admin' literal outside createMember / makeUser", async ({ assert }) => {
        const root = app.makePath("tests");
        const offenders: string[] = [];
        for (const file of await walk(root)) {
            const rel = relative(root, file).split("\\").join("/");
            if (ALLOWLIST.has(rel)) continue;
            const lines = (await readFile(file, "utf8")).split("\n");
            lines.forEach((line, index) => {
                if (!ROLE_ADMIN_RE.test(line)) return;
                if (ALLOWED_CALLS.some((call) => line.includes(call))) return;
                offenders.push(`tests/${rel}:${index + 1}: ${line.trim()}`);
            });
        }
        assert.deepEqual(offenders, [], `use createMember({ role }) instead:\n${offenders.join("\n")}`);
    });

    test("the guard catches a raw literal", ({ assert }) => {
        assert.isTrue(ROLE_ADMIN_RE.test(`await User.create({ role: "admin" })`));
        assert.isTrue(ROLE_ADMIN_RE.test(`{ role:'admin' }`));
        assert.isFalse(ROLE_ADMIN_RE.test(`{ role: "owner" }`));
    });
});
