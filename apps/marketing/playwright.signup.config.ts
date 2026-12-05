import { defineConfig } from "@playwright/test";

import base from "./playwright.config";

/**
 * The signup e2e run (PLAN P9 ACCEPTANCE), against a build made with the flag on:
 *
 *   NEXT_PUBLIC_SIGNUP_OPEN=true pnpm --filter @raayti/marketing build
 *   pnpm --filter @raayti/marketing exec playwright test -c playwright.signup.config.ts
 *
 * It starts the scripted API stand-in (`tests/signup/api-stub.mjs`, :3434) and `next start` on :3003
 * pointed at it, with the admin template on :3435, whose handoff route each test answers itself. The
 * stub scripts every refusal the page has copy for, so each error state renders from a real server
 * action round trip; a happy path against the real API and its mock SMS gateway is the owner-run
 * staging check (`docs/launch-checklist.md`). One heavy job at a time: never next to a build.
 */
const PORT = process.env.MARKETING_PORT ?? "3003";
const STUB_PORT = process.env.STUB_PORT ?? "3434";
export const ADMIN_TEMPLATE = "http://{slug}.admin.localhost:3435";

export default defineConfig({
    ...base,
    testDir: "./tests/signup",
    testMatch: /.*\.spec\.ts/,
    testIgnore: [],
    projects: base.projects?.filter((project) => ["390", "768", "1440"].includes(project.name ?? "")),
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
            env: { API_BASE_URL: `http://127.0.0.1:${STUB_PORT}`, ADMIN_URL_TEMPLATE: ADMIN_TEMPLATE },
            timeout: 120_000,
        },
    ],
});
