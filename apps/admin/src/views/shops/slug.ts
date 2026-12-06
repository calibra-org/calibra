/**
 * A shop address suggested from its name while the owner has not typed one: Latin letters and
 * digits kept, everything else a single dash, at most 40 characters. A Persian name suggests
 * nothing (the address is Latin), so the owner types it. An all-digit result suggests nothing
 * either: an all-digit segment is never a shop.
 */
export function suggestShopSlug(name: string): string {
    const slug = name
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
        .replace(/-+$/g, "");
    return /^\d*$/.test(slug) ? "" : slug;
}
