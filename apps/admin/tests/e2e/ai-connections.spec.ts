import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";

import { API, inShop } from "./support";

/**
 * Connecting an AI app end to end (`docs/mcp.md` §2.4, WP-4 acceptance): a test client registers
 * (DCR) and starts `/oauth/authorize`; the owner sees the consent page with the redirect host first
 * (the client is unverified), allows read access, lands back on the client's loopback callback with a
 * code, finds the connection on `/ai` and disconnects it. A forged `javascript:` redirect from the
 * approve call is refused by the page's own redirect check.
 *
 * Needs the live stack with MCP on (`MCP_ENABLED`, `OAUTH_DCR_ENABLED`) and the demo shops seeded:
 *
 *   BASE_URL=$(pnpm -s spin url <slug> admin) ADMIN_API_BASE_URL=$(pnpm -s spin url <slug> api) \
 *   pnpm --filter @raayti/admin test:e2e ai-connections
 *
 * The client's loopback callback is never served: the browser's request to it is intercepted and
 * answered here, which is also how the test reads the returned `code`.
 */

const CALLBACK = "http://127.0.0.1:53682/callback";

/** A unique client name per run, so the `/ai` row is this run's. */
function clientName(): string {
    return `E2E test client ${randomBytes(3).toString("hex")}`;
}

/** Registers a DCR client, or `null` when DCR is off on this stack (the spec then skips). */
async function registerClient(request: APIRequestContext, name: string): Promise<string | null> {
    const response = await request.post(`${API}/api/v1/oauth/register`, {
        data: {
            client_name: name,
            redirect_uris: [CALLBACK],
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
        },
    });
    if (response.status() !== 201) return null;
    return ((await response.json()) as { client_id: string }).client_id;
}

/** Starts the authorization and returns the consent page's path (`/oauth/consent?request=mar_…`). */
async function startAuthorization(request: APIRequestContext, clientId: string, scope: string): Promise<string> {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const query = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "e2e-state",
        scope,
    });
    const response = await request.get(`${API}/api/v1/oauth/authorize?${query.toString()}`, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    const location = new URL(response.headers().location ?? "");
    expect(location.pathname).toBe("/oauth/consent");
    expect(location.searchParams.get("request")).toMatch(/^mar_[A-Za-z0-9_-]{32}$/);
    return `${location.pathname}${location.search}`;
}

/** Answers the client's loopback callback and resolves with the URL the browser was sent to. */
async function captureCallback(page: Page): Promise<() => Promise<URL>> {
    let resolve: (url: URL) => void = () => undefined;
    const reached = new Promise<URL>((done) => {
        resolve = done;
    });
    await page.route(`${CALLBACK}**`, async (route) => {
        resolve(new URL(route.request().url()));
        await route.fulfill({ status: 200, contentType: "text/plain", body: "ok" });
    });
    return () => reached;
}

test.describe("connect an AI app", () => {
    test("allow read, see it listed, disconnect it", async ({ page, request }) => {
        const name = clientName();
        const clientId = await registerClient(request, name);
        test.skip(clientId === null, "DCR is off on this stack (OAUTH_DCR_ENABLED)");
        const consent = await startAuthorization(request, clientId as string, "shop:read shop:write");

        const response = await page.goto(consent);
        expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
        expect(response?.headers()["referrer-policy"]).toBe("no-referrer");

        /** Unverified: the redirect host leads, the app's own name is secondary, warnings show. */
        await expect(page.getByTestId("consent-identity")).toHaveText("127.0.0.1");
        await expect(page.getByText(name)).toBeVisible();
        await expect(page.getByTestId("consent-warnings")).toBeVisible();
        /** Read is preselected for an unverified app. */
        await expect(page.getByTestId("consent-access-read")).toHaveAttribute("data-checked", "");

        const callback = await captureCallback(page);
        await page.getByTestId("consent-allow").click();
        const returned = await callback();
        expect(returned.searchParams.get("code")).toMatch(/^mac_/);
        expect(returned.searchParams.get("state")).toBe("e2e-state");
        expect(returned.searchParams.get("iss")).toBeTruthy();

        await page.goto(inShop("/ai"));
        const row = page.getByRole("row").filter({ hasText: name });
        await expect(row).toBeVisible();
        await row.getByRole("button").click();
        await page.getByRole("alertdialog").getByRole("button").last().click();
        await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
    });

    test("deny goes back to the app with access_denied", async ({ page, request }) => {
        const clientId = await registerClient(request, clientName());
        test.skip(clientId === null, "DCR is off on this stack (OAUTH_DCR_ENABLED)");
        await page.goto(await startAuthorization(request, clientId as string, "shop:read"));

        const callback = await captureCallback(page);
        await page.getByTestId("consent-deny").click();
        const returned = await callback();
        expect(returned.searchParams.get("error")).toBe("access_denied");
        expect(returned.searchParams.get("state")).toBe("e2e-state");
    });

    test("a javascript: redirect is never followed", async ({ page, request }) => {
        const clientId = await registerClient(request, clientName());
        test.skip(clientId === null, "DCR is off on this stack (OAUTH_DCR_ENABLED)");
        const consent = await startAuthorization(request, clientId as string, "shop:read");
        await page.goto(consent);

        /** Forge the approve answer: the page must refuse to navigate even if the API were wrong. */
        await page.route("**/api/admin/*/ai/authorizations", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ data: { redirect_to: "javascript:alert(document.domain)" } }),
            }),
        );
        let dialogs = 0;
        page.on("dialog", (dialog) => {
            dialogs += 1;
            void dialog.dismiss();
        });
        await page.getByTestId("consent-allow").click();

        await expect(page.getByRole("heading", { level: 1 })).toHaveText(/نمی‌رویم|won't open/);
        expect(new URL(page.url()).pathname).toBe("/oauth/consent");
        expect(dialogs).toBe(0);
    });

    test("an unknown request reads as not found", async ({ page }) => {
        await page.goto(`/oauth/consent?request=mar_${"x".repeat(32)}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByTestId("consent-allow")).toHaveCount(0);
    });
});
