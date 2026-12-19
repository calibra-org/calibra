/** The networks a post can be shared to, in the order they show; X only outside Persian, where it is little used. */
export type ShareNetwork = "telegram" | "whatsapp" | "x";

/** The share networks for a locale. */
export function shareNetworks(locale: string): ShareNetwork[] {
    return locale === "fa" ? ["telegram", "whatsapp"] : ["telegram", "whatsapp", "x"];
}

/** The network's share address for a page (`url` absolute) and its title. */
export function shareHref(network: ShareNetwork, url: string, title: string): string {
    const u = encodeURIComponent(url);
    const text = encodeURIComponent(title);
    if (network === "telegram") return `https://t.me/share/url?url=${u}&text=${text}`;
    if (network === "whatsapp") return `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`;
    return `https://x.com/intent/post?url=${u}&text=${text}`;
}
