import { getActiveShop } from "#/lib/queries/api-client";

/**
 * A browser-storage key for data that names one shop's records (recently picked products and link
 * targets, the media picker's last folder, a tracked export): `<base>:<shop>` inside a shop, the bare
 * base outside one. Every shop now shares one origin (`docs/multi-workspace.md` §2.1), so an
 * unscoped key would carry shop A's ids into shop B. View preferences (column layout, density, the
 * sidebar's open groups) stay global on purpose.
 */
export function shopStorageKey(base: string, shop: string | null = getActiveShop()): string {
    return shop === null ? base : `${base}:${shop}`;
}
