import type { NextRequest } from "next/server";

import { callSignup } from "#/lib/signup/api";
import { readSlugVerdict } from "#/lib/signup/flow";
import { signupOpen } from "#/lib/site";

/**
 * E2 for the sign-up's live address check: `GET ?slug=bahar` → the API's verdict, or `null` when it
 * cannot answer (the form then says nothing and E5 judges the address on submit). A route handler
 * and not a server action, because actions run one after another: on a slow connection a check still
 * in flight would hold the submit behind it, and a check for an address already typed over could not
 * be aborted. Addresses are public DNS labels, so there is nothing to protect here; the API's per-IP
 * limit applies through the forwarded client address.
 */
export async function GET(request: NextRequest) {
    const slug = request.nextUrl.searchParams.get("slug")?.trim().slice(0, 100);
    const answer =
        signupOpen && slug ? await callSignup(`/slug-check?slug=${encodeURIComponent(slug)}`, { method: "GET" }) : null;
    const verdict = answer?.status === 200 ? readSlugVerdict(answer.data) : null;
    return Response.json(verdict, { headers: { "Cache-Control": "no-store" } });
}
