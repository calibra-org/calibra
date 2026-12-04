import { defineConfig, devices } from "@playwright/test";

/**
 * raayti.com's browser checks (PLAN §4 P1.10, extended in P10): the shell probes (`tests/shell.spec.ts`:
 * header geometry, fonts, letter-spacing, network origin, keyboard order) and the visual baselines
 * (`tests/visual.spec.ts`, tagged `@visual`).
 *
 * Four projects: the three review widths and a reduced-motion run at 1440. The 390 project is a
 * touch phone (`isMobile`, `hasTouch`), so `(hover: hover)` is false there, as on a real one.
 *
 * Baselines are generated in CI's Linux image only (the `marketing-visual` workflow), never on a
 * laptop: font rasterisation differs between machines. Locally run the probes alone:
 *
 *   pnpm --filter @raayti/marketing build && pnpm --filter @raayti/marketing exec playwright test --grep-invert @visual
 *
 * `BASE_URL` points the run at a server that is already up (a dev server, staging); without it the
 * config starts `next start` on :3003, which needs a finished build. One heavy job at a time: never
 * next to a build or another browser run.
 */
const PORT = process.env.MARKETING_PORT ?? "3003";
const BASE_URL = process.env.BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
    testDir: "./tests",
    snapshotPathTemplate: "{testDir}/__screenshots__/{projectName}/{arg}{ext}",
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
