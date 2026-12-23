import type { Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * Shared e2e helpers for the single admin host (`docs/multi-workspace.md` §2.1). Every shop page
 * lives at `dashboard.<domain>/<shop>/…`, so specs write shop-relative paths and wrap them in
 * {@link inShop}. Against a spin:
 *
 *   BASE_URL=https://admin.<slug>.raayti.localhost:<edge-port> \
 *   ADMIN_API_BASE_URL=http://localhost:<api-port> pnpm --filter @raayti/admin test:e2e
 *
 * `pnpm -s spin url <slug> admin` and `pnpm -s spin url <slug> api` print both.
 *
 * Specs start signed in: the `setup` project (`auth.setup.ts`) signs each account in once and saves
 * its session, and every test reuses it ({@link OWNER_STATE} by default). A spec that needs a
 * signed-out browser uses {@link SIGNED_OUT}.
 */

/** The shop the read-only specs work in (aurora: the bulk dataset). */
export const SHOP = process.env.ADMIN_E2E_SHOP ?? "aurora";
/** aurora's owner, a one-shop account, so sign-in lands straight on its dashboard. */
export const LOGIN_EMAIL = process.env.ADMIN_LOGIN_EMAIL ?? "admin@bulk.raayti.dev";
export const PASSWORD = process.env.ADMIN_LOGIN_PASSWORD ?? "Passw0rd1!";
/** The cross-shop dev account: owner of aurora, admin of mehr, staff of kasra. */
export const TEAM_EMAIL = process.env.ADMIN_TEAM_EMAIL ?? "team@raayti.dev";
/** The API origin, for minting tokens the browser cannot (console impersonation). */
export const API = process.env.ADMIN_API_BASE_URL ?? "http://localhost:3333";

/** Where `auth.setup.ts` saves an account's session (named by email, so a changed account never reuses it). */
function stateFile(email: string): string {
    return fileURLToPath(new URL(`../../playwright/.auth/${encodeURIComponent(email)}.json`, import.meta.url));
}
/** The saved session of {@link LOGIN_EMAIL}, every spec's default `storageState`. */
export const OWNER_STATE = stateFile(LOGIN_EMAIL);
/** The saved session of {@link TEAM_EMAIL}. */
export const TEAM_STATE = stateFile(TEAM_EMAIL);
/** A browser with no session, for `test.use({ storageState: SIGNED_OUT })`. */
export const SIGNED_OUT = { cookies: [], origins: [] };

/** `/orders` → `/aurora/orders`, `/en/orders` → `/en/aurora/orders`, `/` → `/aurora`. */
export function inShop(path: string, shop: string = SHOP): string {
    const english = path === "/en" || path.startsWith("/en/") || path.startsWith("/en?");
    const rest = english ? path.slice(3) || "/" : path;
    const prefixed = rest === "/" ? `/${shop}` : rest.startsWith("/?") ? `/${shop}${rest.slice(1)}` : `/${shop}${rest}`;
    return english ? `/en${prefixed}` : prefixed;
}

/** The sign-in card opens on the mobile tab (unless `ADMIN_PHONE_LOGIN=false`); the suite signs in by password. */
export async function openEmailSignIn(page: Page): Promise<void> {
    await page.locator("form").first().waitFor();
    const tab = page.getByRole("tab", { name: /ایمیل|email/i });
    if (await tab.isVisible()) await tab.click();
}

/**
 * Signs in through the form, unless the context already holds a session: a signed-in visit to
 * `/login` moves on at once, which is what happens in every spec that starts from a saved state.
 */
export async function login(
    page: Page,
    email: string = LOGIN_EMAIL,
    options: { locale?: "fa" | "en"; next?: string } = {},
): Promise<void> {
    const prefix = options.locale === "en" ? "/en" : "";
    const query = options.next ? `?next=${encodeURIComponent(options.next)}` : "";
    await page.goto(`${prefix}/login${query}`);
    if (!new URL(page.url()).pathname.endsWith("/login")) return;
    await openEmailSignIn(page);
    await page.locator("input[name=email]").fill(email);
    await page.getByLabel(/رمز|password/i).fill(PASSWORD);
    await page.getByRole("button", { name: /ورود|sign in|log in|login/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"));
}
