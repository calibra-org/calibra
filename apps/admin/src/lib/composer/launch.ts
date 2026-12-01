import { formatDesignTarget, parseDesignTarget } from "@calibra/shared/composer-target";

/**
 * The launch route's (`app/api/composer/launch`) pure decisions, kept out of the route module (a
 * Next route file may only export its handlers) so they are unit-tested.
 */

/**
 * The `page` the handoff asks the API for: a fixed page or a content page (`page:<id>`), read through
 * the one parser the editor and the API share. Anything else opens the home page.
 */
export function launchTarget(raw: unknown): string {
    const target = parseDesignTarget(raw);
    return target === null ? "home" : formatDesignTarget(target);
}

/**
 * The status the launch tab answers when the API refused the handoff: 403 stays 403, a content page
 * that is gone (404) or in the trash (409) keeps its status, anything else is a bad gateway.
 */
export function upstreamRefusal(status: number | undefined): number {
    if (status === 403 || status === 404 || status === 409) return status;
    return 502;
}
