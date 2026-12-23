import { defineConfig } from "@playwright/test";

import base from "./playwright.config";

/**
 * The signup e2e run (PLAN P9 ACCEPTANCE), against a build whose «ورود» points at the admin stand-in.
 * With the hero hook the same build serves the default run (`playwright.config.ts`) too:
 *
 *   NEXT_PUBLIC_HERO_TEST_HOOK=1 NEXT_PUBLIC_ADMIN_ORIGIN=http://admin.localhost:3435 \
 *     NEXT_PUBLIC_SITE_URL=http://localhost:3003 pnpm --filter @raayti/marketing build
 *   pnpm --filter @raayti/marketing exec playwright test -c playwright.signup.config.ts
 *
 * It starts the scripted API stand-in (`tests/signup/api-stub.mjs`, :3434) and `next start` on :3003
 * pointed at it, with the admin template on :3435 (one admin host, the shop in the path), whose
 * handoff route each test answers itself. The
 * stub scripts every refusal the page has copy for, so each error state renders from a real server
 * action round trip. With `SIGNUP_LIVE_API` set, the marketing server talks to that API instead and
 * only `live.spec.ts` runs (the stub still serves the admin stand-in on :3435). One heavy job at a
 * time: never next to a build.
 */
const PORT = process.env.MARKETING_PORT ?? "3003";
const STUB_PORT = process.env.STUB_PORT ?? "3434";
export const ADMIN_TEMPLATE = "http://admin.localhost:3435/{slug}";

export default defineConfig({
    ...base,
    testDir: "./tests/signup",
    testMatch: /.*\.spec\.ts/,
    testIgnore: [],
    projects: base.projects?.filter((project) =>
        ["390", "390-reduced-motion", "768", "1440", "1440-reduced-motion"].includes(project.name ?? ""),
    ),
    webServer: [
        {
            command: `node tests/signup/api-stub.mjs ${STUB_PORT}`,
            url: `http://127.0.0.1:${STUB_PORT}/__stub/creates`,
            reuseExistingServer: false,
            env: { ADMIN_URL_TEMPLATE: ADMIN_TEMPLATE },
            timeout: 30_000,
        },
        {
            command: `pnpm exec next start -p ${PORT}`,
            url: `http://localhost:${PORT}/api/health`,
            reuseExistingServer: false,
            env: {
                API_BASE_URL: process.env.SIGNUP_LIVE_API ?? `http://127.0.0.1:${STUB_PORT}`,
                ADMIN_URL_TEMPLATE: ADMIN_TEMPLATE,
            },
            timeout: 120_000,
        },
    ],
});
