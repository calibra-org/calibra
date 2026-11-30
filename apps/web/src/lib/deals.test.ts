import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { lineIssues, lineLimit } from "./cart";
import { catalogHref, readCatalogParams, toProductQuery } from "./catalog-query";
import { offerEndsAt, soonestSaleEnd } from "./client/countdown";
import { errorMessageFor } from "./error-messages";
import { fallbackMoneyConfig } from "./format";

const NOW = Date.parse("2026-11-30T12:00:00Z");

describe("deal-aware cart lines", () => {
    const line = { quantity: 3, price: 700_000, current_price: 700_000, max_quantity: 10, purchasable: true };

    it("caps the stepper at the deal limit when it is below the stock cap", () => {
        assert.equal(lineLimit({ max_quantity: 10, deal_limit: { quantity: 2, reason: "per_order_limit" } }), 2);
        assert.equal(lineLimit({ max_quantity: 1, deal_limit: { quantity: 2, reason: "per_order_limit" } }), 1);
    });

    it("flags a line above the per-order limit, or above what is left at the deal price", () => {
        assert.deepEqual(lineIssues({ ...line, deal_limit: { quantity: 2, reason: "per_order_limit" } }), [
            { kind: "dealLimit", limit: 2, reason: "per_order_limit" },
        ]);
        assert.deepEqual(lineIssues({ ...line, deal_limit: { quantity: 1, reason: "remaining" } }), [
            { kind: "dealLimit", limit: 1, reason: "remaining" },
        ]);
        assert.deepEqual(lineIssues({ ...line, deal_limit: { quantity: 3, reason: "per_order_limit" } }), []);
    });

    it("a line repriced because the deal ran out is a price change, not a limit", () => {
        const issues = lineIssues({ ...line, current_price: 1_000_000, deal_limit: null });
        assert.deepEqual(issues, [{ kind: "priceChanged", from: 700_000, to: 1_000_000 }]);
    });
});

describe("deal error codes", () => {
    const info = (code: string, meta: Record<string, unknown>) => ({
        status: 422,
        code,
        message: "",
        field: null,
        meta,
        transport: null,
    });
    it("maps the per-order limit and the remaining allocation to their own messages", () => {
        assert.deepEqual(errorMessageFor(info("E_DEAL_ORDER_LIMIT", { limit: 2 }) as never, "cart"), {
            key: "dealOrderLimit",
            values: { limit: 2 },
            retryable: false,
        });
        assert.equal(errorMessageFor(info("E_DEAL_REMAINING", { limit: 1 }) as never, "cart").key, "dealRemaining");
        assert.equal(errorMessageFor({ ...info("E_DEAL_SOLD_OUT", {}), status: 409 } as never, "checkout").key, "dealSoldOut");
    });
});

describe("deal countdowns", () => {
    it("count down to the deal's end before the sale's", () => {
        assert.equal(
            offerEndsAt({ sale_ends_at: "2026-12-05T00:00:00Z", deal: { ends_at: "2026-12-01T00:00:00Z" } }),
            "2026-12-01T00:00:00Z",
        );
        assert.equal(offerEndsAt({ sale_ends_at: "2026-12-05T00:00:00Z", deal: null }), "2026-12-05T00:00:00Z");
        assert.equal(
            soonestSaleEnd(
                [
                    { on_sale: true, sale_ends_at: null, deal: { ends_at: "2026-11-30T15:00:00Z" } },
                    { on_sale: true, sale_ends_at: "2026-11-30T14:00:00Z" },
                ],
                NOW,
            ),
            "2026-11-30T14:00:00Z",
        );
    });
});

describe("deal + collection catalog params", () => {
    it("carry deal=live, the collection and the biggest-discount sort to the API", () => {
        const params = readCatalogParams({ deal: "live", collection: "yalda-picks", sort: "discount" });
        const query = toProductQuery(params, fallbackMoneyConfig("fa"));
        assert.equal(query.deal, "live");
        assert.equal(query.collection, "yalda-picks");
        assert.equal(query.sort, "discount");
        assert.equal(toProductQuery({ deal: "soon" }, fallbackMoneyConfig("fa")).deal, undefined);
        assert.equal(catalogHref("/deals", {}, { category: "4" }), "/deals?category=4");
    });
});
