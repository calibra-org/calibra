import createMiddleware from "next-intl/middleware";

import { routing } from "#/lib/i18n/routing";

/**
 * The marketing request pipeline: next-intl locale routing only (`/` is served from `[locale]=fa`).
 * No tenant, no session, no cookie — detection and the locale cookie are off in `routing`.
 */
export default createMiddleware(routing);

export const config = {
    matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
