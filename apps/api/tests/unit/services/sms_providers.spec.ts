import { test } from "@japa/runner";

import { SmsProviderError } from "#services/messaging/contracts";
import { GhasedakSmsProvider, ghasedakErrorKind } from "#services/messaging/providers/ghasedak_provider";
import { KavenegarSmsProvider } from "#services/messaging/providers/kavenegar_provider";
import { parseSmsIrTemplate, SmsIrSmsProvider, smsIrErrorKind } from "#services/messaging/providers/smsir_provider";
import { DEFAULT_BASE_URLS } from "#services/messaging/sms_registry";
import { fetchCalls, mockFetch, unmockFetch } from "#tests/helpers/mock_fetch";
import { ghasedakFixtures, kavenegarFixtures, smsIrFixtures } from "#tests/helpers/sms_provider_fixtures";

const TO = "09121234567";

async function rejection(promise: Promise<unknown>): Promise<SmsProviderError> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof SmsProviderError) return error;
        throw error;
    }
    throw new Error("expected an SmsProviderError");
}

test.group("SMS providers / Kavenegar", (group) => {
    const base = DEFAULT_BASE_URLS.kavenegar;
    const provider = new KavenegarSmsProvider({ apiKey: "KEY", baseUrl: base, timeoutMs: 1000 });
    group.each.teardown(() => unmockFetch());

    test("sms/send → entries[0]", async ({ assert }) => {
        mockFetch({ [`${base}/KEY/sms/send.json`]: { body: kavenegarFixtures.sendOk } });
        const result = await provider.sendText({ to: TO, from: "10004346", text: "hi", localId: "7" });
        assert.deepEqual(result, { messageId: "8792343", status: "queued", providerStatus: "1 در صف ارسال", cost: 120 });
        const body = fetchCalls()[0].body as URLSearchParams;
        assert.equal(body.get("receptor"), TO);
        assert.equal(body.get("sender"), "10004346");
        assert.equal(body.get("localid"), "7");
    });

    test("verify/lookup sends named tokens", async ({ assert }) => {
        mockFetch({ [`${base}/KEY/verify/lookup.json`]: { body: kavenegarFixtures.lookupOk } });
        const result = await provider.sendTemplate({ to: TO, template: "verify", tokens: ["852596"] });
        assert.equal(result.status, "sent");
        const body = fetchCalls()[0].body as URLSearchParams;
        assert.equal(body.get("template"), "verify");
        assert.equal(body.get("token"), "852596");
        assert.isNull(body.get("token2"));
    });

    test("lookup tokens with whitespace fail locally (error 431 territory)", async ({ assert }) => {
        mockFetch({});
        const error = await rejection(provider.sendTemplate({ to: TO, template: "verify", tokens: ["12 34"] }));
        assert.equal(error.kind, "invalid_message");
        assert.lengthOf(fetchCalls(), 0);
    });

    test("status + credit", async ({ assert }) => {
        mockFetch({
            [`${base}/KEY/sms/status.json`]: { body: kavenegarFixtures.statusOk },
            [`${base}/KEY/account/info.json`]: { body: kavenegarFixtures.accountInfoOk },
        });
        const status = await provider.getStatus("85463238");
        assert.equal(status.status, "delivered");
        assert.deepEqual(await provider.getCredit(), { amount: 1500000, unit: "rial" });
    });

    for (const [name, httpStatus, fixture, kind, retryable] of [
        ["invalid key", 403, kavenegarFixtures.invalidKey, "unauthorized", false],
        ["out of credit", 418, kavenegarFixtures.outOfCredit, "out_of_credit", false],
        ["429 is IP restricted, not a throttle", 429, kavenegarFixtures.ipRestricted, "unauthorized", false],
        ["451 throttle", 451, kavenegarFixtures.throttled, "rate_limited", true],
    ] as const) {
        test(`error: ${name}`, async ({ assert }) => {
            mockFetch({ [`${base}/KEY/sms/send.json`]: { status: httpStatus, body: fixture } });
            const error = await rejection(provider.sendText({ to: TO, from: null, text: "x" }));
            assert.equal(error.kind, kind);
            assert.equal(error.retryable, retryable);
            assert.equal(error.providerStatus, String(httpStatus));
        });
    }
});

