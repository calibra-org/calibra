import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type SignupState, decodeFlow, encodeFlow } from "#/lib/signup/flow";

import { signupAction } from "./actions";

/**
 * The signup action against a stubbed API: what each intent sends (headers, body, the
 * `Idempotency-Key`), what it stores in the cookie (httpOnly, `SameSite=Strict`), what the island
 * gets back, and where a no-JS submit is redirected. `next/headers` and `redirect` are stubbed like
 * the lead action's test; the flag is on for the whole file.
 */
const { request, jar, store, Redirect } = vi.hoisted(() => {
    process.env.NEXT_PUBLIC_SIGNUP_OPEN = "true";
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
    const PHONE = { intent: "phone", phone: "۰۹۱۲ ۱۲۳ ۴۵۶۷", terms: "1", ref: "hero", utm_source: "instagram", js: "1" };

    it("refuses a foreign number and unticked terms before any call", async () => {
        expect((await signupAction(IDLE, form({ ...PHONE, phone: "12345" }))).error).toEqual({ code: "E_PHONE_INVALID" });
        expect((await signupAction(IDLE, form({ ...PHONE, terms: "" }))).error).toEqual({ code: "E_TERMS_REQUIRED" });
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
        expect(await redirectOf({ ...noJs, phone: "12345" })).toBe("/signup?e=E_PHONE_INVALID");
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
        expect(state.view.step).toBe("shop");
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

    it("resends to the stored number, and «ویرایش شماره» drops the flow", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: {} }));
        await signupAction(IDLE, form({ intent: "resend", js: "1" }));
        expect(sent().body).toMatchObject({ phone: "09121234567", website: null, form_started_at: null });
        const state = await signupAction(IDLE, form({ intent: "edit", js: "1" }));
        expect(state.view).toEqual({ step: "phone", phone: "09121234567" });
        expect(store.has(COOKIE)).toBe(false);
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
            accept_terms: true,
            terms_version: "1405-09",
            ref: "hero",
            utm: { source: "instagram" },
        });
        expect(state.view).toEqual({ step: "building", shopName: "گل‌فروشی بهار", handoffUrl: HANDOFF });
        expect(store.has(COOKIE)).toBe(false);
    });

    it("without JavaScript, redirects straight to the checked handoff URL", async () => {
        fetchMock.mockResolvedValue(answer(201, { data: { tenant: { slug: "bahar" }, handoff_url: HANDOFF } }));
        const { js: _js, ...noJs } = CREATE;
        expect(await redirectOf(noJs)).toBe(HANDOFF);
    });

    it.each([
        ["a foreign origin", "https://evil.example/api/signup-handoff?code=sgh_abcdefghijklmnopqrstu"],
        ["the old per-shop admin host", "https://bahar.admin.localhost:3003/api/signup-handoff?code=sgh_abcdefghijklmnopqrstu"],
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
            view: { step: "phone" },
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
