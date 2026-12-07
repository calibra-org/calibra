import router from "@adonisjs/core/services/router";
import { test } from "@japa/runner";

import { CAPABILITY_MIN_ROLE } from "#authz/capabilities";
import { atLeast, MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { type MemberGateOptions, requiredRole } from "#middleware/member_middleware";
import { MANAGED_SETTINGS_GROUP_KEYS, STAFF_READABLE_SETTINGS_GROUPS } from "#services/settings_groups";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";

interface NamedMiddleware {
    name?: string;
    args?: unknown;
}

interface WalkedRoute {
    pattern: string;
    methods: string[];
    named: NamedMiddleware[];
}

/** Every registered route with its named middleware (`route.toJSON().middleware.all()`). */
function walk(): WalkedRoute[] {
    return Object.values(router.toJSON())
        .flat()
        .map((route) => ({
            pattern: route.pattern,
            methods: route.methods.filter((m) => m !== "HEAD"),
            named: [...route.middleware.all()]
                .map((m) => m as NamedMiddleware)
                .filter((m) => typeof m.name === "string" && m.name !== ""),
        }));
}

/** The strictest role every `member` gate on the route asks for `method`, or `null` without a gate. */
function strictest(route: WalkedRoute, method: string): MemberRole | null {
    const gates = route.named.filter((m) => m.name === "member").map((m) => m.args as MemberGateOptions);
    if (gates.length === 0) return null;
    return gates
        .map((gate) => requiredRole(gate, method))
        .reduce((max, role) => (atLeast(role, max) ? role : max), "staff" as MemberRole);
}

/**
 * Params whose route matcher refuses a number: a registry settings group with neither a bespoke route
 * nor a staff-readable literal one, so `GET /settings/:group` reaches its `settings.manage` gate.
 */
const PARAM_VALUES: Record<string, string> = {
    group: MANAGED_SETTINGS_GROUP_KEYS.find((key) => !["general", "datetime", "media", "branding", "sms"].includes(key))!,
};

/** A concrete URL for a pattern: a `:param` is its {@link PARAM_VALUES} entry or `1`, a wildcard is `x`. */
function concrete(pattern: string): string {
    return pattern.replace(/:([A-Za-z_]+)\??/g, (_, name: string) => PARAM_VALUES[name] ?? "1").replace(/\*/g, "x");
}

const ADMIN_PREFIX = "/api/v1/admin/";
const PUBLIC_STAFF_ROUTES = new Set([
    "/api/v1/staff/auth/login",
    "/api/v1/staff/auth/otp/request",
    "/api/v1/staff/auth/otp/verify",
    "/api/v1/staff/auth/password/forgot",
    "/api/v1/staff/auth/password/reset",
    "/api/v1/staff/auth/handoff/exchange",
    "/api/v1/staff/invitations/lookup",
    "/api/v1/staff/invitations/register-and-accept",
]);

/**
 * The role matrix is enforced on every shop-admin route (`docs/multi-workspace.md` §2.3, §4): the
 * walk fails on any `/api/v1/admin/*` route without the staff guard and a role gate, and then proves
 * each declared gate actually refuses every role below it over HTTP.
 */
test.group("authz / route roles", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("every /api/v1/admin route runs the staff guard alone and at least one role gate", ({ assert }) => {
        const admin = walk().filter((route) => route.pattern.startsWith(ADMIN_PREFIX));
        assert.isAbove(admin.length, 100);
        const offenders: string[] = [];
        for (const route of admin) {
            const auth = route.named.filter((m) => m.name === "auth");
            const guardOk =
                auth.length === 1 &&
                JSON.stringify((auth[0]!.args as { guards?: string[] })?.guards) === JSON.stringify(["staff"]);
            const gated = route.named.some((m) => m.name === "member");
            const legacy = route.named.some((m) => m.name === "admin" || m.name === "accountAuth");
            if (!guardOk || !gated || legacy) offenders.push(`${route.methods.join(",")} ${route.pattern}`);
        }
        assert.deepEqual(offenders, [], "ungated admin routes");
    });

    test("every gate names a known capability or role", ({ assert }) => {
        for (const route of walk()) {
            for (const gate of route.named.filter((m) => m.name === "member")) {
                const options = gate.args as MemberGateOptions;
                if (options.can) assert.isTrue(Object.hasOwn(CAPABILITY_MIN_ROLE, options.can), route.pattern);
                if (options.write) assert.isTrue(Object.hasOwn(CAPABILITY_MIN_ROLE, options.write), route.pattern);
                if (options.min) assert.include(MEMBER_ROLES, options.min, route.pattern);
                for (const method of route.methods) assert.doesNotThrow(() => requiredRole(options, method), route.pattern);
            }
        }
    });

    test("account routes take an account token, except the public sign-in and invitation-link routes", ({ assert }) => {
        const staff = walk().filter((route) => route.pattern.startsWith("/api/v1/staff/"));
        const open = staff.filter((route) => !route.named.some((m) => m.name === "accountAuth")).map((route) => route.pattern);
        assert.sameMembers(open, [...PUBLIC_STAFF_ROUTES]);
        for (const route of staff) {
            assert.isFalse(
                route.named.some((m) => m.name === "member"),
                `${route.pattern} is tenant-less and must not mount a shop gate`,
            );
        }
    });

    test("every declared gate refuses each role below it with 403 E_ROLE_REQUIRED", async ({ client, assert }) => {
        const tokens: Record<MemberRole, string> = {
            staff: await staffBearer(await createMember({ email: "staff@roles.test", role: "staff" })),
            admin: await staffBearer(await createMember({ email: "admin@roles.test", role: "admin" })),
            owner: await staffBearer(await createMember({ email: "owner@roles.test", role: "owner" })),
        };
        const failures: string[] = [];
        let probed = 0;
        /** A grant-only route (`mcp: "only"`) answers 404 to every dashboard session, whatever the role. */
        const grantOnly = (route: WalkedRoute) =>
            route.named.some((m) => m.name === "member" && (m.args as MemberGateOptions).mcp === "only");
        for (const route of walk().filter((r) => r.pattern.startsWith(ADMIN_PREFIX) && !grantOnly(r))) {
            for (const method of route.methods) {
                const min = strictest(route, method);
                if (!min) continue;
                for (const role of MEMBER_ROLES) {
                    if (atLeast(role, min)) continue;
                    probed += 1;
                    const url = concrete(route.pattern);
                    const verb = method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete";
                    const res = await client[verb](url).bearerToken(tokens[role]).json({});
                    const body = res.body() as { errors?: Array<{ code?: string; required?: string }> };
                    if (
                        res.status() !== 403 ||
                        body.errors?.[0]?.code !== "E_ROLE_REQUIRED" ||
                        body.errors?.[0]?.required !== min
                    ) {
                        failures.push(`${method} ${route.pattern} as ${role}: ${res.status()} ${body.errors?.[0]?.code ?? ""}`);
                    }
                }
            }
        }
        assert.isAbove(probed, 20);
        assert.deepEqual(failures, [], failures.join(" | "));
    }).timeout(120_000);

    test("staff read the settings day-to-day screens need, and nothing that carries provider configuration", async ({
        client,
        assert,
    }) => {
        const staff = await staffBearer(await createMember({ email: "staff@roles.test", role: "staff" }));
        const readable = [
            "/api/v1/admin/settings/datetime",
            "/api/v1/admin/settings/general",
            "/api/v1/admin/settings/branding",
            "/api/v1/admin/shipping-carriers",
            "/api/v1/admin/tax-classes",
            ...STAFF_READABLE_SETTINGS_GROUPS.map((group) => `/api/v1/admin/settings/${group}`),
        ];
        for (const url of readable) {
            const res = await client.get(url).bearerToken(staff);
            assert.equal(res.status(), 200, `GET ${url} as staff: ${res.status()}`);
        }
        const merchandising = await client.get("/api/v1/admin/settings/merchandising").bearerToken(staff);
        merchandising.assertAgainstApiSpec();
        assert.equal(merchandising.body().data.group, "merchandising");
        for (const url of [
            "/api/v1/admin/settings/sms",
            "/api/v1/admin/settings/media",
            ...MANAGED_SETTINGS_GROUP_KEYS.map((group) => `/api/v1/admin/settings/${group}`),
        ]) {
            const res = await client.get(url).bearerToken(staff);
            assert.equal(res.status(), 403, `GET ${url} as staff: ${res.status()}`);
            assert.equal(res.body().errors[0].required, "admin");
        }
        (await client.patch("/api/v1/admin/settings/merchandising").bearerToken(staff).json({ values: {} })).assertStatus(403);
    });

    test("staff read the subscription summary without invoices; owners see them", async ({ client, assert }) => {
        const staff = await staffBearer(await createMember({ email: "staff@roles.test", role: "staff" }));
        const owner = await staffBearer(await createMember({ email: "owner@roles.test", role: "owner" }));
        const asStaff = await client.get("/api/v1/admin/subscription").bearerToken(staff);
        asStaff.assertStatus(200);
        asStaff.assertAgainstApiSpec();
        assert.notProperty(asStaff.body().data, "open_invoices");
        assert.notProperty(asStaff.body().data, "pay_to");
        const asOwner = await client.get("/api/v1/admin/subscription").bearerToken(owner);
        asOwner.assertStatus(200);
        assert.property(asOwner.body().data, "open_invoices");
    });

    test("the gateway list hides provider settings below payments.manage", async ({ client, assert }) => {
        const staff = await staffBearer(await createMember({ email: "staff@roles.test", role: "staff" }));
        const admin = await staffBearer(await createMember({ email: "admin@roles.test", role: "admin" }));
        const asStaff = await client.get("/api/v1/admin/payment-gateways").bearerToken(staff);
        if (asStaff.status() === 403) {
            assert.equal(asStaff.body().errors[0].code, "E_ROLE_REQUIRED");
            return;
        }
        asStaff.assertStatus(200);
        for (const gateway of asStaff.body().data as Array<Record<string, unknown>>) assert.notProperty(gateway, "settings");
        const asAdmin = await client.get("/api/v1/admin/payment-gateways").bearerToken(admin);
        asAdmin.assertStatus(200);
        assert.isTrue((asAdmin.body().data as Array<Record<string, unknown>>).every((g) => "settings" in g));
    });

    test("choosing a shopper's password is admin and up", async ({ client, assert }) => {
        const staff = await staffBearer(await createMember({ email: "staff@roles.test", role: "staff" }));
        const admin = await staffBearer(await createMember({ email: "admin@roles.test", role: "admin" }));
        const withPassword = { first_name: "Ali", last_name: "Rad", email: "ali@shopper.test", password: "Shopper123!" };
        const refused = await client.post("/api/v1/admin/customers").bearerToken(staff).json(withPassword);
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_ROLE_REQUIRED");
        assert.equal(refused.body().errors[0].required, "admin");
        const plain = await client
            .post("/api/v1/admin/customers")
            .bearerToken(staff)
            .json({ first_name: "Reza", last_name: "Nik" });
        assert.oneOf(plain.status(), [200, 201]);
        const allowed = await client.post("/api/v1/admin/customers").bearerToken(admin).json(withPassword);
        assert.oneOf(allowed.status(), [200, 201]);
    });
});
