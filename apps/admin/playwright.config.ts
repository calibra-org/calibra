import { defineConfig, devices } from "@playwright/test";

/**
 * One admin host for every shop (`docs/multi-workspace.md` §2.1): pages live at
 * `admin.<domain>/<shop>/…`, so the base URL is the admin host itself and specs put the shop in the
 * path (`tests/e2e/support.ts`). Pin `NEXT_PUBLIC_ADMIN_ROOT` for the auto-started dev server so the
 * old `<slug>.admin.localhost` hosts are recognised and redirected. Point `BASE_URL` at a spin's
 * admin (`pnpm -s spin url <slug> admin`); its edge certificate is local, hence `ignoreHTTPSErrors`.
 */
const PORT = process.env.ADMIN_PORT ?? "3001";
const ROOT = process.env.ADMIN_ROOT ?? "admin.localhost";
const BASE_URL = process.env.BASE_URL ?? `http://${ROOT}:${PORT}`;

export default defineConfig({
    testDir: "./tests/e2e",
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.PLAYWRIGHT_WORKERS ? Number(process.env.PLAYWRIGHT_WORKERS) : undefined,
    reporter: process.env.CI ? "github" : "html",
    use: {
        baseURL: BASE_URL,
        trace: "on-first-retry",
        ignoreHTTPSErrors: true,
    },
    projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
    webServer: process.env.BASE_URL
        ? undefined
        : {
              command: "pnpm dev",
              url: `http://localhost:${PORT}`,
              env: { NEXT_PUBLIC_ADMIN_ROOT: ROOT },
              reuseExistingServer: !process.env.CI,
              timeout: 120_000,
          },
});
