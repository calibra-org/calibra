// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.fn();
const clientOptions = vi.fn();
const { BackendError } = vi.hoisted(() => ({
    BackendError: class BackendError extends Error {
        constructor(
            readonly status: number,
            readonly body: unknown,
        ) {
            super("failed");
        }
    },
}));

vi.mock("@raayti/sdk", () => ({
    BackendError,
    createApiClient: (options: unknown) => {
        clientOptions(options);
        return { admin: { POST: post }, storefront: { POST: post } };
    },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }) }));
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key, getLocale: async () => "fa" }));
vi.mock("#/lib/auth", () => ({ getSession: async () => ({ token: "act_session" }) }));
vi.mock("#/lib/tenant/current-tenant", () => ({ tenantRefFromHeaders: async () => "aurora" }));
vi.mock("#/lib/api-origin", () => ({
    apiOrigin: () => "http://api.test",
    clientIpHeaders: (incoming: Headers) => ({ "x-forwarded-for": incoming.get("x-real-ip") ?? "" }),
}));
vi.mock("#/lib/i18n/navigation", () => ({ getPathname: ({ href }: { href: string }) => href }));
vi.mock("#/lib/routes", () => ({ routes: { login: { generate: () => "/login" } } }));

const { forgotPasswordAction } = await import("./forgot-password-action");
const { resetPasswordAction } = await import("./reset-password-action");

const TOKEN = "a".repeat(64);

function form(fields: Record<string, string>): FormData {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
}

/**
 * Staff reset and owner-invite links are keyed on the account, so the admin's forgot and reset forms
 * must reach the account-level staff routes, never the shopper ones (which find no staff and refuse
 * account tokens): without a shop header, with the browser's IP.
 */
describe("staff password actions", () => {
    beforeEach(() => {
        post.mockReset();
        clientOptions.mockReset();
    });

    it("forgot asks the account-level staff route with the browser's IP and no shop header", async () => {
        post.mockResolvedValue({ data: { data: { accepted: true } } });
        const state = await forgotPasswordAction({ ok: false, error: null }, form({ email: " owner@shop.test " }));
        expect(state).toEqual({ ok: true, error: null });
        expect(post).toHaveBeenCalledWith("/api/v1/staff/auth/password/forgot", { body: { email: "owner@shop.test" } });
        const options = clientOptions.mock.calls[0]![0] as { headers: Record<string, string>; token?: string; locale: string };
        expect(options.headers).toEqual({ "x-forwarded-for": "203.0.113.7" });
        expect(options.token).toBeUndefined();
        expect(options.locale).toBe("fa");
    });

    it("reset redeems the token on the account-level staff route and sends the user to login", async () => {
        post.mockResolvedValue({ data: { data: { reset: true } } });
        const state = await resetPasswordAction(
            { ok: false, error: null },
            form({ token: TOKEN, password: "Brandnew123", confirm: "Brandnew123" }),
        );
        expect(post).toHaveBeenCalledWith("/api/v1/staff/auth/password/reset", {
            body: { token: TOKEN, password: "Brandnew123" },
        });
        expect(state).toEqual({ ok: true, error: null, redirectTo: "/login" });
    });

    it("maps E_STAFF_RESET_INVALID to the invalid-link message", async () => {
        post.mockRejectedValue(new BackendError(422, { errors: [{ code: "E_STAFF_RESET_INVALID" }] }));
        const state = await resetPasswordAction(
            { ok: false, error: null },
            form({ token: TOKEN, password: "Brandnew123", confirm: "Brandnew123" }),
        );
        expect(state).toEqual({ ok: false, error: "invalidLink" });
    });

    it("maps any other 422 to the password rule", async () => {
        post.mockRejectedValue(new BackendError(422, { errors: [{ code: "E_VALIDATION_ERROR", field: "password" }] }));
        const state = await resetPasswordAction(
            { ok: false, error: null },
            form({ token: TOKEN, password: "Brandnew123", confirm: "Brandnew123" }),
        );
        expect(state).toEqual({ ok: false, error: "weakPassword" });
    });
});
