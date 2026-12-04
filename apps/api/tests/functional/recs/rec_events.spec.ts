import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import { visitorHash } from "#services/audience/visit_ingest";
import { REC_EVENT_KIND, REC_SOURCE, REC_WIDGET } from "#services/recs/codes";
import { assignVisitorArm, REC_VARIANT, setRolloutPercent } from "#services/recs/rollout";
import SettingsService from "#services/settings_service";
import env from "#start/env";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { signedBeacon } from "#tests/helpers/audience";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const EVENTS = "/api/v1/storefront/rec-events";
const VISITOR = "recsBeaconVisitorAAAAAA";
const SALT = "recs-test-salt-0123456789abcdef";
const admin = () => db.connection("postgres_admin");

/** An open visit of {@link VISITOR} (last pageview a minute ago). */
async function openVisit(): Promise<number> {
    const at = new Date(Date.now() - 60_000);
    const [row] = (await admin()
        .table("analytics_sessions")
        .insert({
            tenant_id: TEST_TENANT_ID,
            visitor_hash: visitorHash(TEST_TENANT_ID, VISITOR),
            started_at: at,
            last_seen_at: at,
            pageviews: 1,
            landing_path: "/",
            device: "mobile",
            os: "android",
            browser: "chrome",
            source: "direct",
            is_new_visitor: true,
        })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

const daily = () => admin().from("rec_daily").where("tenant_id", TEST_TENANT_ID).orderBy(["source", "variant"]);

test.group("Recs — POST /storefront/rec-events (impressions, clicks, arms)", (group) => {
    group.each.setup(async () => {
        await clearRecsFixtures();
        await ensureOtherTenant();
        await setRolloutPercent(100);
        env.set("RECS_EXPERIMENT_SALT", "");
        return () => {
            env.set("RECS_EXPERIMENT_SALT", "");
        };
    });

    test("an unsigned beacon is a 401; an unknown widget a 422", async ({ client }) => {
        (await client.post(EVENTS).json({ impressions: [] })).assertStatus(401);
        (
            await signedBeacon(client.post(EVENTS), {
                impressions: [{ widget: "nope", source: "personal", variant: "treatment", viewable: true }],
            })
        ).assertStatus(422);
    });

    test("impressions are only counted per day, widget, source and arm", async ({ client, assert }) => {
        const impression = (source: string, variant: string, viewable: boolean) => ({
            widget: "deals_for_you",
            source,
            variant,
            viewable,
        });
        const response = await signedBeacon(client.post(EVENTS), {
            visitor_id: VISITOR,
            impressions: [impression("personal", "treatment", true), impression("personal", "treatment", false)],
        });
        response.assertStatus(204);
        await signedBeacon(client.post(EVENTS), { impressions: [impression("fallback", "holdout", true)] });
        const rows = await daily();
        assert.lengthOf(rows, 2);
        assert.deepInclude(rows[0], {
            widget: REC_WIDGET.deals_for_you,
            source: REC_SOURCE.personal,
            variant: REC_VARIANT.treatment,
            impressions: 2,
            viewable: 1,
            clicks: 0,
        });
        assert.deepInclude(rows[1], { source: REC_SOURCE.fallback, variant: REC_VARIANT.holdout, impressions: 1, viewable: 1 });
        assert.equal(Number((await admin().from("rec_events").where("tenant_id", TEST_TENANT_ID).count("* as n").first()).n), 0);
    });

    test("public widgets (product page, cart) report the variant none and never set the visit's arm", async ({
        client,
        assert,
    }) => {
        const sessionId = await openVisit();
        const product = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const response = await signedBeacon(client.post(EVENTS), {
            visitor_id: VISITOR,
            impressions: [
                { widget: "similar", source: "public", variant: "none", viewable: true },
                { widget: "goes_with", source: "public", variant: "none", viewable: false },
            ],
            events: [{ kind: "click", widget: "similar", source: "public", variant: "none", product_id: product, position: 2 }],
        });
        response.assertStatus(204);
        const rows = await admin().from("rec_daily").where("tenant_id", TEST_TENANT_ID).orderBy("widget");
        assert.deepInclude(rows[0], {
            widget: REC_WIDGET.similar,
            source: REC_SOURCE.public,
            variant: REC_VARIANT.none,
            impressions: 1,
            viewable: 1,
            clicks: 1,
        });
        assert.deepInclude(rows[1], { widget: REC_WIDGET.goes_with, impressions: 1, viewable: 0 });
        const session = await admin().from("analytics_sessions").where("id", sessionId).first();
        assert.isNull(session.rec_variant);
    });

    test("a click and a following add become events linked to the visit, with no visitor hash", async ({ client, assert }) => {
        const sessionId = await openVisit();
        const product = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const requestId = randomUUID();
        const event = (kind: string) => ({
            kind,
            widget: "deals_for_you",
            source: "personal",
            variant: "treatment",
            product_id: product,
            position: 2,
            request_id: requestId,
        });
        (await signedBeacon(client.post(EVENTS), { visitor_id: VISITOR, events: [event("click"), event("add")] })).assertStatus(
            204,
        );
        const events = await admin().from("rec_events").where("tenant_id", TEST_TENANT_ID).orderBy("id");
        assert.lengthOf(events, 2);
        assert.deepInclude(events[0], { kind: REC_EVENT_KIND.click, position: 2, request_id: requestId });
        assert.equal(Number(events[0].session_id), sessionId);
        assert.equal(Number(events[1].product_id), product);
        assert.notProperty(events[0], "visitor_hash");
        assert.deepInclude((await daily())[0], { clicks: 1, adds: 1 });
    });

    test("another shop's product is not counted at all", async ({ client, assert }) => {
        const theirs = await createShopProduct(OTHER_TENANT_ID, { regularPrice: 100_000 });
        await signedBeacon(client.post(EVENTS), {
            events: [{ kind: "click", widget: "deals_for_you", source: "personal", variant: "treatment", product_id: theirs }],
        });
        assert.lengthOf(await admin().from("rec_events").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]), 0);
        assert.lengthOf(await daily(), 0);
    });

    test("the server derives the arm; the visit keeps its first arm and counts its adds (under the app role)", async ({
        client,
        assert,
    }) => {
        env.set("RECS_EXPERIMENT_SALT", SALT);
        const expected = assignVisitorArm({ visitorId: VISITOR, salt: SALT }).variant;
        const forged = expected === "holdout" ? "treatment" : "holdout";
        const sessionId = await openVisit();
        const restore = await switchToAppRoleConnection();
        try {
            await signedBeacon(client.post(EVENTS), {
                visitor_id: VISITOR,
                arm: { variant: forged, eligible: true, analyzed: true },
                cart_adds: 2,
            }).then((response) => response.assertStatus(204));
            await signedBeacon(client.post(EVENTS), { visitor_id: VISITOR, arm: { eligible: false }, cart_adds: 1 });
        } finally {
            await restore();
        }
        const session = await admin().from("analytics_sessions").where("id", sessionId).first();
        assert.equal(session.rec_variant, REC_VARIANT[expected], "the client's variant is ignored");
        assert.isTrue(session.rec_eligible, "a later false never clears eligibility");
        assert.equal(session.cart_adds, 3);
    });

    test("eligibility turns on later in the visit: false then true reads true", async ({ client, assert }) => {
        env.set("RECS_EXPERIMENT_SALT", SALT);
        const sessionId = await openVisit();
        await signedBeacon(client.post(EVENTS), { visitor_id: VISITOR, arm: { eligible: false } });
        let session = await admin().from("analytics_sessions").where("id", sessionId).first();
        assert.isFalse(session.rec_eligible);
        await signedBeacon(client.post(EVENTS), { visitor_id: VISITOR, arm: { eligible: true } });
        session = await admin().from("analytics_sessions").where("id", sessionId).first();
        assert.isTrue(session.rec_eligible);
        assert.equal(session.rec_variant, REC_VARIANT[assignVisitorArm({ visitorId: VISITOR, salt: SALT }).variant]);
    });

    test("never recorded: no salt, a GPC / DNT visitor, a shop outside the rollout or with personalization off", async ({
        client,
        assert,
    }) => {
        const beacon = (extra: Record<string, unknown> = {}) =>
            signedBeacon(client.post(EVENTS), {
                visitor_id: VISITOR,
                arm: { variant: "holdout", eligible: true, analyzed: true },
                ...extra,
            });
        const sessionId = await openVisit();
        const read = () => admin().from("analytics_sessions").where("id", sessionId).first();

        await beacon();
        assert.isNull((await read()).rec_variant, "no salt: nobody is analysed");

        env.set("RECS_EXPERIMENT_SALT", SALT);
        await beacon({ no_tracking: true });
        assert.isNull((await read()).rec_variant, "GPC / DNT");

        await setRolloutPercent(0);
        await beacon();
        assert.isNull((await read()).rec_variant, "outside the rollout");

        await setRolloutPercent(100);
        await inTenant(TEST_TENANT_ID, () => new SettingsService().set("recommendations", "personalization", false, "boolean"));
        await new SettingsService().clearCache();
        try {
            await beacon();
            assert.isNull((await read()).rec_variant, "switched off");
        } finally {
            await inTenant(TEST_TENANT_ID, () =>
                new SettingsService().set("recommendations", "personalization", true, "boolean"),
            );
            await new SettingsService().clearCache();
        }
        await beacon();
        assert.isNotNull((await read()).rec_variant);
    });
});
