import type StorefrontDesignVersion from "#models/storefront_design_version";
import type User from "#models/user";
import { personName } from "#services/composer/lock_service";

/**
 * Response shapes of the Composer surface (`/api/v1/composer/*`, `/api/v1/storefront/design`,
 * `/api/v1/admin/composer/*`, `/api/v1/admin/staff`). Documents travel as-is (they are already the
 * package's canonical shape); everything else is picked field by field.
 */

/** The user fields a name is derived from. */
type Person = Pick<User, "id" | "displayName" | "email">;

/** `DesignVersion` (list row): who published what, when. */
export function toDesignVersion(version: StorefrontDesignVersion, publishers: Map<number, Person>, currentId: number | null) {
    const publisher = version.publishedBy === null ? undefined : publishers.get(Number(version.publishedBy));
    return {
        id: Number(version.id),
        number: version.number,
        source: version.source as "publish" | "restore",
        restored_from_id: version.restoredFromId === null ? null : Number(version.restoredFromId),
        note: version.note,
        published_by: publisher ? { id: Number(publisher.id), name: personName(publisher) } : null,
        published_at: version.createdAt.toISO()!,
        is_current: currentId !== null && Number(version.id) === currentId,
    };
}

/** `PublishedVersionSummary`: the short form the draft and status endpoints carry. */
export function toVersionSummary(version: StorefrontDesignVersion | null) {
    if (!version) return null;
    return { id: Number(version.id), number: version.number, published_at: version.createdAt.toISO()! };
}

/** `ComposerUser`: the editor's identity (the name other editors see on the lock). */
export function toComposerUser(user: Person & Pick<User, "isShopOwner">, permissions: string[]) {
    return { id: Number(user.id), name: personName(user), is_shop_owner: user.isShopOwner === true, permissions };
}

/** `StaffMember`: one shop admin with the owner flag and granted permissions. */
export function toStaffMember(user: Person & Pick<User, "isShopOwner">, permissions: string[]) {
    return {
        id: Number(user.id),
        name: personName(user),
        email: typeof user.email === "string" ? user.email : null,
        is_shop_owner: user.isShopOwner === true,
        permissions,
    };
}
