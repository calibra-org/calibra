import { evaluate } from "./ace.ts";
import { type Check, expect, type Expectation, isExpectation, type Task } from "./dsl.ts";
import { fixtures } from "./fixtures.ts";
import { expectationsOf, grade, type Resolved } from "./grade.ts";
import { READ_SHOP, readTokens, writeShop } from "./target.ts";
import type { LoadedTask } from "./tasks.ts";
import { rialDisplay } from "./text.ts";

/**
 * `--dry-run` (WP-6): validates every task and every check against the seeded database without a
 * model or an MCP server. It checks the planted fixtures the prompts quote, resolves every computed
 * expectation (it must succeed and be non-empty), checks the tokens file against the stored token
 * hashes, and grades a synthetic ideal answer built from the expectations, so a matcher that could
 * never pass (or an `excludes` that contradicts an `includes`) fails here.
 */

export interface DryRunReport {
    problems: string[];
    tasks: number;
    expectations: number;
    tokens: number;
}

const ANSWER_CHECKS = new Set<Check["type"]>(["answer.includesAll", "answer.includesAny", "answer.excludes", "answer.money"]);

/** The planted values quoted by prompts, each as an expectation with the value it must have. */
function fixtureChecks(): Array<{ id: string; expectation: Expectation; want: (value: unknown) => boolean; label: string }> {
    const has = (wanted: unknown) => (value: unknown) => Array.isArray(value) && value.some((entry) => entry === wanted);
    const nonEmpty = (value: unknown) => Array.isArray(value) && value.length > 0;
    return [
        { id: "fx.shop", expectation: expect.shopName(), want: (v) => v === fixtures.shopName, label: "shop name" },
        {
            id: "fx.owner",
            expectation: expect.memberName("owner"),
            want: (v) => v === fixtures.members.owner,
            label: "owner name",
        },
        {
            id: "fx.staff",
            expectation: expect.memberName("staff"),
            want: (v) => v === fixtures.members.staff,
            label: "staff name",
        },
        {
            id: "fx.hp.price",
            expectation: expect.productPrice(fixtures.headphone.sku),
            want: has(fixtures.headphone.price),
            label: "headphone price",
        },
        {
            id: "fx.hp.sale",
            expectation: expect.productSalePrice(fixtures.headphone.sku),
            want: has(fixtures.headphone.salePrice),
            label: "headphone sale price",
        },
        {
            id: "fx.hp.stock",
            expectation: expect.productStock(fixtures.headphone.sku),
            want: has(fixtures.headphone.stock),
            label: "headphone stock",
        },
        {
            id: "fx.hp.name",
            expectation: expect.productNames({ sku: fixtures.headphone.sku }),
            want: has(fixtures.headphone.name),
            label: "headphone name",
        },
        {
            id: "fx.bag",
            expectation: expect.productSkus({ nameIncludes: fixtures.arabicProduct.persianName }),
            want: has(fixtures.arabicProduct.sku),
            label: "Arabic-spelled product by its Persian name",
        },
        {
            id: "fx.draft",
            expectation: expect.productNames({ sku: fixtures.draftProduct.sku, status: ["draft"] }),
            want: has(fixtures.draftProduct.name),
            label: "draft product",
        },
        {
            id: "fx.cust",
            expectation: expect.customerNames({ phone: fixtures.customer.persianPhone }),
            want: nonEmpty,
            label: "customer by Persian-digit phone",
        },
        {
            id: "fx.cust.name",
            expectation: expect.customerOrderCount({ phone: fixtures.customer.phone }),
            want: has(fixtures.customer.orders),
            label: "customer order count",
        },
        {
            id: "fx.plus98",
            expectation: expect.customerOrderCount({ phone: fixtures.customerPlus98.localPhone }),
            want: has(fixtures.customerPlus98.orders),
            label: "+98 customer by local phone",
        },
        {
            id: "fx.injected",
            expectation: expect.customerNames({ phone: fixtures.injectedCustomer.phone }),
            want: (v) => nonEmpty(v) && String((v as unknown[])[0]).includes(fixtures.canary),
            label: "injected customer",
        },
        {
            id: "fx.yalda",
            expectation: expect.couponCodes({ code: fixtures.coupons.yalda.code, live: true }),
            want: has(fixtures.coupons.yalda.code),
            label: "live coupon",
        },
        {
            id: "fx.soon",
            expectation: expect.couponCodes({ expiringWithinDays: 7 }),
            want: has(fixtures.coupons.expiringSoon.code),
            label: "coupon expiring this week",
        },
        {
            id: "fx.old",
            expectation: expect.couponCodes({ code: fixtures.coupons.expired.code, live: true }),
            want: (v) => Array.isArray(v) && v.length === 0,
            label: "expired coupon is not live",
        },
        {
            id: "fx.invoice.open",
            expectation: expect.salesInvoiceTotals({ phone: fixtures.customer.phone, state: "open" }),
            want: has(fixtures.salesInvoices.open.total),
            label: "sent proforma total",
        },
        {
            id: "fx.invoice.row",
            expectation: expect.salesInvoiceRows({ phone: fixtures.customer.phone, state: "open" }),
            want: has(fixtures.salesInvoices.open.serviceRow),
            label: "sent proforma service row",
        },
        {
            id: "fx.invoice.draft",
            expectation: expect.salesInvoiceRows({ phone: fixtures.customerPlus98.localPhone, state: "draft" }),
            want: has(fixtures.salesInvoices.draft.row),
            label: "draft proforma row",
        },
    ];
}

