import type { Page } from "@playwright/test";

/**
 * Shared e2e helpers for the single admin host (`docs/multi-workspace.md` §2.1). Every shop page
 * lives at `admin.<domain>/<shop>/…`, so specs write shop-relative paths and wrap them in
 * {@link inShop}. Against a spin:
 *
 *   BASE_URL=https://admin.<slug>.raayti.localhost:<edge-port> \
 *   ADMIN_API_BASE_URL=http://localhost:<api-port> pnpm --filter @raayti/admin test:e2e
 *
 * `pnpm -s spin url <slug> admin` and `pnpm -s spin url <slug> api` print both.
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

/** `/orders` → `/aurora/orders`, `/en/orders` → `/en/aurora/orders`, `/` → `/aurora`. */
export function inShop(path: string, shop: string = SHOP): string {
    const english = path === "/en" || path.startsWith("/en/") || path.startsWith("/en?");
    const rest = english ? path.slice(3) || "/" : path;
    const prefixed = rest === "/" ? `/${shop}` : rest.startsWith("/?") ? `/${shop}${rest.slice(1)}` : `/${shop}${rest}`;
    return english ? `/en${prefixed}` : prefixed;
}

/** Signs in through the form (once per context: a signed-in visit to `/login` moves on at once). */
export async function login(
    page: Page,
    email: string = LOGIN_EMAIL,
    options: { locale?: "fa" | "en"; next?: string } = {},
): Promise<void> {
    const prefix = options.locale === "en" ? "/en" : "";
    const query = options.next ? `?next=${encodeURIComponent(options.next)}` : "";
    await page.goto(`${prefix}/login${query}`);
    if (!new URL(page.url()).pathname.endsWith("/login")) return;
    await page.getByLabel(/ایمیل|email/i).fill(email);
    await page.getByLabel(/رمز|password/i).fill(PASSWORD);
    await page.getByRole("button", { name: /ورود|sign in|log in|login/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"));
}
