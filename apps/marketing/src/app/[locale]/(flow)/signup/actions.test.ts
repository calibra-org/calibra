import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type SignupState, decodeFlow, encodeFlow } from "#/lib/signup/flow";

import { rememberKind, signupAction } from "./actions";

/**
 * The signup action against a stubbed API: what each intent sends (headers, body, the
 * `Idempotency-Key`), what it stores in the cookie (httpOnly, `SameSite=Strict`), what the island
 * gets back, and where a no-JS submit is redirected. `next/headers` and `redirect` are stubbed.
 */
const { request, jar, store, Redirect } = vi.hoisted(() => {
    class Redirect extends Error {
        constructor(readonly to: string) {
            super(`redirect ${to}`);
        }
    }
    const store = new Map<string, { value: string; options: Record<string, unknown> }>();
    const jar = {
        get: (name: string) => (store.has(name) ? { name, value: store.get(name)!.value } : undefined),
        set: vi.fn((name: string, value: string, options: Record<string, unknown>) => store.set(name, { value, options })),
        delete: vi.fn((options: { name: string }) => store.delete(options.name)),
    };
    return { request: { headers: new Headers() }, jar, store, Redirect };
});

vi.mock("next/headers", () => ({
    headers: async () => request.headers,
    cookies: async () => jar,
}));

vi.mock("next/navigation", () => ({
    redirect: (to: string) => {
        throw new Redirect(to);
    },
}));

const fetchMock = vi.fn<typeof fetch>();
const IDLE: SignupState = { view: { step: "phone" } };
const COOKIE = "raayti_signup";
const VERIFIED = {
    phone: "09121234567",
    sentAt: 1,
    ref: "hero" as const,
    utm: { source: "instagram" },
    token: "svt_abcdefghijklmnop",
    key: "7d1c2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b",
};

function form(values: Record<string, string>): FormData {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
}