test.group("SMS providers / SMS.ir", (group) => {
    const base = DEFAULT_BASE_URLS.smsir;
    const provider = new SmsIrSmsProvider({ apiKey: "KEY", baseUrl: base, timeoutMs: 1000 });
    group.each.teardown(() => unmockFetch());

    test("send/bulk posts the documented body with X-API-KEY", async ({ assert }) => {
        mockFetch({ [`${base}/send/bulk`]: { body: smsIrFixtures.bulkOk } });
        const result = await provider.sendText({ to: TO, from: "30004505000017", text: "hi" });
        assert.deepEqual(result, { messageId: "86522023", status: "queued", providerStatus: "1", cost: 2 });
        const call = fetchCalls()[0];
        assert.equal(call.headers["X-API-KEY"], "KEY");
        assert.deepEqual(Object.keys(call.body as object).sort(), Object.keys(smsIrFixtures.bulkRequest).sort());
        assert.deepEqual(call.body, { lineNumber: 30004505000017, messageText: "hi", mobiles: [TO] });
    });

    test("send/bulk without a line fails as invalid_sender before calling", async ({ assert }) => {
        mockFetch({});
        const error = await rejection(provider.sendText({ to: TO, from: null, text: "hi" }));
        assert.equal(error.kind, "invalid_sender");
        assert.lengthOf(fetchCalls(), 0);
    });

    test("a messageId of 0 means blacklisted", async ({ assert }) => {
        mockFetch({ [`${base}/send/bulk`]: { body: smsIrFixtures.bulkBlacklisted } });
        const error = await rejection(provider.sendText({ to: TO, from: "3000", text: "hi" }));
        assert.equal(error.kind, "invalid_recipient");
        assert.equal(error.providerStatus, "blacklisted");
    });

    test("send/verify maps tokens onto named parameters", async ({ assert }) => {
        mockFetch({ [`${base}/send/verify`]: { body: smsIrFixtures.verifyOk } });
        const result = await provider.sendTemplate({ to: TO, template: "123456:Code", tokens: ["12345"] });
        assert.equal(result.messageId, "89545112");
        const body = fetchCalls()[0].body as Record<string, unknown>;
        assert.deepEqual(Object.keys(body).sort(), Object.keys(smsIrFixtures.verifyRequest).sort());
        assert.deepEqual(body.parameters, smsIrFixtures.verifyRequest.parameters);
        assert.equal(body.templateId, 123456);
    });

    test("template parsing", ({ assert }) => {
        assert.deepEqual(parseSmsIrTemplate("123456"), { templateId: 123456, names: ["CODE"] });
        assert.deepEqual(parseSmsIrTemplate("42:Code, Name"), { templateId: 42, names: ["Code", "Name"] });
        assert.throws(() => parseSmsIrTemplate("otp-login"), /numeric/);
    });

    test("verify values over 25 chars fail locally", async ({ assert }) => {
        mockFetch({});
        const error = await rejection(provider.sendTemplate({ to: TO, template: "1", tokens: ["x".repeat(26)] }));
        assert.equal(error.kind, "invalid_message");
    });

    test("report + credit", async ({ assert }) => {
        mockFetch({
            [`${base}/send/89545112`]: [{ body: smsIrFixtures.reportOk }, { body: smsIrFixtures.reportPending }],
            [`${base}/credit`]: { body: smsIrFixtures.creditOk },
        });
        assert.include(await provider.getStatus("89545112"), { status: "delivered", providerStatus: "1" });
        assert.include(await provider.getStatus("89545112"), { status: "sent", providerStatus: "pending" });
        assert.deepEqual(await provider.getCredit(), { amount: 165.3, unit: "credit" });
    });

    for (const [name, httpStatus, fixture, kind] of [
        ["invalid key (live)", 401, smsIrFixtures.invalidKey, "unauthorized"],
        ["out of credit", 400, smsIrFixtures.outOfCredit, "out_of_credit"],
        ["template not found", 400, smsIrFixtures.templateNotFound, "template_not_found"],
        ["throttled", 429, smsIrFixtures.throttled, "rate_limited"],
    ] as const) {
        test(`error: ${name}`, async ({ assert }) => {
            mockFetch({ [`${base}/send/bulk`]: { status: httpStatus, body: fixture } });
            const error = await rejection(provider.sendText({ to: TO, from: "3000", text: "x" }));
            assert.equal(error.kind, kind);
        });
    }

    test("status code table", ({ assert }) => {
        for (const [status, kind] of [
            [10, "unauthorized"],
            [14, "unauthorized"],
            [101, "invalid_sender"],
            [123, "invalid_sender"],
            [104, "invalid_recipient"],
            [115, "invalid_recipient"],
            [114, "invalid_message"],
            [119, "template_not_found"],
            [118, "rate_limited"],
            [0, "server_error"],
        ] as const) {
            assert.equal(smsIrErrorKind(400, status), kind, String(status));
        }
        assert.equal(smsIrErrorKind(502, undefined), "server_error");
    });
});

