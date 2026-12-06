import { type APIRequestContext, type BrowserContext, expect, type Page, test as base } from "@playwright/test";
import { join } from "node:path";

import { API, inShop, login, PASSWORD, TEAM_EMAIL } from "./support";

/**
 * The single admin host end to end (`docs/multi-workspace.md` §5.2, §7): one sign-in, the shop in
 * the path, switching shops, role-gated navigation, accepting an invitation, creating a shop, the
 * old per-shop hosts redirecting, and console impersonation. It needs the live stack with the demo
 * shops seeded (a spin), because membership, roles and invitations only exist against the API:
 *
 *   BASE_URL=$(pnpm -s spin url <slug> admin) ADMIN_API_BASE_URL=$(pnpm -s spin url <slug> api) \
 *   MAILPIT_URL=$(pnpm -s spin url <slug> mailpit) pnpm --filter @raayti/admin test:e2e multi-shop
 *
 * `team@raayti.dev` is owner of aurora, admin of mehr and staff of kasra; the invitation test reads
 * the mail from Mailpit and is skipped without `MAILPIT_URL`.
 *
 * The API allows five sign-ins a minute per IP, so each worker signs `team@raayti.dev` in **once**
 * and every test starts from that saved session; the specs that need a signed-out browser clear it.
 */

/** Every test starts signed in as `team@raayti.dev`, from one sign-in per worker. */
const test = base.extend<object, { teamState: string }>({
    teamState: [
        async ({ browser }, provide, workerInfo) => {
            const file = join(workerInfo.project.outputDir, `.team-state-${workerInfo.workerIndex}.json`);
            const context = await browser.newContext({ baseURL: workerInfo.project.use.baseURL, ignoreHTTPSErrors: true });
            await login(await context.newPage(), TEAM_EMAIL);
            await context.storageState({ path: file });
            await context.close();
            await provide(file);
        },
        { scope: "worker" },
    ],
    storageState: async ({ teamState }, provide) => provide(teamState),
});

const SIGNED_OUT = { cookies: [], origins: [] };

const MAILPIT = process.env.MAILPIT_URL?.replace(/\/+$/, "");
const PLATFORM_EMAIL = process.env.PLATFORM_LOGIN_EMAIL ?? "platform@raayti.dev";

function baseUrl(): URL {
    return new URL(test.info().project.use.baseURL ?? "http://admin.localhost:3001");
}

async function signInAsTeam(page: Page) {
    await login(page, TEAM_EMAIL);
}

test.describe("one sign-in, the shop in the path", () => {
    test("a multi-shop account lands on its shops, or on the last one it chose", async ({ page }) => {
        await signInAsTeam(page);
        await page.goto("/");
        await expect(page).toHaveURL(/\/(shops|aurora|mehr|kasra)(\/dashboard)?\/?$/);

        await page.goto("/shops");
        for (const name of [/aurora|آرورا/i, /mehr|مهر/i, /kasra|کسری/i]) {
            await expect(page.getByRole("main").getByText(name).first()).toBeVisible();
        }
    });

    test("an unknown shop or one the account is not in shows the not-found page", async ({ page }) => {
        await signInAsTeam(page);
        const response = await page.goto("/no-such-shop-e2e/dashboard");
        expect(response?.status()).toBe(404);
    });
});

test.describe("signed out", () => {
    test.use({ storageState: SIGNED_OUT });

    test("a signed-out visit to a shop page signs in and comes back", async ({ page }) => {
        await page.goto(inShop("/orders", "aurora"));
        await expect(page).toHaveURL(/\/login\?next=/);
        await page.getByLabel(/ایمیل|email/i).fill(TEAM_EMAIL);
        await page.getByLabel(/رمز|password/i).fill(PASSWORD);
        await page.getByRole("button", { name: /ورود|sign in|log in/i }).click();
        await expect(page).toHaveURL(/\/aurora\/orders/);
    });
});

test.describe("switching shops", () => {
    test("the switcher carries a static page into the other shop", async ({ page }) => {
        await signInAsTeam(page);
        await page.goto(inShop("/orders", "aurora"));
        await page.getByTestId("shop-switcher").click();
        await page.getByTestId("shop-switcher-item-mehr").click();
        await expect(page).toHaveURL(/\/mehr\/orders\/?$/);
    });

    test("a record page falls back to the other shop's dashboard", async ({ page }) => {
        await signInAsTeam(page);
        await page.goto(inShop("/settings/general", "aurora"));
        await page.getByTestId("shop-switcher").click();
        await page.getByTestId("shop-switcher-item-mehr").click();
        await expect(page).toHaveURL(/\/mehr\/(dashboard|settings\/general)\/?$/);
    });
});

test.describe("role-gated navigation", () => {
    test("staff see the day-to-day sections only: no design, templates or settings", async ({ page }) => {
        await signInAsTeam(page);
        await page.goto(inShop("/dashboard", "kasra"));
        await expect(page.locator('a[href$="/kasra/orders"]').first()).toBeVisible();
        for (const path of ["/kasra/design", "/kasra/templates", "/kasra/settings/general"]) {
            await expect(page.locator(`a[href$="${path}"]`)).toHaveCount(0);
        }
    });

    for (const [who, path, shop] of [
        ["staff", "/settings/general", "kasra"],
        ["staff", "/design", "kasra"],
        ["staff", "/settings/team", "kasra"],
        ["an admin", "/subscription", "mehr"],
    ] as const) {
        test(`${who} opening ${path} by URL gets the not-found page`, async ({ page }) => {
            await signInAsTeam(page);
            await page.goto(inShop(path, shop));
            await expect(page.getByTestId("shop-page-not-found")).toBeVisible();
        });
    }

    test("an admin manages the team but cannot touch an owner", async ({ page }) => {
        await signInAsTeam(page);
        await page.goto(inShop("/settings/team", "mehr"));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByRole("combobox", { name: /admin@mehr\.raayti\.dev/ })).toBeDisabled();
    });
});

