import { test } from "@japa/runner";

import { DISPATCH_SPREAD_MINUTES, dispatchOffsetMinutes } from "#services/recs/jobs";
import {
    assignVisitorArm,
    HOLDOUT_PERCENT,
    RECS_EXPERIMENT_ID,
    shopInRollout,
    shopRolloutBucket,
    visitorBucket,
} from "#services/recs/rollout";

const SALT = "unit-test-salt-0123456789abcdef";

/** Deterministic pseudo visitor ids (shaped like the storefront's cookie ids). */
const visitorIds = (n: number) => Array.from({ length: n }, (_, i) => `v${String(i).padStart(6, "0")}abcdefghijkl`);

test.group("Recs rollout — shop cohort", () => {
    test("a shop's bucket is fixed and in 0–99", ({ assert }) => {
        for (const id of [1, 2, 100000, 987654321]) {
            const bucket = shopRolloutBucket(id);
            assert.isAtLeast(bucket, 0);
            assert.isBelow(bucket, 100);
            assert.equal(shopRolloutBucket(BigInt(id)), bucket, "bigint and number ids agree");
            assert.equal(shopRolloutBucket(id), bucket, "stable across calls");
        }
    });

    test("about 20% of shops are in the first stage; 0 reaches nobody and 100 everybody", ({ assert }) => {
        const ids = Array.from({ length: 10_000 }, (_, i) => i + 1);
        const share = ids.filter((id) => shopInRollout(id, 20)).length / ids.length;
        assert.closeTo(share, 0.2, 0.02);
        assert.equal(ids.filter((id) => shopInRollout(id, 0)).length, 0);
        assert.equal(ids.filter((id) => shopInRollout(id, 100)).length, ids.length);
    });

    test("raising the percent only adds shops: a shop in the 20% stays in at 50%", ({ assert }) => {
        const ids = Array.from({ length: 2_000 }, (_, i) => i + 1);
        for (const id of ids) {
            if (shopInRollout(id, 20)) assert.isTrue(shopInRollout(id, 50), `shop ${id}`);
        }
    });
});

test.group("Recs rollout — visitor holdout", () => {
    test("the arm is deterministic for a visitor and experiment", ({ assert }) => {
        const [id] = visitorIds(1);
        const first = assignVisitorArm({ visitorId: id!, salt: SALT });
        const second = assignVisitorArm({ visitorId: id!, salt: SALT });
        assert.deepEqual(first, second);
        assert.equal(first.bucket, visitorBucket(SALT, RECS_EXPERIMENT_ID, id!));
        assert.isTrue(first.analyzed);
    });

    test("about 10% of visitors are held out", ({ assert }) => {
        const ids = visitorIds(20_000);
        const holdout = ids.filter((id) => assignVisitorArm({ visitorId: id, salt: SALT }).variant === "holdout").length;
        assert.closeTo(holdout / ids.length, HOLDOUT_PERCENT / 100, 0.01);
    });

    test("another salt or experiment reshuffles the arms", ({ assert }) => {
        const ids = visitorIds(2_000);
        const a = ids.map((id) => assignVisitorArm({ visitorId: id, salt: SALT }).variant);
        const b = ids.map((id) => assignVisitorArm({ visitorId: id, salt: `${SALT}-rotated` }).variant);
        const c = ids.map((id) => assignVisitorArm({ visitorId: id, salt: SALT, experimentId: "another" }).variant);
        assert.isAbove(a.filter((v, i) => v !== b[i]).length, 50);
        assert.isAbove(a.filter((v, i) => v !== c[i]).length, 50);
    });

    test("no salt, no visitor, or a GPC / DNT visitor: treatment, not analysed", ({ assert }) => {
        assert.deepEqual(assignVisitorArm({ visitorId: "v000001abcdefghijkl", salt: null }), {
            variant: "treatment",
            bucket: null,
            analyzed: false,
        });
        assert.deepEqual(assignVisitorArm({ visitorId: null, salt: SALT }), {
            variant: "treatment",
            bucket: null,
            analyzed: false,
        });
        assert.deepEqual(assignVisitorArm({ visitorId: "v000001abcdefghijkl", salt: SALT, noTracking: true }), {
            variant: "treatment",
            bucket: null,
            analyzed: false,
        });
    });
});

test.group("Recs dispatch — the nightly spread", () => {
    test("each shop gets a fixed offset inside the 180-minute window, spread across it", ({ assert }) => {
        const offsets = Array.from({ length: 1_000 }, (_, i) => dispatchOffsetMinutes(i + 1));
        for (const offset of offsets) {
            assert.isAtLeast(offset, 0);
            assert.isBelow(offset, DISPATCH_SPREAD_MINUTES);
        }
        assert.equal(dispatchOffsetMinutes(42), dispatchOffsetMinutes(BigInt(42)));
        /** Every hour of the window gets a fair share of the shops. */
        for (const hour of [0, 1, 2]) {
            const inHour = offsets.filter((offset) => Math.floor(offset / 60) === hour).length;
            assert.closeTo(inHour / offsets.length, 1 / 3, 0.06);
        }
    });
});