test.group("SMS providers / Ghasedak", (group) => {
    const base = DEFAULT_BASE_URLS.ghasedak;
    const provider = new GhasedakSmsProvider({ apiKey: "KEY", baseUrl: base, timeoutMs: 1000 });
    group.each.teardown(() => unmockFetch());

    test("SendSingleSMS posts the documented body with the ApiKey header", async ({ assert }) => {
        mockFetch({ [`${base}/SendSingleSMS`]: { body: ghasedakFixtures.singleOk } });
        const result = await provider.sendText({ to: TO, from: "210002100", text: "test ghasedak", localId: "1" });
        assert.deepEqual(result, { messageId: "2387933", status: "queued", providerStatus: "200", cost: 1732 });
        const call = fetchCalls()[0];
        assert.equal(call.headers.ApiKey, "KEY");
        const body = call.body as Record<string, unknown>;
        for (const key of Object.keys(body)) assert.property(ghasedakFixtures.singleRequest, key);
        assert.include(body, { lineNumber: "210002100", receptor: TO, message: "test ghasedak", clientReferenceId: "1" });
    });

    test("camelCase responses (what the live gateway sends) parse too", async ({ assert }) => {
        mockFetch({
            [`${base}/SendSingleSMS`]: {
                body: { data: { messageId: "99", cost: 10 }, isSuccess: true, statusCode: 200, message: "ok" },
            },
        });
        const result = await provider.sendText({ to: TO, from: "2100", text: "x" });
        assert.equal(result.messageId, "99");
    });

    test("SendOtpWithParams passes positional params", async ({ assert }) => {
        mockFetch({ [`${base}/SendOtpWithParams`]: { body: ghasedakFixtures.otpOk } });
        const result = await provider.sendTemplate({ to: TO, template: "otp", tokens: ["4321"] });
        assert.equal(result.messageId, "2387934");
        assert.include(fetchCalls()[0].body as object, { templateName: "otp", param1: "4321", isVoice: false });
    });

    test("status + credit", async ({ assert }) => {
        mockFetch({
            [`${base}/CheckSmsStatus?Ids=2387931&Type=1`]: { body: ghasedakFixtures.statusOk },
            [`${base}/GetAccountInformation`]: { body: ghasedakFixtures.accountOk },
        });
        assert.include(await provider.getStatus("2387931"), { status: "delivered", providerStatus: "5" });
        assert.deepEqual(await provider.getCredit(), { amount: 9135538, unit: "rial" });
    });

    test("sendText without a line fails as invalid_sender", async ({ assert }) => {
        mockFetch({});
        assert.equal((await rejection(provider.sendText({ to: TO, from: null, text: "x" }))).kind, "invalid_sender");
    });

    for (const [name, httpStatus, fixture, kind] of [
        ["invalid key (live)", 401, ghasedakFixtures.invalidKey, "unauthorized"],
        ["out of credit", 418, ghasedakFixtures.outOfCredit, "out_of_credit"],
        ["429 is a missing template parameter, not a throttle", 429, ghasedakFixtures.paramNotFound, "template_not_found"],
    ] as const) {
        test(`error: ${name}`, async ({ assert }) => {
            mockFetch({ [`${base}/SendSingleSMS`]: { status: httpStatus, body: fixture } });
            const error = await rejection(provider.sendText({ to: TO, from: "2100", text: "x" }));
            assert.equal(error.kind, kind);
            assert.isFalse(error.retryable);
        });
    }

    test("isSuccess:false on HTTP 200 is still an error", async ({ assert }) => {
        mockFetch({ [`${base}/SendSingleSMS`]: { status: 200, body: { ...ghasedakFixtures.outOfCredit } } });
        assert.equal((await rejection(provider.sendText({ to: TO, from: "2100", text: "x" }))).kind, "out_of_credit");
    });

    test("status code table", ({ assert }) => {
        assert.equal(ghasedakErrorKind(412), "invalid_sender");
        assert.equal(ghasedakErrorKind(422), "invalid_message");
        assert.equal(ghasedakErrorKind(451), "unknown");
        assert.equal(ghasedakErrorKind(500), "server_error");
    });
});
