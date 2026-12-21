import { test } from "@japa/runner";

import { sanitizeContext } from "#services/support/context_capture";
import { dedupeRefs, parseRef, storedRefs } from "#services/support/linked_refs";
import { persianDigits, smsReleaseAt, supportSmsText } from "#services/support/ticket_notifier";
import { inferTopic, normalizeRoute, rankSnippets, routeMatches } from "#services/support/topic_inference";
import { shopSeesEvent, toAdminEvent } from "#transformers/support_ticket_transformer";

/**
 * The pure helpers behind the shop-side support API (`docs/support.md` §2, §5): topic inference and
 * snippet ranking, context capture, linked-record parsing, and the SMS wording and timing.
 */

const TOPICS = [
    { key: "payments", keywords: ["درگاه", "زرین‌پال", "پرداخت"], routePrefixes: ["/payments"], position: 1 },
    { key: "domains", keywords: ["دامنه", "DNS"], routePrefixes: ["/settings/domains"], position: 2 },
    { key: "orders", keywords: ["سفارش"], routePrefixes: ["/orders"], position: 3 },
];

test.group("Support topic inference", () => {
    test("routes lose their locale and query; the shop slug is optional", ({ assert }) => {
        assert.equal(normalizeRoute("/fa/aurora/orders/12?tab=x#y"), "/aurora/orders/12");
        assert.isNull(normalizeRoute("orders"));
        assert.isTrue(routeMatches("/aurora/orders/12", "/orders"));
        assert.isTrue(routeMatches("/orders", "/orders/"));
        assert.isFalse(routeMatches("/aurora/ordersx", "/orders"));
    });

    test("keywords (folded) and the page decide; ties go to the earlier topic", ({ assert }) => {
        assert.deepEqual(inferTopic("زرينپال خطا می‌دهد", null, TOPICS), { key: "payments", source: "keywords", score: 2 });
        assert.deepEqual(inferTopic("", "/fa/aurora/orders/5", TOPICS), { key: "orders", source: "route", score: 3 });
        assert.equal(inferTopic("سفارش و دامنه", null, TOPICS).key, "domains");
        assert.equal(inferTopic("دامنه", "/fa/aurora/settings/domains", TOPICS).source, "both");
        assert.deepEqual(inferTopic("سلام", null, TOPICS), { key: null, source: null, score: 0 });
    });

    test("snippets need a keyword, or the page / topic while the text is empty", ({ assert }) => {
        const snippets = [
            { id: 1, categoryKey: "payments", keywords: ["درگاه"], routePrefix: null, position: 2 },
            { id: 2, categoryKey: "domains", keywords: ["dns"], routePrefix: "/settings/domains", position: 1 },
            { id: 3, categoryKey: "payments", keywords: ["کارمزد"], routePrefix: "/payments", position: 3 },
        ];
        assert.deepEqual(
            rankSnippets("درگاه قطع است", null, null, snippets).map((s) => s.id),
            [1],
        );
        assert.deepEqual(
            rankSnippets("", "/fa/a/payments", "payments", snippets).map((s) => s.id),
            [3, 1],
        );
        assert.lengthOf(rankSnippets("سلام", "/fa/a/payments", "payments", snippets), 0);
    });
});

test.group("Support context capture", () => {
    test("keeps only allowlisted keys, strips queries and control characters", ({ assert }) => {
        const context = sanitizeContext({
            page: "/fa/aurora/orders/12?token=secret",
            role: "owner\u202E",
            password: "x",
            browser: "Chrome 131",
            failed_requests: [
                { request_id: "r1", status: 500, method: "post", path: "/api/v1/admin/orders?x=1", at: "2026-12-01T10:00:00Z" },
                { junk: true },
                "nope",
            ],
        });
        assert.deepEqual(context, {
            page: "/fa/aurora/orders/12",
            role: "owner",
            browser: "Chrome 131",
            failed_requests: [
                {
                    request_id: "r1",
                    status: 500,
                    code: null,
                    method: "POST",
                    path: "/api/v1/admin/orders",
                    at: "2026-12-01T10:00:00.000Z",
                },
            ],
        });
        assert.deepEqual(sanitizeContext("x"), {});
        assert.deepEqual(sanitizeContext([1]), {});
    });

    test("keeps the last five failed requests", ({ assert }) => {
        const failed = Array.from({ length: 9 }, (_, i) => ({ request_id: `r${i}`, status: 500 }));
        const kept = sanitizeContext({ failed_requests: failed }).failed_requests!;
        assert.deepEqual(
            kept.map((r) => r.request_id),
            ["r4", "r5", "r6", "r7", "r8"],
        );
    });
});

