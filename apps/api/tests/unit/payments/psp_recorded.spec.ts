import { test } from "@japa/runner";

import { IdpayProvider } from "#services/payments/providers/idpay_provider";
import { NextpayProvider } from "#services/payments/providers/nextpay_provider";
import { PayirProvider } from "#services/payments/providers/payir_provider";
import { ZARINPAL_GRAPHQL_URL, ZarinpalProvider } from "#services/payments/providers/zarinpal_provider";
import { ZibalProvider } from "#services/payments/providers/zibal_provider";
import type { PspHttpClient } from "#services/payments/psp_http";
import type { PspCallContext, PspCreatePaymentRequest, PspRefundRequest } from "#services/payments/psp_provider";
import { PspRequestRejectedError, RedirectPspAdapter } from "#services/payments/redirect_psp_adapter";
import {
    idpayDocs,
    nextpayRecorded,
    payirDocs,
    type Recorded,
    zarinpalRecorded,
    zibalRecorded,
} from "#tests/helpers/psp_sandbox_recordings";

interface Call {
    url: string;
    body: Record<string, unknown>;
    headers?: Record<string, string>;
    idempotent?: boolean;
}

/** Answers from a queue of recorded PSP responses and records every outgoing call. */
function replay(responses: Recorded[]) {
    const calls: Call[] = [];
    const http: PspHttpClient = {
        async postJson(url, body, options) {
            calls.push({ url, body, headers: options?.headers, idempotent: options?.idempotent });
            const next = responses.shift();
            if (!next) throw new Error(`unexpected call to ${url}`);
            return next;
        },
    };
    return { http, calls };
}

function ctx(http: PspHttpClient, settings: Record<string, unknown>): PspCallContext {
    return { http, settings };
}

const createRequest: PspCreatePaymentRequest = {
    amount: 15_000,
    amountUnit: "rial",
    callbackUrl: "https://example.com/calibra-sandbox-callback",
    orderRef: "1001",
    attemptRef: "77",
    description: "Calibra sandbox check",
    shopName: "Calibra",
};

function refundRequest(overrides: Partial<PspRefundRequest> = {}): PspRefundRequest {
    return {
        authority: "S000000000000000000000000000000oo8zw",
        referenceId: "26424201",
        amount: 15_000,
        amountUnit: "rial",
        capturedAmount: 15_000,
        refundedAmount: 0,
        idempotencyKey: "refund-9",
        ...overrides,
    };
}

