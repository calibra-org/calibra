/**
 * The bazaar template's message areas. Each area is one JSON file per locale under
 * `messages/bazaar/<locale>/<area>.json`, owned by one part of the template (shell, home, catalog…),
 * and loaded under `bazaar.<area>`. Adding an area: create both locale files and list it here.
 */
export const BAZAAR_MESSAGE_AREAS = [
    "common",
    "shell",
    "home",
    "catalog",
    "pdp",
    "cart",
    "checkout",
    "account",
    "auth",
    "pages",
    "blog",
] as const;

export type BazaarMessageArea = (typeof BAZAAR_MESSAGE_AREAS)[number];
