/** The signed-in shopper as the shell needs it (no tokens: the session cookie stays httpOnly). */
export interface ShopSession {
    name: string | null;
    phone: string | null;
}

/** Build the client session from the server's `getMe()` result; `null` for a guest. Pure (server or client). */
export function toShopSession(
    me: {
        customer: { first_name?: string | null; last_name?: string | null; phone?: string | null } | null;
    } | null,
): ShopSession | null {
    if (!me) return null;
    const full = [me.customer?.first_name, me.customer?.last_name]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(" ");
    return { name: full || null, phone: me.customer?.phone ?? null };
}
