import "server-only";
import { getLocale } from "next-intl/server";
import { type ReactNode, Suspense } from "react";

import { getMe } from "#/lib/data";
import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { safeNext } from "#/lib/safe-next";

/** The signed-in shopper a {@link ShopperHole} renders for. */
export type Shopper = NonNullable<Awaited<ReturnType<typeof getMe>>>;

/**
 * A live hole (docs/performance.md §12): the personal, per-request part of a page, streamed into
 * the cached shell. Everything outside it (the shop's chrome, the page frame) is prerendered and
 * shown the moment a shopper clicks; the hole's `fallback` holds the place until the content
 * streams in, so it must have the final content's geometry (no layout shift).
 *
 * Any read of the shopper's data (session, cart, orders, alerts, lists, addresses) or of the
 * request (`searchParams`, cookies) goes inside a hole. A read in the route component itself
 * blocks the whole page and every navigation into it (`next dev` reports a blocking-route
 * insight; lint `raayti/personal-read-in-hole`; crawler `scripts/insights-crawl.mjs`).
 */
export function LiveHole({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
    return <Suspense fallback={fallback}>{children}</Suspense>;
}

/**
 * A {@link LiveHole} for a signed-in shopper's page: it reads the session inside the hole and
 * renders `children` with the shopper, or sends a guest (or an expired session) to the OTP sign-in,
 * coming back to `returnTo` afterwards.
 *
 * The redirect runs inside the hole, after the cached shell has streamed: on a hard load it is a
 * client-side redirect in a 200 response, on a client navigation the router follows it. A guest
 * without any session cookie never gets that far: the proxy answers `/account*` with a 307 to the
 * sign-in first (`guestSignInRedirect`), so this branch covers expired or revoked sessions.
 *
 * `returnTo` is the page's own path without the locale prefix (a promise when it needs a dynamic
 * route param, which is runtime data and must be awaited inside the hole too).
 */
export function ShopperHole({
    fallback,
    returnTo,
    children,
}: {
    fallback: ReactNode;
    returnTo: string | Promise<string>;
    children: (shopper: Shopper) => ReactNode | Promise<ReactNode>;
}) {
    return (
        <Suspense fallback={fallback}>
            <ShopperGate returnTo={returnTo} render={children} />
        </Suspense>
    );
}

/**
 * The sign-in page's invisible hole: a shopper who is already signed in goes straight on to the
 * page's `?next=` (or the account). The proxy answers that case first (`signedInRedirect`); this
 * covers the moment right after signing in and an API too slow for the proxy. Renders nothing, so the sign-in form around it stays in the
 * cached shell.
 */
export function SignedInRedirect({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
    return (
        <Suspense fallback={null}>
            <SignedInGate searchParams={searchParams} />
        </Suspense>
    );
}

async function SignedInGate({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
    const [query, shopper] = await Promise.all([searchParams, getMe()]);
    if (shopper) redirect({ href: safeNext(query.next), locale: await getLocale() });
    return null;
}

async function ShopperGate({
    returnTo,
    render,
}: {
    returnTo: string | Promise<string>;
    render: (shopper: Shopper) => ReactNode | Promise<ReactNode>;
}) {
    const shopper = await getMe();
    if (!shopper) {
        const [path, locale] = await Promise.all([returnTo, getLocale()]);
        return redirect({ href: routes.login.generate(undefined, { next: path }), locale });
    }
    return render(shopper);
}
