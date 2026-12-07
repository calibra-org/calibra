import { test as setup } from "@playwright/test";
import { existsSync } from "node:fs";

import { LOGIN_EMAIL, login, OWNER_STATE, TEAM_EMAIL, TEAM_STATE } from "./support";

/**
 * Signs each e2e account in **once** and saves its session for every spec (`playwright.config.ts`
 * makes {@link OWNER_STATE} the default `storageState`; `multi-shop.spec.ts` uses
 * {@link TEAM_STATE}). The API allows five staff sign-ins a minute per IP and per email, so a suite
 * that signed in through the form per test could never pass against it. A session saved by an
 * earlier run is reused while the panel still accepts it, so back-to-back runs sign in no one.
 */
for (const [email, path] of [
    [LOGIN_EMAIL, OWNER_STATE],
    [TEAM_EMAIL, TEAM_STATE],
] as const) {
    setup(`sign in ${email}`, async ({ browser, baseURL }) => {
        const context = await browser.newContext({
            baseURL,
            ignoreHTTPSErrors: true,
            storageState: existsSync(path) ? path : undefined,
        });
        await login(await context.newPage(), email);
        await context.storageState({ path });
        await context.close();
    });
}
