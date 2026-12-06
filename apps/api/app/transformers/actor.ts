import { isMemberRole } from "#authz/roles";
import type User from "#models/user";

/** Who did something on a record (`docs/detail-pages.md` §3.6 (5)): a team member, the customer, or the system. */
export interface ActorPayload {
    kind: "user" | "customer" | "system";
    id: number | null;
    name: string | null;
}

/**
 * The actor of a history row, note or refund from its user id and (when preloaded) the user. No user
 * means the system wrote it (a PSP callback, checkout, a scheduled job). A membership (owner, admin
 * or staff) reads as `user`; a shopper row is the customer acting from their own account. An id
 * whose row is gone and was not preloaded reads as `user` too (removed members).
 */
export function actorPayload(userId: bigint | number | null | undefined, user: User | null | undefined): ActorPayload {
    if (userId === null || userId === undefined) return { kind: "system", id: null, name: null };
    const member = user !== null && user !== undefined && isMemberRole(user.role);
    const name = user?.displayName?.trim() || null;
    return { kind: user !== null && user !== undefined && !member ? "customer" : "user", id: Number(userId), name };
}
