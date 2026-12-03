import type User from "#models/user";

/** Who did something on a record (`docs/detail-pages.md` §3.6 (5)): a shop owner, the customer, or the system. */
export interface ActorPayload {
    kind: "user" | "customer" | "system";
    id: number | null;
    name: string | null;
}

/**
 * The actor of a history row, note or refund from its user id and (when preloaded) the user. No user
 * means the system wrote it (a PSP callback, checkout, a scheduled job). A shop owner reads as
 * `user`; any other account is the shopper acting from their own account.
 */
export function actorPayload(userId: bigint | number | null | undefined, user: User | null | undefined): ActorPayload {
    if (userId === null || userId === undefined) return { kind: "system", id: null, name: null };
    const owner = user !== null && user !== undefined && (user.isShopOwner || user.role === "admin");
    const name = user?.displayName?.trim() || null;
    return { kind: user !== null && user !== undefined && !owner ? "customer" : "user", id: Number(userId), name };
}
