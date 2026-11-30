import { test } from "@japa/runner";
import { DateTime } from "luxon";

import {
    type DealLike,
    dealPayload,
    dealStatus,
    discountPercent,
    nextDealBoundary,
    percentOffPrice,
    pickDeal,
} from "#services/merchandising/deal_rules";
import { dealQuantityLimit } from "#services/merchandising/deal_service";
import { resolvePrice } from "#services/price_resolver";

const NOW = DateTime.fromISO("2026-11-30T12:00:00Z");

function deal(overrides: Partial<DealLike> = {}): DealLike {
    return {
        id: 1,
        productId: 10,
        variationId: null,
        dealPrice: 700_000,
        startsAt: NOW.minus({ hours: 1 }),
        endsAt: NOW.plus({ hours: 1 }),
        quantityCap: null,
        quantitySold: 0,
        perOrderLimit: null,
        isActive: true,
        ...overrides,
    };
}

const PRODUCT = { regularPrice: 1_000_000, salePrice: 900_000, saleStartsAt: null, saleEndsAt: null };

test.group("deal rules / status + window boundaries", () => {
    test("{label}")
        .with([
            { label: "live inside the window", d: {}, expected: "live" },
            { label: "starts_at is inclusive", d: { startsAt: NOW }, expected: "live" },
            { label: "ends_at is exclusive", d: { endsAt: NOW }, expected: "ended" },
            {
                label: "a millisecond before the start is scheduled",
                d: { startsAt: NOW.plus({ milliseconds: 1 }) },
                expected: "scheduled",
            },
            { label: "switched off wins over everything", d: { isActive: false, endsAt: NOW }, expected: "inactive" },
            { label: "cap reached is sold out", d: { quantityCap: 5, quantitySold: 5 }, expected: "sold_out" },
            { label: "one unit left is still live", d: { quantityCap: 5, quantitySold: 4 }, expected: "live" },
            {
                label: "an ended deal is ended even when sold out",
                d: { endsAt: NOW.minus({ seconds: 1 }), quantityCap: 1, quantitySold: 1 },
                expected: "ended",
            },
        ])
        .run(({ assert }, row) => {
            assert.equal(dealStatus(deal(row.d as Partial<DealLike>), NOW), row.expected);
        });
});

test.group("deal rules / resolver precedence", () => {
    test("a live deal beats the sale price, the sale beats regular", ({ assert }) => {
        const withDeal = resolvePrice(PRODUCT, null, NOW, [deal()]);
        assert.equal(Number(withDeal.effectivePrice), 700_000);
        assert.isTrue(withDeal.onSale);
        assert.equal(Number(withDeal.deal?.id), 1);

        const saleOnly = resolvePrice(PRODUCT, null, NOW, []);
        assert.equal(Number(saleOnly.effectivePrice), 900_000);
        assert.isNull(saleOnly.deal);

        const regularOnly = resolvePrice({ ...PRODUCT, salePrice: null }, null, NOW, []);
        assert.equal(Number(regularOnly.effectivePrice), 1_000_000);
        assert.isFalse(regularOnly.onSale);
    });

    test("a sold-out, ended, scheduled or switched-off deal falls back to the sale price at once", ({ assert }) => {
        for (const d of [
            deal({ quantityCap: 3, quantitySold: 3 }),
            deal({ endsAt: NOW }),
            deal({ startsAt: NOW.plus({ minutes: 1 }) }),
            deal({ isActive: false }),
        ]) {
            assert.equal(Number(resolvePrice(PRODUCT, null, NOW, [d]).effectivePrice), 900_000);
        }
    });

    test("deals preloaded on the product are used when none are passed", ({ assert }) => {
        assert.equal(Number(resolvePrice({ ...PRODUCT, deals: [deal()] }, null, NOW).effectivePrice), 700_000);
    });

    test("a variation's own deal beats the product-wide one; other variations get the product-wide one", ({ assert }) => {
        const deals = [deal({ id: 1, dealPrice: 800_000 }), deal({ id: 2, variationId: 55, dealPrice: 600_000 })];
        const variation = { id: 55, regularPrice: 1_000_000, salePrice: null, saleStartsAt: null, saleEndsAt: null };
        assert.equal(Number(resolvePrice(PRODUCT, variation, NOW, deals).deal?.id), 2);
        assert.equal(Number(resolvePrice(PRODUCT, { ...variation, id: 56 }, NOW, deals).deal?.id), 1);
        /** A simple line (variation null) only takes the product-wide deal. */
        assert.equal(Number(resolvePrice(PRODUCT, null, NOW, [deals[1]]).effectivePrice), 900_000);
    });

    test("the card headline is the product-wide deal, else the cheapest variation deal", ({ assert }) => {
        const v1 = deal({ id: 3, variationId: 1, dealPrice: 650_000 });
        const v2 = deal({ id: 4, variationId: 2, dealPrice: 600_000 });
        assert.equal(Number(pickDeal([v1, v2], "any", NOW)?.id), 4);
        assert.equal(Number(pickDeal([v1, v2, deal({ id: 5, dealPrice: 690_000 })], "any", NOW)?.id), 5);
    });
});

test.group("deal rules / payload + limits + pricing", () => {
    test("payload reports sold percent and remaining for a capped deal", ({ assert }) => {
        const payload = dealPayload(deal({ quantityCap: 50, quantitySold: 36, perOrderLimit: 2 }))!;
        assert.equal(payload.sold_percent, 72);
        assert.equal(payload.remaining, 14);
        assert.equal(payload.per_order_limit, 2);
        assert.isNull(dealPayload(null));
        assert.isNull(dealPayload(deal())!.sold_percent);
    });

    test("the quantity limit is the lower of the per-order limit and what is left", ({ assert }) => {
        assert.deepEqual(dealQuantityLimit(deal({ perOrderLimit: 2 })), { quantity: 2, reason: "per_order_limit" });
        assert.deepEqual(dealQuantityLimit(deal({ perOrderLimit: 5, quantityCap: 10, quantitySold: 8 })), {
            quantity: 2,
            reason: "remaining",
        });
        assert.isNull(dealQuantityLimit(deal()));
        assert.isNull(dealQuantityLimit(null));
    });

    test("percent-off prices round down to a printable price and stay below regular", ({ assert }) => {
        assert.equal(percentOffPrice(12_345_000, 20), 9_870_000);
        assert.equal(percentOffPrice(55_000, 10), 49_000);
        assert.isNull(percentOffPrice(1_000, 1));
        assert.isNull(percentOffPrice(1_000_000, 0));
        assert.equal(discountPercent(1_000_000, 700_000), 30);
        assert.equal(discountPercent(1_000_000, 1_000_000), 0);
    });

    test("the next boundary is the soonest future start or end", ({ assert }) => {
        const next = nextDealBoundary(
            [deal({ endsAt: NOW.plus({ minutes: 30 }) }), deal({ startsAt: NOW.plus({ minutes: 10 }) })],
            NOW,
        );
        assert.equal(next?.toMillis(), NOW.plus({ minutes: 10 }).toMillis());
        assert.isNull(nextDealBoundary([deal({ startsAt: NOW.minus({ hours: 2 }), endsAt: NOW.minus({ hours: 1 }) })], NOW));
    });
});