/** The newest invitation link Mailpit holds for `email`. */
async function invitationLink(request: APIRequestContext, email: string): Promise<string> {
    let link: string | null = null;
    await expect
        .poll(
            async () => {
                const search = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
                const messages = ((await search.json()) as { messages?: { ID: string }[] }).messages ?? [];
                if (messages.length === 0) return null;
                const message = await request.get(`${MAILPIT}/api/v1/message/${messages[0]!.ID}`);
                const body = (await message.json()) as { Text?: string; HTML?: string };
                link =
                    /https?:\/\/[^\s"'<>]+\/invite\/[A-Za-z0-9_-]{43}/.exec(`${body.Text ?? ""} ${body.HTML ?? ""}`)?.[0] ?? null;
                return link;
            },
            { timeout: 15_000 },
        )
        .not.toBeNull();
    return link!;
}

test.describe("invitations", () => {
    test.skip(!MAILPIT, "needs MAILPIT_URL to read the invitation mail");

    test("an owner invites a new person, who registers from the link and lands in the shop", async ({
        page,
        browser,
        request,
    }) => {
        test.setTimeout(90_000);
        const email = `e2e-invite-${Date.now()}@raayti.dev`;
        await signInAsTeam(page);
        await page.goto(inShop("/settings/team", "aurora"));
        await page.getByRole("button", { name: /دعوت عضو|Invite member/i }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel(/ایمیل|Email/i).fill(email);
        await dialog.getByRole("button", { name: /فرستادن دعوت|Send invitation/i }).click();
        await expect(page.getByText(email).first()).toBeVisible();

        const link = await invitationLink(request, email);
        /** A fresh browser: new contexts inherit the project's saved team session otherwise. */
        const invitee: BrowserContext = await browser.newContext({ ignoreHTTPSErrors: true, storageState: SIGNED_OUT });
        const guest = await invitee.newPage();
        await guest.goto(link);
        await expect(guest).toHaveURL(/\/invite\/?$/);
        await guest.getByLabel(/نام شما|Your name/i).fill("E2E Invitee");
        await guest.getByLabel(/^رمز عبور$|^Password$/i).fill(PASSWORD);
        await guest.getByLabel(/تکرار رمز|Repeat password/i).fill(PASSWORD);
        await guest.getByRole("button", { name: /ساخت حساب|Create account/i }).click();
        await expect(guest).toHaveURL(/\/aurora\/dashboard/);
        await invitee.close();
    });
});

test.describe("creating a shop", () => {
    test("an account with a verified phone creates a shop and lands in it, or sees the cap", async ({ page }) => {
        await signInAsTeam(page);
        await page.goto("/shops/new");
        const submit = page.getByRole("button", { name: /^ساخت فروشگاه$|^Create shop$/i });
        if (
            await page
                .getByText(/سقف|limit of/i)
                .first()
                .isVisible()
        ) {
            await expect(submit).toHaveCount(0);
            return;
        }
        const slug = `e2e-${Date.now().toString(36)}`;
        await page.getByLabel(/نام فروشگاه|Shop name/i).fill(`E2E ${slug}`);
        await page.getByLabel(/نشانی فروشگاه|Shop address/i).fill(slug);
        await submit.click();
        await expect(page).toHaveURL(new RegExp(`/${slug}/dashboard`), { timeout: 30_000 });
    });
});

test.describe("old per-shop hosts", () => {
    test("redirect permanently to the shop's path on the single host, keeping the path and query", async ({ request }) => {
        const base = baseUrl();
        const legacy = new URL(base);
        legacy.hostname = `aurora.${base.hostname}`;
        legacy.pathname = "/orders";
        legacy.search = "?tab=open";
        const response = await request.get(legacy.toString(), { maxRedirects: 0 });
        expect(response.status()).toBe(308);
        expect(response.headers().location).toBe(`${base.origin}/aurora/orders?tab=open`);
    });
});

/** A console impersonation token for aurora's owner, minted through the platform API. */
async function mintImpersonation(request: APIRequestContext): Promise<{ token: string; url: string }> {
    const signIn = await request.post(`${API}/api/v1/platform/auth/login`, {
        data: { email: PLATFORM_EMAIL, password: PASSWORD },
    });
    const platformToken = ((await signIn.json()) as { data: { token: { value: string } } }).data.token.value;
    const grant = await request.post(`${API}/api/v1/platform/tenants/1/impersonate`, {
        headers: { authorization: `Bearer ${platformToken}` },
        data: { reason: "e2e: impersonation banner" },
    });
    const body = (await grant.json()) as { data: { token: { value: string }; impersonate_url: string } };
    return { token: body.data.token.value, url: body.data.impersonate_url };
}

test.describe("console impersonation", () => {
    test.use({ storageState: SIGNED_OUT });

    test("lands in the pinned shop with the banner, and exit leaves it", async ({ page, request }) => {
        const { token } = await mintImpersonation(request);
        await page.goto(`/api/impersonate?token=${encodeURIComponent(token)}`);
        await expect(page).toHaveURL(/\/aurora\/dashboard/);
        const banner = page.getByRole("alert");
        await expect(banner).toBeVisible();
        await banner.getByRole("button", { name: /خروج|exit/i }).click();
        await expect(page).not.toHaveURL(/\/aurora\/dashboard/);
    });

    test("a plain account token is refused", async ({ page }) => {
        await page.goto("/api/impersonate?token=act_not-an-impersonation-token");
        await expect(page).toHaveURL(/\/login/);
    });
});