test.group("Support linked records", () => {
    test("parse, store and dedupe", ({ assert }) => {
        assert.deepEqual(parseRef("order:123"), { kind: "order", id: 123 });
        assert.isNull(parseRef("order:0"));
        assert.isNull(parseRef("wallet:5"));
        assert.isNull(parseRef("order:12a"));
        assert.deepEqual(storedRefs([{ kind: "page", id: "4" }, { kind: "bogus", id: 1 }, null]), [{ kind: "page", id: 4 }]);
        assert.deepEqual(
            dedupeRefs([
                { kind: "order", id: 1 },
                { kind: "order", id: 1 },
                { kind: "product", id: 1 },
            ]),
            [
                { kind: "order", id: 1 },
                { kind: "product", id: 1 },
            ],
        );
    });
});

test.group("Support SMS", () => {
    test("Persian digits and wording with the link last", ({ assert }) => {
        assert.equal(persianDigits(1234), "۱۲۳۴");
        const text = supportSmsText("awaiting_you", { number: 1042, url: "https://dashboard.raayti.com/a/support/7" });
        assert.equal(text, "رایتی: تیکت #۱۰۴۲ منتظر پاسخ شماست.\nhttps://dashboard.raayti.com/a/support/7");
        assert.include(supportSmsText("incident_update", { url: "u", title: "اختلال درگاه", status: "برطرف شد" }), "(برطرف شد)");
    });

    test("urgent goes now; at night a normal SMS waits for the morning", ({ assert }) => {
        assert.isNull(smsReleaseAt(new Date("2026-12-01T20:00:00Z"), true));
        assert.isNull(smsReleaseAt(new Date("2026-12-01T08:30:00Z"), false), "noon Tehran is outside quiet hours");
        const held = smsReleaseAt(new Date("2026-12-01T20:00:00Z"), false);
        assert.instanceOf(held, Date);
        assert.equal(held!.toISOString(), "2026-12-02T04:30:00.000Z");
    });
});

test.group("Support events as the shop sees them", () => {
    const event = (kind: string, from: unknown, to: unknown) =>
        ({ id: 1, kind, fromValue: from, toValue: to, actorKind: "operator", payload: {}, createdAt: null }) as never;
    const extras = { member: null, agent: null };

    test("a status change shows only when the shop's label moves", ({ assert }) => {
        assert.isFalse(shopSeesEvent(event("status", "new", "open")));
        assert.isFalse(shopSeesEvent(event("status", "open", "new")));
        assert.isTrue(shopSeesEvent(event("status", "open", "awaiting_customer")));
        assert.isTrue(shopSeesEvent(event("status", null, "new")));
        assert.isTrue(shopSeesEvent(event("priority", "normal", "normal")));
    });

    test("status values reach the shop as its own labels, never the internal ones", ({ assert }) => {
        const shown = toAdminEvent(event("status", "open", "awaiting_customer"), extras);
        assert.equal(shown.from, "awaiting_support");
        assert.equal(shown.to, "awaiting_you");
        assert.equal(toAdminEvent(event("status", "awaiting_customer", "on_hold"), extras).to, "in_progress");
        assert.equal(toAdminEvent(event("priority", "normal", "urgent"), extras).to, "urgent");
    });
});
