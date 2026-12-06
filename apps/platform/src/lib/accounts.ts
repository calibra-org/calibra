import type { PlatformAccount } from "#/lib/types";

/** The name an operator knows a staff account by: its display name, else its email or phone, else `#id`. */
export function accountLabel(account: Pick<PlatformAccount, "display_name" | "email" | "phone" | "id">): string {
    return account.display_name ?? account.email ?? account.phone ?? `#${account.id}`;
}
