import db from "@adonisjs/lucid/services/db";

import { isMemberRole } from "#authz/roles";
import User from "#models/user";
import { bootstrapRoles } from "#services/db_roles";
import env from "#start/env";
import { staffBearer } from "#tests/helpers/members";

interface PgConnection {
    query(sql: string): Promise<unknown>;
}

interface PoolClient {
    acquireConnection(): Promise<PgConnection>;
    releaseConnection(connection: PgConnection): Promise<unknown>;
}

/** Pooled connections currently switched to `raayti_app`; reset to the suite's posture on release. */
const switched = new WeakSet<PgConnection>();
let installedOn: PoolClient | null = null;

function poolClient(): PoolClient {
    return (db.connection().getWriteClient() as unknown as { client: PoolClient }).client;
}

/** The suite's session posture: the superuser role and the `DB_DEFAULT_TENANT` session GUC (see `config/database.ts`). */
function suitePostureSql(): string {
    const tenant = env.get("DB_DEFAULT_TENANT");
    return tenant ? `RESET ROLE; SET app.current_tenant = '${tenant}'` : "RESET ROLE; RESET app.current_tenant";
}

/** Once per pool: put every connection this helper switched back to the suite posture before it returns to the pool. */
function installReleaseReset(client: PoolClient): void {
    if (installedOn === client) return;
    const release = client.releaseConnection;
    client.releaseConnection = async function releaseResettingRole(this: PoolClient, connection: PgConnection) {
        if (switched.has(connection)) {
            switched.delete(connection);
            await connection.query(suitePostureSql());
        }
        return release.call(this, connection);
    };
    installedOn = client;
}

/**
 * Puts the default `postgres` connection on the production runtime posture until the returned
 * restore runs: every connection handed out by the pool runs as `raayti_app` (NOBYPASSRLS, via
 * `SET ROLE`) without the suite's session-level `app.current_tenant`. The suite otherwise runs as a
 * superuser whose every connection carries the test tenant's GUC, so a write that escapes the request
 * transaction (a second transaction on another pool connection) still passes RLS there — and fails in
 * production. Under this posture such a write sees zero rows and is refused by the policy's
 * `WITH CHECK`, exactly as in production.
 *
 * The pool and its connection objects are kept (only acquire / release are wrapped), so anything
 * holding the default connection (the `/health/ready` DB check) keeps working afterwards. Create
 * fixtures and mint tokens ({@link appRoleBearer}) BEFORE switching: outside a request nothing sets
 * the GUC any more. Always run the returned restore (in a `finally` / teardown).
 */
export async function switchToAppRoleConnection(): Promise<() => Promise<void>> {
    await bootstrapRoles(db.connection(), {
        appUser: "raayti_app",
        appPassword: "raayti_app",
        adminUser: "raayti_admin",
        adminPassword: "raayti_admin",
    });
    const client = poolClient();
    installReleaseReset(client);
    const acquire = client.acquireConnection;
    client.acquireConnection = async function acquireAsAppRole(this: PoolClient) {
        const connection = await acquire.call(this);
        await connection.query("SET ROLE raayti_app; RESET app.current_tenant");
        switched.add(connection);
        return connection;
    };

    return async () => {
        client.acquireConnection = acquire;
    };
}

/**
 * A bearer token for `user`, minted on the suite's connection (call before
 * {@link switchToAppRoleConnection}): an account token (`act_`) for a membership, an `oat_` for a
 * shopper.
 */
export async function appRoleBearer(user: User): Promise<string> {
    if (isMemberRole(user.role)) return staffBearer(user);
    const token = await User.accessTokens.create(user);
    return token.value!.release();
}
