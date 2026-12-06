import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { defaultDesign, type DesignDocument } from "@raayti/composer";
import { BAZAAR_MANIFEST } from "@raayti/composer/bazaar";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import Media from "#models/media";
import User from "#models/user";
import { adminUrlFor } from "#services/platform/admin_url";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { makeUser } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Shared fixtures for the Composer specs (handoff, sessions, design, publish, lock). */

export const OTHER_TENANT_ID = 100_093;
export const OTHER_TENANT_SLUG = "composer-other";

/**
 * Tenant lookups are cached for 60s, including "no such shop", so every helper that creates, drops or
 * edits a tenant clears that cache. Otherwise a spec run earlier in the same process (CI shards share
 * one) can leave a stale answer and a request for this shop 404s.
 */

/** The test tenant renders the bazaar template (composable) while a Composer spec runs. */
export async function useTemplate(key: "bazaar" | "default"): Promise<void> {
    await db.connection("postgres_admin").from("tenants").where("id", TEST_TENANT_ID).update({ template_key: key });
    await invalidateTenantResolution();
}

export async function ensureOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Composer Other",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "bazaar",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .merge(["slug", "name", "template_key", "status"]);
    await invalidateTenantResolution();
}

export async function dropOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    for (const table of [
        "composer_locks",
        "composer_sessions",
        "composer_handoff_tokens",
        "storefront_designs",
        "storefront_design_versions",
        "shop_pages",
        "media",
        "users",
    ]) {
        await admin.from(table).where("tenant_id", OTHER_TENANT_ID).delete();
    }
    await admin.from("tenants").where("id", OTHER_TENANT_ID).delete();
    await invalidateTenantResolution();
}

let counter = 0;

/** An owner of the test shop (every admin account is an owner; a shop may have several). */
export async function createOwner(options: { name?: string } = {}): Promise<User> {
    counter += 1;
    const user = await makeUser({
        email: `owner${counter}@composer.test`,
        passwordHash: "Passw0rd1!",
        role: "owner",
        locale: "fa",
        displayName: options.name ?? `Owner ${counter}`,
    });
    await user.refresh();
    return user;
}

export async function createCustomer(): Promise<User> {
    counter += 1;
    return makeUser({ email: `shopper${counter}@composer.test`, passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
}

/** An image in the test tenant's media library. */
export async function createImage(name = "art"): Promise<Media> {
    return Media.create({
        kind: "image",
        url: `https://media.test/tenants/${TEST_TENANT_ID}/media/${name}.webp`,
        mime: "image/webp",
        filename: `${name}.webp`,
        width: 1800,
        height: 500,
        sizeBytes: 1000,
        attributes: {},
    });
}

/** An image owned by the other tenant (written past RLS). */
export async function createForeignImage(): Promise<number> {
    const now = DateTime.utc().toSQL()!;
    const [row] = (await db
        .connection("postgres_admin")
        .table("media")
        .insert({
            tenant_id: OTHER_TENANT_ID,
            kind: "image",
            url: "https://media.test/other.webp",
            mime: "image/webp",
            filename: "other.webp",
            width: 10,
            height: 10,
            size_bytes: 1,
            attributes: JSON.stringify({}),
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

/** Mints a handoff token through the admin endpoint and returns the raw token. */
export async function mintToken(client: ApiClient, admin: User, page = "home"): Promise<string> {
    const res = await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(admin).json({ page });
    res.assertStatus(201);
    const url = new URL((res.body() as { data: { start_url: string } }).data.start_url);
    return url.searchParams.get("t")!;
}

/** The test shop's admin origin: the only `origin` an exchange accepts. */
export async function adminOrigin(): Promise<string> {
    const row = await db.connection("postgres_admin").from("tenants").where("id", TEST_TENANT_ID).firstOrFail();
    return adminUrlFor(String(row.slug));
}

/** A live editor session for `admin` (mint + exchange), as the raw `ces_` token. */
export async function startSession(client: ApiClient, admin: User): Promise<string> {
    const token = await mintToken(client, admin);
    const res = await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() });
    res.assertStatus(201);
    return (res.body() as { data: { session_token: string } }).data.session_token;
}

/** An editor tab: its id plus request helpers carrying the session and tab headers. */
export function tab(client: ApiClient, session: string, id = randomUUID()) {
    const headers = (request: ReturnType<ApiClient["get"]>) =>
        request.header("X-Raayti-Editor", session).header("X-Composer-Tab", id);
    return {
        id,
        get: (url: string) => headers(client.get(url)),
        post: (url: string, body: object = {}) => headers(client.post(url)).json(body as never),
        put: (url: string, body: object) => headers(client.put(url)).json(body as never),
        delete: (url: string) => headers(client.delete(url)),
    };
}

export type EditorTab = ReturnType<typeof tab>;

export function bazaarDefault(): DesignDocument {
    return structuredClone(defaultDesign(BAZAAR_MANIFEST));
}

/** Loads the draft and returns `{ document, revision }`. */
export async function loadDraft(editor: EditorTab): Promise<{ document: DesignDocument; revision: number }> {
    const res = await editor.get("/api/v1/composer/design");
    res.assertStatus(200);
    return (res.body() as { data: { document: DesignDocument; revision: number } }).data;
}

/** Acquire the lock, load the draft, return what a write needs. */
export async function readyToWrite(editor: EditorTab) {
    (await editor.post("/api/v1/composer/lock")).assertStatus(200);
    return loadDraft(editor);
}

export async function auditCount(action: string): Promise<number> {
    const rows = await db.from("admin_audit_log").where("action", action).count("* as total");
    return Number(rows[0]!.total);
}

/** The home main zone of a document. */
export const homeMain = (doc: DesignDocument) => doc.pages.home!.zones.main!;