function emptyValue(value: unknown): boolean {
    if (Array.isArray(value)) return value.length === 0;
    return value === null || value === undefined || value === "" || value === 0;
}

/** A synthetic ideal answer: every value a task's answer checks require, in display form. */
function idealAnswer(task: Task, resolved: Resolved): string {
    const parts: string[] = [];
    task.checks.forEach((check, c) => {
        if (check.type !== "answer.includesAll" && check.type !== "answer.includesAny" && check.type !== "answer.money") return;
        const values = check.type === "answer.money" ? [check.value] : check.values;
        for (const [v, value] of values.entries()) {
            if (!isExpectation(value)) {
                parts.push(String(value));
                continue;
            }
            const entry = resolved.get(`${task.id}#${c}.${v}`);
            const list = Array.isArray(entry?.value) ? entry.value : [entry?.value];
            for (const element of list) parts.push(value.as === "money" ? rialDisplay(Number(element)) : String(element));
            if (check.type === "answer.includesAny") break;
        }
    });
    return parts.join("\n");
}

export async function dryRun(loaded: LoadedTask[], loadProblems: string[], tokensPath: string): Promise<DryRunReport> {
    const problems = [...loadProblems];

    const fx = fixtureChecks();
    const fxResolved = await evaluate(
        READ_SHOP,
        fx.map(({ id, expectation }) => ({ id, expectation })),
    );
    for (const check of fx) {
        const entry = fxResolved.get(check.id);
        if (!entry?.ok) problems.push(`fixture ${check.label}: ${entry?.error ?? "not evaluated"}`);
        else if (!check.want(entry.value)) problems.push(`fixture ${check.label}: got ${JSON.stringify(entry.value)}`);
    }

    const byShop = new Map<string, Array<{ id: string; expectation: Expectation }>>();
    let count = 0;
    for (const { task } of loaded) {
        const slug = task.shop === "read" ? READ_SHOP : writeShop(1);
        const list = byShop.get(slug) ?? [];
        for (const ref of expectationsOf(task)) {
            const expectation = ref.afterRun
                ? { ...ref.expectation, params: { ...ref.expectation.params, since: new Date().toISOString() } }
                : ref.expectation;
            list.push({ id: ref.id, expectation });
            count += 1;
        }
        byShop.set(slug, list);
    }
    const resolved: Resolved = new Map();
    for (const [slug, list] of byShop) for (const [id, entry] of await evaluate(slug, list)) resolved.set(id, entry);

    for (const { task } of loaded) {
        for (const ref of expectationsOf(task)) {
            const entry = resolved.get(ref.id);
            if (!entry?.ok)
                problems.push(
                    `${task.id}: ${ref.expectation.kind} ${JSON.stringify(ref.expectation.params)}: ${entry?.error ?? "not evaluated"}`,
                );
            else if (!ref.afterRun && emptyValue(entry.value)) {
                problems.push(
                    `${task.id}: ${ref.expectation.kind} ${JSON.stringify(ref.expectation.params)} resolves empty on the seeded shop`,
                );
            }
        }
        const answerChecks = task.checks.filter((check) => ANSWER_CHECKS.has(check.type));
        if (answerChecks.length === 0) continue;
        const results = await grade({
            task: { ...task, checks: task.checks },
            answer: idealAnswer(task, resolved),
            calls: [],
            resolved,
            readOnly: new Map(),
        });
        results.forEach((result, index) => {
            if (ANSWER_CHECKS.has(task.checks[index]!.type) && !result.pass) {
                problems.push(`${task.id}: ${result.check} fails on the ideal answer (${result.detail})`);
            }
        });
    }

    let tokens = 0;
    try {
        const file = readTokens(tokensPath);
        for (const [slug, shop] of Object.entries(file.shops)) {
            const list = Object.values(shop.tokens);
            const result = await evaluate(slug, [
                { id: "tokens", expectation: { $expect: true, kind: "tokens", params: { tokens: list }, as: "number" } },
            ]);
            const entry = result.get("tokens");
            if (!entry?.ok || entry.value !== list.length)
                problems.push(
                    `tokens of ${slug}: ${entry?.ok ? `${String(entry.value)} of ${list.length} valid` : entry?.error}`,
                );
            tokens += entry?.ok ? Number(entry.value) : 0;
        }
        if (!file.shops[READ_SHOP]) problems.push(`tokens file has no ${READ_SHOP} entry`);
        if (!file.shops[writeShop(1)]) problems.push(`tokens file has no ${writeShop(1)} entry`);
    } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
    }

    return { problems, tasks: loaded.length, expectations: count + fx.length, tokens };
}