function answer(status: number, body: unknown = {}, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function refusal(status: number, code: string, meta: Record<string, unknown> = {}) {
    return answer(status, { errors: [{ code, message: "…", ...meta }] });
}

function sent(call = 0) {
    const [url, init] = fetchMock.mock.calls[call]!;
    return {
        url: String(url),
        init: init!,
        headers: init!.headers as Record<string, string>,
        body: init!.body ? (JSON.parse(String(init!.body)) as Record<string, unknown>) : null,
    };
}

const flow = () => decodeFlow(store.get(COOKIE)?.value, (slug) => `https://dashboard.localhost:3003/${slug}`);

/** Runs the action without JavaScript (no `js=1`) and returns where it redirected. */
async function redirectOf(values: Record<string, string>): Promise<string> {
    try {
        await signupAction(IDLE, form(values));
    } catch (error) {
        if (error instanceof Redirect) return error.to;
        throw error;
    }
    throw new Error("expected a redirect");
}

beforeEach(() => {
    vi.stubEnv("API_BASE_URL", "http://api.internal:3333/");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    store.clear();
    jar.set.mockClear();
    request.headers = new Headers({ "x-real-ip": "203.0.113.7", "user-agent": "UA/1.0" });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("the number step (E3)", () => {
    const PHONE = { intent: "phone", phone: "۰۹۱۲ ۱۲۳ ۴۵۶۷", ref: "hero", utm_source: "instagram", js: "1" };

    it("refuses a foreign number before any call", async () => {
        expect((await signupAction(IDLE, form({ ...PHONE, phone: "12345" }))).error).toEqual({ code: "E_PHONE_INVALID" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("sends the normalised number with the browser's IP and starts the flow in a strict httpOnly cookie", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { expires_in: 120, resend_in: 60 } }));
        const state = await signupAction(IDLE, form({ ...PHONE, website: "", form_started_at: "1700000000000" }));
        const { url, headers, body } = sent();
        expect(url).toBe("http://api.internal:3333/api/v1/signup/otp");
        expect(headers["x-forwarded-for"]).toBe("203.0.113.7");
        expect(headers["x-client-user-agent"]).toBe("UA/1.0");
        expect(body).toEqual({ phone: "09121234567", website: null, form_started_at: 1700000000000 });
        expect(state.view).toMatchObject({ step: "code", masked: "۰۹۱۲****۵۶۷" });
        expect(store.get(COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/", maxAge: 1200 });
        expect(flow()).toMatchObject({ phone: "09121234567", ref: "hero", utm: { source: "instagram" } });
        expect(flow()?.token).toBeUndefined();
    });

    it("carries a rate limit's wait, and a closed signup becomes the paused screen", async () => {
        fetchMock.mockResolvedValueOnce(refusal(429, "E_SIGNUP_OTP_RATE_LIMITED", { retry_after: 900 }));
        expect((await signupAction(IDLE, form(PHONE))).error).toEqual({ code: "E_SIGNUP_OTP_RATE_LIMITED", wait: 900 });
        fetchMock.mockResolvedValueOnce(refusal(503, "E_SIGNUP_PAUSED"));
        expect(await signupAction(IDLE, form(PHONE))).toMatchObject({ view: { step: "paused" } });
    });

    it.each([
        ["an unreachable API", () => fetchMock.mockRejectedValue(new TypeError("fetch failed"))],
        ["a 502 without a code", () => fetchMock.mockResolvedValue(new Response("bad gateway", { status: 502 }))],
    ])("answers E_DOWN for %s", async (_label, arrange) => {
        arrange();
        expect((await signupAction(IDLE, form(PHONE))).error).toEqual({ code: "E_DOWN" });
    });

    it("without JavaScript, redirects back to /signup with the refusal and keeps the typed number in a flash", async () => {
        const { js: _js, ...noJs } = PHONE;
        expect(await redirectOf({ ...noJs, phone: "12345" })).toBe("/signup?e=E_PHONE_INVALID&ref=hero&utm_source=instagram");
        expect(JSON.parse(store.get("mk_signup_flash")!.value)).toEqual({ phone: "12345" });
        fetchMock.mockResolvedValue(answer(200, { data: {} }));
        expect(await redirectOf(noJs)).toBe("/signup");
    });
});

describe("the code step (E4)", () => {
    beforeEach(() =>
        store.set(COOKIE, { value: encodeFlow({ phone: "09121234567", sentAt: 1, ref: null, utm: null }), options: {} }),
    );

    it("verifies a code typed in Persian digits and stores the token with a fresh Idempotency-Key", async () => {
        fetchMock.mockResolvedValue(
            answer(200, {
                data: { verification_token: "svt_abcdefghijklmnop", expires_at: "2099-01-01T00:00:00Z", existing_shops: [] },
            }),
        );
        const state = await signupAction(IDLE, form({ intent: "verify", code: "۱۲۳ ۴۵", js: "1" }));
        expect(sent().body).toEqual({ phone: "09121234567", code: "12345" });
        expect(state.view.step).toBe("kind");
        expect(flow()?.token).toBe("svt_abcdefghijklmnop");
        expect(flow()?.key).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("lists the phone's shops with admin links rebuilt from their slugs", async () => {
        fetchMock.mockResolvedValue(
            answer(200, {
                data: {
                    verification_token: "svt_abcdefghijklmnop",
                    existing_shops: [{ slug: "gol", name: "گل", admin_url: "https://evil.example" }],
                },
            }),
        );
        const state = await signupAction(IDLE, form({ intent: "verify", code: "12345", js: "1" }));
        expect(state.view).toEqual({
            step: "existing",
            capped: false,
            direct: true,
            shops: [{ slug: "gol", name: "گل", adminUrl: "https://dashboard.localhost:3003/gol" }],
        });
    });

    it("keeps the code step on a wrong code and a lock", async () => {
        fetchMock.mockResolvedValueOnce(refusal(422, "E_INVALID_OTP"));
        expect(await signupAction(IDLE, form({ intent: "verify", code: "11111", js: "1" }))).toMatchObject({
            view: { step: "code" },
            error: { code: "E_INVALID_OTP" },
        });
        fetchMock.mockResolvedValueOnce(refusal(429, "E_OTP_LOCKED", { retry_after: 600 }));
        expect((await signupAction(IDLE, form({ intent: "verify", code: "11111", js: "1" }))).error).toEqual({
            code: "E_OTP_LOCKED",
            wait: 600,
        });
    });

    it("never lets the cookie outlive the token, however often it is rewritten", async () => {
        // oxlint-disable-next-line raayti/no-render-clock -- a test: the token must expire relative to the real clock
        const expires = new Date(Date.now() + 300_000).toISOString();
        fetchMock.mockResolvedValue(
            answer(200, { data: { verification_token: "svt_abcdefghijklmnop", expires_at: expires, existing_shops: [] } }),
        );
        await signupAction(IDLE, form({ intent: "verify", code: "12345", js: "1" }));
        await rememberKind("food");
        expect(flow()).toMatchObject({ kind: "food", until: Date.parse(expires) });
        expect(store.get(COOKIE)?.options.maxAge).toBeGreaterThan(290);
        expect(store.get(COOKIE)?.options.maxAge).toBeLessThanOrEqual(300);
    });

    it("resends to the stored number, and «ویرایش شماره» keeps the code that is on its way", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: {} }));
        await signupAction(IDLE, form({ intent: "resend", js: "1" }));
        expect(sent().body).toMatchObject({ phone: "09121234567", website: null, form_started_at: null });
        const state = await signupAction(IDLE, form({ intent: "edit", js: "1" }));
        expect(state.view).toEqual({ step: "phone", phone: "09121234567" });

        fetchMock.mockClear();
        const again = await signupAction(IDLE, form({ intent: "phone", phone: "09121234567", js: "1" }));
        expect(again.view.step).toBe("code");
        expect(fetchMock).not.toHaveBeenCalled();

        await signupAction(IDLE, form({ intent: "edit", js: "1" }));
        await signupAction(IDLE, form({ intent: "phone", phone: "09121234568", js: "1" }));
        expect(sent().body).toMatchObject({ phone: "09121234568" });
    });
});

describe("entering a shop the phone owns", () => {
    const SHOPS = [
        { slug: "gol", name: "گل", adminUrl: "https://dashboard.localhost:3003/gol" },
        { slug: "nan", name: "نان", adminUrl: "https://dashboard.localhost:3003/nan" },
    ];
    const HANDOFF = "https://dashboard.localhost:3003/api/signup-handoff?code=sgh_abcdefghijklmnopqrstu";
    const ENTER = { intent: "enter", shop: "nan", js: "1" };
    beforeEach(() => store.set(COOKIE, { value: encodeFlow({ ...VERIFIED, shops: SHOPS }), options: {} }));

    it("asks for the chosen shop with the stored token, then drops the flow", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { handoff_url: HANDOFF } }));
        const state = await signupAction(IDLE, form(ENTER));
        expect(sent().url).toBe("http://api.internal:3333/api/v1/signup/enter");
        expect(sent().body).toEqual({ verification_token: VERIFIED.token, shop: "nan" });
        expect(state.view).toEqual({ step: "entering", shopName: "نان", handoffUrl: HANDOFF });
        expect(store.has(COOKIE)).toBe(false);
    });

    it("without JavaScript, redirects straight to the checked handoff URL", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { handoff_url: HANDOFF } }));
        const { js: _js, ...noJs } = ENTER;
        expect(await redirectOf(noJs)).toBe(HANDOFF);
    });

    it("never asks for a shop that was not listed for this phone", async () => {
        const state = await signupAction(IDLE, form({ ...ENTER, shop: "someone-else" }));
        expect(state).toMatchObject({ view: { step: "existing", direct: true }, error: { code: "E_GENERIC" } });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        ["a spent token", () => refusal(409, "E_VERIFICATION_USED")],
        ["a handoff link on a foreign origin", () => answer(200, { data: { handoff_url: "https://evil.example/x" } })],
    ])("turns the shops into sign-in links after %s", async (_label, response) => {
        fetchMock.mockResolvedValue(response());
        expect(await signupAction(IDLE, form(ENTER))).toMatchObject({
            view: { step: "existing", direct: false, shops: SHOPS },
            error: { code: "E_ENTER_FAILED" },
        });
        expect(flow()).toMatchObject({ used: true });
    });

    it("keeps the shops on screen when the API is down, to try again", async () => {
        fetchMock.mockRejectedValue(new TypeError("fetch failed"));
        expect(await signupAction(IDLE, form(ENTER))).toMatchObject({
            view: { step: "existing", direct: true },
            error: { code: "E_DOWN" },
        });
    });

    it("goes back to the number, still filled in, when the verification expired", async () => {
        fetchMock.mockResolvedValue(refusal(410, "E_VERIFICATION_EXPIRED"));
        expect(await signupAction(IDLE, form(ENTER))).toMatchObject({
            view: { step: "phone", phone: "09121234567" },
            error: { code: "E_VERIFICATION_EXPIRED" },
        });
    });
});