test.group("ZarinPal — recorded sandbox responses", () => {
    const provider = new ZarinpalProvider();
    const sandbox = { sandbox: true, merchant_id: "4a830dcc-0013-46bf-8f68-626a1e254ae5" };

    test("request → StartPay on the sandbox host", async ({ assert }) => {
        const { http, calls } = replay([zarinpalRecorded.requestOk]);
        const result = await provider.createPayment(createRequest, ctx(http, sandbox));
        assert.deepInclude(result, {
            ok: true,
            authority: "S000000000000000000000000000000oo8zw",
            redirectUrl: "https://sandbox.zarinpal.com/pg/StartPay/S000000000000000000000000000000oo8zw",
        });
        assert.equal(calls[0].url, "https://sandbox.zarinpal.com/pg/v4/payment/request.json");
        assert.isFalse(calls[0].idempotent);
        assert.isTrue(provider.isSandbox(sandbox));
        assert.isFalse(provider.isSandbox({ sandbox: true, api_base_url: "http://mock/pg" }));
    });

    test("request validation errors (HTTP 422, data: {}) become rejections")
        .with([
            { fixture: zarinpalRecorded.requestBadMerchant, message: "The merchant id must be at least 36 characters." },
            { fixture: zarinpalRecorded.requestAmountTooLow, message: "The amount must be at least 1000." },
        ])
        .run(async ({ assert }, row) => {
            const { http } = replay([row.fixture]);
            assert.deepInclude(await provider.createPayment(createRequest, ctx(http, sandbox)), {
                ok: false,
                code: "psp_-9",
                message: row.message,
            });
        });

    test("verify outcomes, including 4xx business errors with an empty data object")
        .with([
            { fixture: zarinpalRecorded.verifyPaid, status: "paid", ref: "26424201" },
            { fixture: zarinpalRecorded.verifyAgain, status: "already_verified", ref: "26424201" },
            { fixture: zarinpalRecorded.verifyAmountMismatch, status: "amount_mismatch", ref: undefined },
            { fixture: zarinpalRecorded.verifyNotPaid, status: "failed", ref: undefined },
            { fixture: zarinpalRecorded.verifyUnknownAuthority, status: "not_found", ref: undefined },
            { fixture: zarinpalRecorded.verifyMalformedAuthority, status: "error", ref: undefined },
        ])
        .run(async ({ assert }, row) => {
            const { http } = replay([row.fixture]);
            const result = await provider.verifyPayment(
                { authority: "S000000000000000000000000000000oo8zw", amount: 15_000, amountUnit: "rial" },
                ctx(http, sandbox),
            );
            assert.equal(result.status, row.status);
            assert.equal(result.referenceId, row.ref);
            if (row.ref) {
                assert.equal(result.cardPanMasked, "999999******9999");
                assert.equal(result.fee, 1000);
            }
        });

    test("callback OK / NOK", ({ assert }) => {
        assert.equal(
            provider.parseCallback({ method: "GET", query: zarinpalRecorded.callbackOk, body: {} }, sandbox).status,
            "ok",
        );
        assert.equal(
            provider.parseCallback({ method: "GET", query: zarinpalRecorded.callbackNok, body: {} }, sandbox).status,
            "failed",
        );
    });

    test("inquiry statuses, and the Laravel-shaped unknown-authority body maps to not_found")
        .with([
            { fixture: zarinpalRecorded.inquiryInBank, status: "pending" },
            { fixture: zarinpalRecorded.inquiryPaid, status: "paid" },
            { fixture: zarinpalRecorded.inquiryVerified, status: "verified" },
            { fixture: zarinpalRecorded.inquiryReversed, status: "reversed" },
            { fixture: zarinpalRecorded.inquiryUnknownAuthority, status: "not_found" },
        ])
        .run(async ({ assert }, row) => {
            const { http } = replay([row.fixture]);
            assert.equal((await provider.inquire({ authority: "S0" }, ctx(http, sandbox))).status, row.status);
        });

    test("full refund inside the window reverses the payment", async ({ assert }) => {
        const { http, calls } = replay([zarinpalRecorded.reverseOk]);
        const result = await provider.refund(refundRequest(), ctx(http, sandbox));
        assert.deepInclude(result, { status: "refunded", refundId: "zarinpal-reverse:S000000000000000000000000000000oo8zw" });
        assert.equal(calls[0].url, "https://sandbox.zarinpal.com/pg/v4/payment/reverse.json");
        assert.deepEqual(calls[0].body, { merchant_id: sandbox.merchant_id, authority: "S000000000000000000000000000000oo8zw" });
    });

    test("a retried reverse (-61) is confirmed through inquiry instead of refunding twice", async ({ assert }) => {
        const { http, calls } = replay([zarinpalRecorded.reverseAgain, zarinpalRecorded.inquiryReversed]);
        const result = await provider.refund(refundRequest(), ctx(http, sandbox));
        assert.equal(result.status, "refunded");
        assert.equal(calls.length, 2);
        assert.match(calls[1].url, /inquiry\.json$/);
    });

    test("-61 on a payment that is not reversed is a hard failure", async ({ assert }) => {
        const { http } = replay([zarinpalRecorded.reverseAgain, zarinpalRecorded.inquiryVerified]);
        assert.deepInclude(await provider.refund(refundRequest(), ctx(http, sandbox)), {
            status: "failed",
            errorCode: "refund_not_refundable",
            providerCode: "-61",
        });
    });

    test("an expired reverse window without an access token asks for one", async ({ assert }) => {
        const { http } = replay([zarinpalRecorded.reverseExpired]);
        assert.deepInclude(await provider.refund(refundRequest(), ctx(http, sandbox)), {
            status: "failed",
            errorCode: "refund_window_expired",
        });
    });

    test("a partial refund skips reverse and needs the access token", async ({ assert }) => {
        const { http, calls } = replay([]);
        assert.deepInclude(await provider.refund(refundRequest({ amount: 5_000 }), ctx(http, sandbox)), {
            status: "failed",
            errorCode: "refund_requires_access_token",
        });
        assert.lengthOf(calls, 0);
    });

    test("partial refund via GraphQL: session lookup by ref_id, retry dedupe, then AddRefund in rial", async ({ assert }) => {
        const { http, calls } = replay([
            { status: 200, body: { data: { Session: [{ id: "264242", status: "VERIFIED", amount: 15000 }] } } },
            { status: 200, body: { data: { refunds: [] } } },
            {
                status: 200,
                body: {
                    data: {
                        resource: {
                            terminal_id: "1915487",
                            id: "5501",
                            amount: 5000,
                            timeline: { refund_amount: 5000, refund_time: "2026-11-29T13:00:00+03:30", refund_status: "PENDING" },
                        },
                    },
                },
            },
        ]);
        const result = await provider.refund(
            refundRequest({ amount: 500, amountUnit: "toman", capturedAmount: 1_500 }),
            ctx(http, { ...sandbox, access_token: "tok", terminal_id: "1915487" }),
        );
        assert.deepInclude(result, { status: "pending", refundId: "zarinpal-refund:5501", providerCode: "PENDING" });
        assert.lengthOf(calls, 3);
        for (const call of calls) {
            assert.equal(call.url, ZARINPAL_GRAPHQL_URL);
            assert.deepEqual(call.headers, { Authorization: "Bearer tok" });
        }
        assert.deepEqual(calls[0].body.variables, { reference_id: "26424201", terminal_id: "1915487" });
        assert.isFalse(calls[2].idempotent);
        assert.deepInclude(calls[2].body.variables as Record<string, unknown>, {
            session_id: "264242",
            amount: 5_000,
            description: "calibra:refund-9",
            method: "CARD",
            reason: "CUSTOMER_REQUEST",
        });
    });

    test("a refund an earlier timed-out call already created is returned, not re-created", async ({ assert }) => {
        const { http, calls } = replay([
            { status: 200, body: { data: { Session: [{ id: "264242" }] } } },
            {
                status: 200,
                body: { data: { refunds: [{ id: "5501", amount: 5000, status: "DONE", description: "calibra:refund-9" }] } },
            },
        ]);
        const result = await provider.refund(
            refundRequest({ amount: 5_000 }),
            ctx(http, { ...sandbox, access_token: "tok", terminal_id: "1915487" }),
        );
        assert.deepInclude(result, { status: "refunded", refundId: "zarinpal-refund:5501" });
        assert.lengthOf(calls, 2);
    });

    test("an invalid access token maps to refund_unauthorized", async ({ assert }) => {
        const { http } = replay([zarinpalRecorded.graphqlUnauthorized]);
        assert.deepInclude(
            await provider.refund(refundRequest({ amount: 5_000 }), ctx(http, { ...sandbox, access_token: "bad" })),
            {
                status: "failed",
                errorCode: "refund_unauthorized",
                providerCode: "UNAUTHORIZED",
            },
        );
    });
});

