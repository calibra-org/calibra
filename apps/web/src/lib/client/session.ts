/** The signed-in shopper as the shell needs it (no tokens: the session cookie stays httpOnly). */
export interface ShopSession {
    name: string | null;
    /** The profile's two name parts (trimmed, `""` when unset), for forms that edit them. */
    firstName: string;
    lastName: string;
    phone: string | null;
}

/** Build the client session from the server's `getMe()` result; `null` for a guest. Pure (server or client). */
export function toShopSession(
    me: {
        customer: { first_name?: string | null; last_name?: string | null; phone?: string | null } | null;
    } | null,
): ShopSession | null {
    if (!me) return null;
    const firstName = me.customer?.first_name?.trim() ?? "";
    const lastName = me.customer?.last_name?.trim() ?? "";
    const full = [firstName, lastName].filter(Boolean).join(" ");
    return { name: full || null, firstName, lastName, phone: me.customer?.phone ?? null };
}