describe("what the shop sells", () => {
    beforeEach(() => store.set(COOKIE, { value: encodeFlow(VERIFIED), options: {} }));

    it.each([
        ["a kind", "food", "food"],
        ["the skip button's empty value", "", null],
        ["something that is not a kind", "weapons", null],
    ])("stores %s without a call and moves to the shop", async (_label, value, kind) => {
        const state = await signupAction(IDLE, form({ intent: "kind", shop_kind: value, js: "1" }));
        expect(state.view).toEqual({ step: "shop", kind });
        expect(flow()?.kind).toBe(kind);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("asks again on «change», keeping the verification", async () => {
        await signupAction(IDLE, form({ intent: "kind", shop_kind: "food", js: "1" }));
        const state = await signupAction(IDLE, form({ intent: "kind_edit", js: "1" }));
        expect(state.view).toEqual({ step: "kind" });
        expect(flow()).toMatchObject({ token: VERIFIED.token });
        expect(flow()).not.toHaveProperty("kind");
    });
});

describe("the shop step (E5)", () => {
    const CREATE = { intent: "create", shop_name: "گل‌فروشی بهار", slug: "bahar", js: "1" };
    const HANDOFF = "https://dashboard.localhost:3003/api/signup-handoff?code=sgh_abcdefghijklmnopqrstu";
    beforeEach(() => store.set(COOKIE, { value: encodeFlow(VERIFIED), options: {} }));

    it("creates with the stored token and key, never a phone from the form, then deletes the cookie", async () => {
        fetchMock.mockResolvedValue(answer(201, { data: { tenant: { slug: "bahar" }, handoff_url: HANDOFF } }));
        const state = await signupAction(IDLE, form({ ...CREATE, phone: "09129999999" }));
        const { url, headers, body } = sent();
        expect(url).toBe("http://api.internal:3333/api/v1/signup");
        expect(headers["idempotency-key"]).toBe(VERIFIED.key);
        expect(body).toEqual({
            verification_token: VERIFIED.token,
            shop_name: "گل‌فروشی بهار",
            slug: "bahar",
            with_samples: false,
            accept_terms: true,
            terms_version: "1405-10",
            ref: "hero",
            utm: { source: "instagram" },
        });
        expect(state.view).toEqual({ step: "building", shopName: "گل‌فروشی بهار", handoffUrl: HANDOFF });
        expect(store.has(COOKIE)).toBe(false);
    });

    it("sends the kind and the samples choice, and leaves a skipped kind out", async () => {
        fetchMock.mockImplementation(async () => answer(201, { data: { handoff_url: HANDOFF } }));
        await signupAction(IDLE, form({ ...CREATE, shop_kind: "beauty", with_samples: "1" }));
        expect(sent().body).toMatchObject({ shop_kind: "beauty", with_samples: true });
        store.set(COOKIE, { value: encodeFlow({ ...VERIFIED, kind: "food" }), options: {} });
        await signupAction(IDLE, form({ ...CREATE, shop_kind: "" }));
        expect(sent(1).body).not.toHaveProperty("shop_kind");
        expect(sent(1).body).toMatchObject({ with_samples: false });
    });

    it("makes an address from the name when it is left empty, and asks to look at it before creating", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { slug: "golforushi-bahar", available: true } }));
        const { js: _js, ...noJs } = CREATE;
        expect(await redirectOf({ ...noJs, slug: "", with_samples: "1" })).toBe("/signup?e=E_SLUG_CONFIRM");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(sent().url).toContain("/slug-check?slug=");
        const flash = JSON.parse(store.get("mk_signup_flash")!.value) as Record<string, unknown>;
        expect(flash).toMatchObject({ shopName: "گل‌فروشی بهار", samples: true });
        expect(flash.slug).toMatch(/^[a-z][a-z-]+bahar$/);
    });

    it("takes the first free alternative when the address made from the name is taken", async () => {
        fetchMock.mockResolvedValue(
            answer(200, { data: { slug: "x", available: false, reason: "taken", suggestions: ["bahar-2"] } }),
        );
        expect(await signupAction(IDLE, form({ ...CREATE, slug: "" }))).toMatchObject({
            view: { step: "shop", slug: "bahar-2" },
            error: { code: "E_SLUG_CONFIRM" },
        });
    });

    it("without JavaScript, redirects straight to the checked handoff URL", async () => {
        fetchMock.mockResolvedValue(answer(201, { data: { tenant: { slug: "bahar" }, handoff_url: HANDOFF } }));
        const { js: _js, ...noJs } = CREATE;
        expect(await redirectOf(noJs)).toBe(HANDOFF);
    });

    it.each([
        ["a foreign origin", "https://evil.example/api/signup-handoff?code=sgh_abcdefghijklmnopqrstu"],
        ["a host under the admin host", "https://bahar.admin.localhost:3003/api/signup-handoff?code=sgh_abcdefghijklmnopqrstu"],
    ])("never follows a handoff URL on %s", async (_label, handoffUrl) => {
        fetchMock.mockResolvedValue(answer(201, { data: { tenant: { slug: "bahar" }, handoff_url: handoffUrl } }));
        expect(await signupAction(IDLE, form(CREATE))).toMatchObject({
            view: { step: "ready", slug: "bahar", loginUrl: "https://dashboard.localhost:3003/login?from=signup&next=%2Fbahar" },
            error: { code: "E_HANDOFF" },
        });
        const { js: _js, ...noJs } = CREATE;
        store.set(COOKIE, { value: encodeFlow(VERIFIED), options: {} });
        expect(await redirectOf(noJs)).toBe("/signup?e=E_HANDOFF&s=bahar");
    });

    it("keeps the fields and offers the API's suggestions on a taken address", async () => {
        fetchMock.mockResolvedValue(refusal(409, "E_SLUG_TAKEN", { field: "slug", suggestions: ["bahar-shop", "<x>"] }));
        expect(await signupAction(IDLE, form(CREATE))).toMatchObject({
            view: { step: "shop", shopName: "گل‌فروشی بهار", slug: "bahar", suggestions: ["bahar-shop"] },
            error: { code: "E_SLUG_TAKEN" },
        });
    });

    it("refuses a one-letter name before any call", async () => {
        expect((await signupAction(IDLE, form({ ...CREATE, shop_name: "گ" }))).error).toEqual({ code: "E_SHOP_NAME_INVALID" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("counts a name the way the API does, so 31 emoji are refused before any call", async () => {
        expect((await signupAction(IDLE, form({ ...CREATE, shop_name: "🌸".repeat(31) }))).error).toEqual({
            code: "E_SHOP_NAME_INVALID",
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        ["a validation answer on the name", { field: "shop_name", rule: "maxLength" }, "E_SHOP_NAME_INVALID"],
        ["any other uncoded 4xx", { field: "slug", rule: "required" }, "E_GENERIC"],
    ])("reads %s as the input's fault, not the API being down", async (_label, meta, code) => {
        fetchMock.mockResolvedValue(answer(422, { errors: [{ message: "…", ...meta }] }));
        expect((await signupAction(IDLE, form(CREATE))).error).toEqual({ code });
    });

    it("turns the shop cap into the shops screen, with the cap", async () => {
        fetchMock.mockResolvedValue(
            refusal(403, "E_SIGNUP_SHOP_CAP", { limit: 2, existing_shops: [{ slug: "gol", name: "گل" }] }),
        );
        expect(await signupAction(IDLE, form(CREATE))).toMatchObject({
            view: { step: "existing", capped: true, shops: [{ slug: "gol" }] },
            error: { code: "E_SIGNUP_SHOP_CAP", limit: 2 },
        });
    });

    it("restarts at the number when the verification expired", async () => {
        fetchMock.mockResolvedValue(refusal(410, "E_VERIFICATION_EXPIRED"));
        expect(await signupAction(IDLE, form(CREATE))).toMatchObject({
            view: { step: "phone", phone: "09121234567" },
            error: { code: "E_VERIFICATION_EXPIRED" },
        });
        expect(store.has(COOKIE)).toBe(false);
    });

    it("without a verified flow, never calls the API", async () => {
        store.clear();
        expect((await signupAction(IDLE, form(CREATE))).error).toEqual({ code: "E_VERIFICATION_EXPIRED" });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
