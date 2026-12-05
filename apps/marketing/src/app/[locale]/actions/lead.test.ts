import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LEAD_FLASH_COOKIE, LEAD_IDLE, decodeLeadFlash } from "#/components/lead/lead-state";

import { submitLead } from "./lead";

/**
 * The request the action reads (the edge's `X-Real-IP`, a spoofed `X-Forwarded-For`, the browser's
 * UA), the cookie jar it writes the flash to, and `redirect`, which throws in Next (it never
 * returns): the stub throws the target so a test can read it.
 */
const { request, jar, Redirect } = vi.hoisted(() => {
    class Redirect extends Error {
        constructor(readonly to: string) {
            super(`redirect ${to}`);
        }
    }
    return { request: { headers: new Headers() }, jar: { set: vi.fn() }, Redirect };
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

function form(values: Record<string, string>): FormData {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
}

const VALID = { phone: "۰۹۱۲ ۱۲۳ ۴۵۶۷", js: "1" };

function answer(status: number, body: unknown = {}): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** The single outgoing call's init and parsed JSON body. */
function sent() {
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    return { url: String(url), init: init!, body: JSON.parse(String(init!.body)) as Record<string, unknown> };
}

/** Runs the action without JavaScript (no `js=1`) and returns where it redirected. */
async function redirectOf(values: Record<string, string>): Promise<string> {
    try {
        await submitLead(LEAD_IDLE, form(values));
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
    jar.set.mockReset();
    request.headers = new Headers();
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("submitLead: what the API is told", () => {
    it("posts the normalised number, capped fields and a known ref to the internal API", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { phone_masked: "0912****567" } }));
        await submitLead(
            LEAD_IDLE,
            form({
                ...VALID,
                shop_name: "ش".repeat(200),
                website: "x".repeat(900),
                ref: "hero",
                form_started_at: "1700000000000",
            }),
        );
        const { url, init, body } = sent();
        expect(url).toBe("http://api.internal:3333/api/v1/leads");
        expect(init.method).toBe("POST");
        expect(body).toEqual({
            phone: "09121234567",
            shop_name: "ش".repeat(120),
            ref: "hero",
            website: "x".repeat(500),
            form_started_at: 1700000000000,
        });
    });

    it("drops an unknown ref, an empty shop and a malformed start time", async () => {
        fetchMock.mockResolvedValue(answer(200));
        await submitLead(LEAD_IDLE, form({ ...VALID, ref: "evil", shop_name: "   ", form_started_at: "soon" }));
        expect(sent().body).toMatchObject({ ref: null, shop_name: null, website: null, form_started_at: null });
    });

    it("forwards X-Real-IP as X-Forwarded-For, never the client's own X-Forwarded-For", async () => {
        request.headers.set("x-real-ip", "203.0.113.7");
        request.headers.set("x-forwarded-for", "6.6.6.6");
        request.headers.set("user-agent", "UA/1.0");
        fetchMock.mockResolvedValue(answer(200));
        await submitLead(LEAD_IDLE, form(VALID));
        const headers = sent().init.headers as Record<string, string>;
        expect(headers["x-forwarded-for"]).toBe("203.0.113.7");
        expect(headers["x-client-user-agent"]).toBe("UA/1.0");
    });

    it("sends no X-Forwarded-For when X-Real-IP is malformed or absent", async () => {
        request.headers.set("x-real-ip", "1.2.3.4, 6.6.6.6");
        request.headers.set("x-forwarded-for", "6.6.6.6");
        fetchMock.mockResolvedValue(answer(200));
        await submitLead(LEAD_IDLE, form(VALID));
        expect(sent().init.headers).not.toHaveProperty("x-forwarded-for");
    });
});

describe("submitLead: what the visitor sees", () => {
    it("answers ok with the masked receipt in Persian digits", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { phone_masked: "0912****567" } }));
        expect(await submitLead(LEAD_IDLE, form(VALID))).toEqual({ status: "ok", masked: "۰۹۱۲****۵۶۷" });
    });

    it("answers ok without a receipt when the API's mask is not in its exact shape", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { phone_masked: "<script>" } }));
        expect(await submitLead(LEAD_IDLE, form(VALID))).toEqual({ status: "ok", masked: undefined });
    });

    it("answers invalid on a mistyped number without calling the API", async () => {
        expect(await submitLead(LEAD_IDLE, form({ phone: "12345", js: "1" }))).toEqual({ status: "invalid" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("maps the API's 422 to invalid", async () => {
        fetchMock.mockResolvedValue(answer(422));
        expect(await submitLead(LEAD_IDLE, form(VALID))).toEqual({ status: "invalid" });
    });

    it.each([429, 500, 503])("maps %i to down", async (status) => {
        fetchMock.mockResolvedValue(answer(status));
        expect(await submitLead(LEAD_IDLE, form(VALID))).toEqual({ status: "down" });
    });

    it("maps a timeout or network failure to down", async () => {
        fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
        expect(await submitLead(LEAD_IDLE, form(VALID))).toEqual({ status: "down" });
    });

    it("answers down without calling anything when API_BASE_URL is unset", async () => {
        vi.stubEnv("API_BASE_URL", "");
        expect(await submitLead(LEAD_IDLE, form(VALID))).toEqual({ status: "down" });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("submitLead without JavaScript", () => {
    it("redirects a success to /start with the receipt in Latin digits and sets no flash", async () => {
        fetchMock.mockResolvedValue(answer(200, { data: { phone_masked: "0912****567" } }));
        const to = await redirectOf({ phone: "09121234567" });
        const url = new URL(to, "https://raayti.com");
        expect(url.pathname).toBe("/start");
        expect(url.searchParams.get("s")).toBe("ok");
        expect(url.searchParams.get("m")).toBe("0912****567");
        expect(to).not.toContain("1234567");
        expect(jar.set).not.toHaveBeenCalled();
    });

    it("redirects a mistyped number to /start?s=invalid and keeps the typed values in a short flash cookie", async () => {
        const to = await redirectOf({ phone: "0912 12", shop_name: "دانه و دم" });
        const url = new URL(to, "https://raayti.com");
        expect(url.pathname).toBe("/start");
        expect(url.searchParams.get("s")).toBe("invalid");
        expect(url.searchParams.has("m")).toBe(false);
        expect(jar.set).toHaveBeenCalledTimes(1);
        const [name, value, options] = jar.set.mock.calls[0]!;
        expect(name).toBe(LEAD_FLASH_COOKIE);
        expect(decodeLeadFlash(value)).toEqual({ phone: "0912 12", shop: "دانه و دم" });
        expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: 60 });
    });

    it("redirects an API failure to /start?s=down", async () => {
        fetchMock.mockResolvedValue(answer(503));
        const url = new URL(await redirectOf({ phone: "09121234567" }), "https://raayti.com");
        expect(url.searchParams.get("s")).toBe("down");
    });
});

describe("the flash cookie's codec", () => {
    it("reads nothing back from malformed or hostile values", () => {
        expect(decodeLeadFlash(undefined)).toBeUndefined();
        expect(decodeLeadFlash("not json")).toBeUndefined();
        expect(decodeLeadFlash(JSON.stringify({ p: 1, s: { x: 1 } }))).toBeUndefined();
        expect(decodeLeadFlash(JSON.stringify({ p: "9".repeat(100) }))?.phone).toHaveLength(32);
    });
});
