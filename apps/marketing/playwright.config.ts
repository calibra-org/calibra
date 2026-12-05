import { defineConfig, devices } from "@playwright/test";

/**
 * raayti.com's browser checks (PLAN §4 P1.10, extended in P10): the shell probes (`tests/shell.spec.ts`:
 * header geometry, fonts, letter-spacing, network origin, keyboard order) and the visual baselines
 * (`tests/visual.spec.ts`, tagged `@visual`).
 *
 * Five projects (PLAN P10.1): the three review widths and a reduced-motion run at 390 and at 1440.
 * The 390 projects are a touch phone (`isMobile`, `hasTouch`), so `(hover: hover)` is false there, as
 * on a real one.
 *
 * Committed baselines (`tests/__screenshots__/<project>/`) come from CI's Linux image only (the
 * `marketing-visual` workflow): font rasterisation differs between machines. A run outside CI
 * compares against `tests/__screenshots__/local/<project>/` instead, which is git-ignored, so a
 * laptop can generate and check its own baselines without ever touching the committed ones:
 *
 *   NEXT_PUBLIC_HERO_TEST_HOOK=1 pnpm --filter @raayti/marketing build
 *   pnpm --filter @raayti/marketing exec playwright test --update-snapshots=missing   # first local run
 *   pnpm --filter @raayti/marketing exec playwright test                              # every run after
 *
 * `NEXT_PUBLIC_HERO_TEST_HOOK=1` lets `?hero=final` mount in a production build (never set on a deploy).
 * `BASE_URL` points the run at a server that is already up (a dev server, staging); without it the
 * config starts `next start` on :3003, which needs a finished build. One heavy job at a time: never
 * next to a build or another browser run.
 */
const PORT = process.env.MARKETING_PORT ?? "3003";
const BASE_URL = process.env.BASE_URL ?? `http://localhost:${PORT}`;
/** CI's Linux baselines are the committed ones; any other machine keeps its own, git-ignored. */
const SNAPSHOTS = process.env.CI ? "{testDir}/__screenshots__" : "{testDir}/__screenshots__/local";

export default defineConfig({
    testDir: "./tests",
    /** The signup e2e needs a flag-on build and the API stand-in: `playwright.signup.config.ts`. */
    testIgnore: ["**/signup/**"],
    snapshotPathTemplate: `${SNAPSHOTS}/{projectName}/{arg}{ext}`,
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
    expect: {
        toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: "disabled", caret: "hide" },
    },
    use: {
        baseURL: BASE_URL,
        locale: "fa-IR",
        colorScheme: "light",
        trace: "on-first-retry",
    },
    projects: [
        {
            name: "390",
            use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
        },
        {
            name: "390-reduced-motion",
            use: {
                ...devices["Desktop Chrome"],
                viewport: { width: 390, height: 844 },
                isMobile: true,
                hasTouch: true,
                reducedMotion: "reduce",
            },
        },
        { name: "768", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } } },
        { name: "1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
        {
            name: "1440-reduced-motion",
            use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" },
        },
    ],
    webServer: process.env.BASE_URL
        ? undefined
        : {
              command: `pnpm exec next start -p ${PORT}`,
              url: `${BASE_URL}/api/health`,
              reuseExistingServer: !process.env.CI,
              timeout: 120_000,
          },
});