test.group("Zibal — recorded sandbox responses (merchant `zibal`)", () => {
    const provider = new ZibalProvider();

    test("sandbox mode always sends the test merchant", async ({ assert }) => {
        const { http, calls } = replay([zibalRecorded.requestOk]);
        const result = await provider.createPayment(
            { ...createRequest, mobile: "09121234567" },
            ctx(http, { sandbox: true, merchant_id: "real" }),
        );
        assert.deepInclude(result, {
            ok: true,
            authority: "4943885151",
            redirectUrl: "https://gateway.zibal.ir/start/4943885151",
        });
        assert.deepEqual(calls[0].body, {
            merchant: "zibal",
            amount: 15_000,
            callbackUrl: "https://example.com/calibra-sandbox-callback",
            description: "Calibra sandbox check",
            orderId: "1001",
            mobile: "09121234567",
        });
    });

    test("request result codes reject with the PSP code")
        .with([
            { fixture: zibalRecorded.requestBadMerchant, code: "psp_104" },
            { fixture: zibalRecorded.requestAmountTooLow, code: "psp_105" },
            { fixture: zibalRecorded.requestNoCallback, code: "psp_140" },
        ])
        .run(async ({ assert }, row) => {
            const { http } = replay([row.fixture]);
            assert.deepInclude(await provider.createPayment(createRequest, ctx(http, { merchant_id: "m" })), {
                ok: false,
                code: row.code,
            });
        });

    test("callback success / cancel", ({ assert }) => {
        assert.deepInclude(provider.parseCallback({ method: "GET", query: zibalRecorded.callbackOk, body: {} }, {}), {
            authority: "4943885151",
            status: "ok",
        });
        assert.equal(
            provider.parseCallback({ method: "GET", query: zibalRecorded.callbackCancelled, body: {} }, {}).status,
            "cancelled",
        );
        assert.equal(provider.parseCallback({ method: "GET", query: {}, body: {} }, {}).authority, null);
    });

    test("verify: the sandbox's null refNumber falls back to the trackId; 201 stays paid")
        .with([
            { fixture: zibalRecorded.verifyPaid, status: "paid", ref: "4943885151", amount: 15_000 },
            { fixture: zibalRecorded.verifyAgain, status: "already_verified", ref: "4943885151", amount: undefined },
            { fixture: zibalRecorded.verifyFailed, status: "failed", ref: undefined, amount: undefined },
            { fixture: zibalRecorded.verifyUnknown, status: "not_found", ref: undefined, amount: undefined },
        ])
        .run(async ({ assert }, row) => {
            const { http, calls } = replay([row.fixture]);
            const result = await provider.verifyPayment(
                { authority: "4943885151", amount: 15_000, amountUnit: "rial" },
                ctx(http, { sandbox: true }),
            );
            assert.equal(result.status, row.status);
            assert.equal(result.referenceId, row.ref);
            assert.equal(result.amount, row.amount);
            assert.isUndefined(result.cardPanMasked);
            assert.deepEqual(calls[0].body, { merchant: "zibal", trackId: 4_943_885_151 });
        });

    test("a production refNumber wins over the trackId", async ({ assert }) => {
        const body = {
            ...(zibalRecorded.verifyPaid.body as Record<string, unknown>),
            refNumber: 1234567,
            cardNumber: "62741****44",
        };
        const { http } = replay([{ status: 200, body }]);
        assert.deepInclude(
            await provider.verifyPayment(
                { authority: "4943885151", amount: 15_000, amountUnit: "rial" },
                ctx(http, { merchant_id: "m" }),
            ),
            {
                referenceId: "1234567",
                cardPanMasked: "62741****44",
            },
        );
    });

    test("inquiry payment statuses")
        .with([
            { fixture: zibalRecorded.inquiryWaiting, status: "pending" },
            { fixture: zibalRecorded.inquiryPaidUnverified, status: "paid" },
            { fixture: zibalRecorded.inquiryVerified, status: "verified" },
            { fixture: zibalRecorded.inquiryCancelled, status: "failed" },
            { fixture: zibalRecorded.inquiryUnknown, status: "not_found" },
        ])
        .run(async ({ assert }, row) => {
            const { http } = replay([row.fixture]);
            assert.equal((await provider.inquire({ authority: "4943885151" }, ctx(http, { sandbox: true }))).status, row.status);
        });
});

