import { cookies } from "next/headers";

import { INVITATION_TOKEN_RE } from "#/lib/invitations/arrival";
import { writeInviteToken } from "#/lib/session-cookies";

interface RouteContext {
    params: Promise<{ locale: string; token: string }>;
}

/**
 * The invitation email's link, `/invite/<token>` (`docs/multi-workspace.md` §5.2.6). The token is
 * moved out of the URL at once: parked in a 15-minute httpOnly cookie, then a 303 to `/invite`, so
 * it never sits in the address bar, the history, a `Referer` or an analytics beacon. A malformed
 * token parks nothing, and the page then says the link is not valid.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
    const { locale, token } = await context.params;
    if (INVITATION_TOKEN_RE.test(token)) writeInviteToken(await cookies(), token);
    return new Response(null, {
        status: 303,
        headers: {
            location: locale === "en" ? "/en/invite" : "/invite",
            "referrer-policy": "no-referrer",
            "cache-control": "no-store",
        },
    });
}
