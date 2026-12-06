import { test } from "@japa/runner";

import Customer from "#models/customer";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, makeUser } from "#tests/helpers/members";

/**
 * Customer endpoints never touch a staff row (`docs/multi-workspace.md` §5.1). A `customers` row
 * linked to a membership (pre-cutover data the conversion missed, or a bug) is invisible to every
 * customer read and action, and the customers API cannot create staff.
 */
async function setup() {
    const owner = await makeUser({ email: "owner@staff-rows.test", passwordHash: "Passw0rd1!", role: "owner", locale: "fa" });
    const staff = await createMember({ role: "staff", email: "staff@staff-rows.test" });
    const linked = await Customer.create({
        userId: staff.id,
        firstName: "Staff",
        lastName: "Linked",
        countryDefault: "IR",
        status: "active",
    });
    const guest = await Customer.create({ firstName: "Guest", lastName: "Shopper", countryDefault: "IR", status: "active" });
    return { owner, linked, guest };
}

test.group("/api/v1/admin/customers never reaches a staff row", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("the list leaves a staff-linked customer out", async ({ client, assert }) => {
        const { owner, linked, guest } = await setup();
        const res = await client.get("/api/v1/admin/customers?limit=50").withGuard("api").loginAs(owner);
        res.assertStatus(200);
        const ids = (res.body() as { data: Array<{ id: string | number }> }).data.map((row) => Number(row.id));
        assert.include(ids, Number(guest.id));
        assert.notInclude(ids, Number(linked.id));
    });

    test("{method} {path} is 404 for a staff-linked customer")
        .with([
            { method: "get", path: "" },
            { method: "patch", path: "", body: { first_name: "X" } },
            { method: "delete", path: "" },
            { method: "get", path: "/stats" },
            { method: "get", path: "/downloads" },
            { method: "get", path: "/timeline" },
            { method: "get", path: "/notes" },
            { method: "post", path: "/notes", body: { body: "hi" } },
            { method: "get", path: "/marketing" },
            { method: "patch", path: "/marketing", body: { channel: "email", opt_in: true } },
            { method: "patch", path: "/status", body: { status: "blocked" } },
            { method: "get", path: "/status-history" },
            { method: "post", path: "/send-password-reset", body: {} },
            { method: "post", path: "/impersonate", body: {} },
            { method: "post", path: "/convert-to-account", body: { email: "x@staff-rows.test", password: "Passw0rd1!" } },
        ] as Array<{ method: "get" | "post" | "patch" | "delete"; path: string; body?: Record<string, unknown> }>)
        .run(async ({ client }, { method, path, body }) => {
            const { owner, linked } = await setup();
            const request = client[method](`/api/v1/admin/customers/${linked.id}${path}`).withGuard("api").loginAs(owner);
            const res = body ? await request.json(body) : await request;
            res.assertStatus(404);
        });

    test("tags cannot be attached to a staff-linked customer", async ({ client }) => {
        const { owner, linked } = await setup();
        const res = await client
            .post(`/api/v1/admin/customers/${linked.id}/tags`)
            .withGuard("api")
            .loginAs(owner)
            .json({ tag: "vip" });
        res.assertStatus(404);
    });

    test("a merge naming a staff-linked customer is refused and changes nothing", async ({ client, assert }) => {
        const { owner, linked, guest } = await setup();
        const res = await client
            .post("/api/v1/admin/customers/merge")
            .withGuard("api")
            .loginAs(owner)
            .json({ primary_id: Number(guest.id), duplicate_ids: [Number(linked.id)] });
        assert.oneOf(res.status(), [404, 422]);
        const still = await Customer.findOrFail(linked.id);
        assert.isNull(still.deletedAt);
    });

    test("the customers API refuses role admin (422) on create and update", async ({ client }) => {
        const { owner, guest } = await setup();
        const created = await client
            .post("/api/v1/admin/customers")
            .withGuard("api")
            .loginAs(owner)
            .json({ first_name: "New", last_name: "Admin", email: "new-admin@staff-rows.test", role: "admin" });
        created.assertStatus(422);
        const updated = await client
            .patch(`/api/v1/admin/customers/${guest.id}`)
            .withGuard("api")
            .loginAs(owner)
            .json({ role: "admin" });
        updated.assertStatus(422);
    });
});