test.group("NextPay / IDPay / Pay.ir — docs-derived (not sandbox-verifiable)", () => {
    test("NextPay token: -1 issues a trans_id; an unknown key (-39, observed live) rejects", async ({ assert }) => {
        const provider = new NextpayProvider();
        const ok = replay([nextpayRecorded.tokenOk]);
        const created = await provider.createPayment(
            { ...createRequest, amount: 1_500, amountUnit: "toman" },
            ctx(ok.http, { api_key: "k" }),
        );
        assert.deepInclude(created, {
            ok: true,
            redirectUrl: "https://nextpay.org/nx/gateway/payment/f7c07568-c6d1-4bee-87b1-4a9e5ed2e4c1",
        });
        assert.include(ok.calls[0].body, { api_key: "k", order_id: "77", amount: 1_500, currency: "IRT" });
        const bad = replay([nextpayRecorded.tokenUnknownKey]);
        assert.deepInclude(await provider.createPayment(createRequest, ctx(bad.http, { api_key: "k" })), {
            ok: false,
            code: "psp_-39",
        });
    });

    test("NextPay verify + full refund", async ({ assert }) => {
        const provider = new NextpayProvider();
        const { http, calls } = replay([nextpayRecorded.verifyPaid, nextpayRecorded.refundOk]);
        assert.deepInclude(
            await provider.verifyPayment({ authority: "t", amount: 74_250, amountUnit: "toman" }, ctx(http, { api_key: "k" })),
            {
                status: "paid",
                referenceId: "141196584609",
                cardPanMasked: "5022-29**-****-5020",
                amount: 74_250,
            },
        );
        assert.equal(
            (await provider.refund(refundRequest({ authority: "t", amountUnit: "toman" }), ctx(http, { api_key: "k" }))).status,
            "refunded",
        );
        assert.equal(calls[1].body.refund_request, "yes_money_back");
        assert.equal(
            provider.parseCallback({ method: "GET", query: { trans_id: "t", order_id: "77", amount: "1500" }, body: {} }, {})
                .status,
            "ok",
        );
    });

    test("IDPay create/verify send the attempt id as order_id with sandbox headers", async ({ assert }) => {
        const provider = new IdpayProvider();
        const { http, calls } = replay([idpayDocs.createOk, idpayDocs.verifyOk]);
        const settings = { api_key: "key", sandbox: true };
        assert.deepInclude(await provider.createPayment(createRequest, ctx(http, settings)), {
            ok: true,
            authority: "d2e353189823079e1e4181772cff5292",
        });
        assert.deepEqual(calls[0].headers, { "X-API-KEY": "key", "X-SANDBOX": "1" });
        assert.equal(calls[0].body.order_id, "77");
        const verify = await provider.verifyPayment(
            { authority: "d2e353189823079e1e4181772cff5292", amount: 10_000, amountUnit: "rial", attemptRef: "77" },
            ctx(http, settings),
        );
        assert.deepInclude(verify, { status: "paid", referenceId: "888001", cardPanMasked: "123456******1234", amount: 10_000 });
        assert.deepEqual(calls[1].body, { id: "d2e353189823079e1e4181772cff5292", order_id: "77" });
        const failed = replay([idpayDocs.error]);
        assert.deepInclude(await provider.createPayment(createRequest, ctx(failed.http, settings)), {
            ok: false,
            code: "psp_32",
        });
    });

    test("Pay.ir sandbox uses the `test` key; verify maps transId and -15", async ({ assert }) => {
        const provider = new PayirProvider();
        const { http, calls } = replay([payirDocs.sendOk, payirDocs.verifyOk, payirDocs.verifyUnpaid]);
        assert.deepInclude(await provider.createPayment(createRequest, ctx(http, { sandbox: true, api_key: "real" })), {
            ok: true,
            redirectUrl: "https://pay.ir/pg/abc123token",
        });
        assert.equal(calls[0].body.api, "test");
        assert.deepInclude(
            await provider.verifyPayment(
                { authority: "abc123token", amount: 15_000, amountUnit: "rial" },
                ctx(http, { sandbox: true }),
            ),
            {
                status: "paid",
                referenceId: "4545454",
                amount: 15_000,
            },
        );
        assert.equal(
            (await provider.verifyPayment({ authority: "x", amount: 1, amountUnit: "rial" }, ctx(http, { sandbox: true })))
                .status,
            "failed",
        );
    });
});

test.group("RedirectPspAdapter — sandbox guard", () => {
    test("production refuses a sandbox gateway before any PSP call", async ({ assert }) => {
        const adapter = new RedirectPspAdapter(new ZibalProvider(), { allowSandbox: false });
        const attempt = { id: 1, amountMinor: 15_000 } as never;
        const order = { id: 1, orderNumber: 1001, billingEmail: null } as never;
        const error = await adapter
            .init({ attempt, order, settings: { sandbox: true }, return_url: "https://x/cb" } as never)
            .catch((caught: unknown) => caught);
        assert.instanceOf(error, PspRequestRejectedError);
        assert.equal((error as PspRequestRejectedError).errorCode, "gateway_sandbox_in_production");
        assert.isTrue(adapter.isSandbox({ sandbox: "true" }));
        assert.isFalse(adapter.isSandbox({ sandbox: false }));
    });
});
