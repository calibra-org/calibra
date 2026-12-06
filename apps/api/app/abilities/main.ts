import { Bouncer } from "@adonisjs/bouncer";

import { atLeast, isMemberRole } from "#authz/roles";
import type Order from "#models/order";
import type OrderExport from "#models/order_export";
import type Product from "#models/product";
import type ProductExport from "#models/product_export";
import type ProductImport from "#models/product_import";
import type User from "#models/user";

/**
 * Resolve the {@link User#customer} relation on demand. The account-side routes accept
 * regular customers whose ownership is keyed off `customer_id` (one User has at most one
 * Customer profile), so most abilities need it but admins do not. Returns `null` when the
 * relation has nothing to load (e.g. the actor is an admin who never had a Customer row).
 */
async function customerOf(user: User) {
    if (!user.customer) await user.load("customer");
    return user.customer ?? null;
}

/**
 * Admin-side abilities: a membership at `admin` or above (`docs/multi-workspace.md` §4.1). Role
 * gating of whole routes lives in the route middleware; these abilities stay for row ownership.
 */
const isAdmin = (user: User) => atLeast(user.role, "admin") && !user.deletedAt;

/**
 * Read an order. Admins see every order; a customer only sees the rows whose `customer_id`
 * matches their own profile. Cross-tenant access produces 403 — not the legacy 404. The
 * trade-off (enumeration via status code) is intentional, see `apps/api/AGENTS.md`.
 */
export const viewOrder = Bouncer.ability(async (user: User, order: Order) => {
    if (isAdmin(user)) return true;
    const customer = await customerOf(user);
    return customer ? Number(order.customerId) === Number(customer.id) : false;
});

/**
 * Cancel an order. Same allow-list as {@link viewOrder}; downstream state-machine guards
 * still reject cancellations that violate the lifecycle (e.g. already shipped).
 */
export const cancelOrder = Bouncer.ability(async (user: User, order: Order) => {
    if (isAdmin(user)) return true;
    const customer = await customerOf(user);
    return customer ? Number(order.customerId) === Number(customer.id) : false;
});

/**
 * Read a product. Guests + customers see published, non-trashed rows; admins see everything
 * including drafts and trashed rows (any member role). The storefront query is normally filtered at the SQL
 * layer (see `Product.published`), so this ability is mostly for admin-side detail views.
 */
export const viewProduct = Bouncer.ability({ allowGuest: true }, (user: User | null, product: Product) => {
    if (product.deletedAt) return isMemberRole(user?.role);
    if (product.status === "publish") return true;
    return isMemberRole(user?.role);
});

/**
 * Product imports/exports are owned by the admin who started them. Another admin (even with
 * the same role) should not see, cancel, or download a colleague's job — the rows hold a
 * preview/audit of someone else's catalog work.
 */
export const viewImport = Bouncer.ability((user: User, row: ProductImport) => Number(row.userId) === Number(user.id));

/** Abort an in-flight import. Owner only. */
export const cancelImport = Bouncer.ability((user: User, row: ProductImport) => Number(row.userId) === Number(user.id));

/** Roll an import back via its change-set ledger. Owner only. */
export const rollbackImport = Bouncer.ability((user: User, row: ProductImport) => Number(row.userId) === Number(user.id));

/** Read an export row (status, manifest, signed link). Owner only. */
export const viewExport = Bouncer.ability((user: User, row: ProductExport) => Number(row.userId) === Number(user.id));

/** Abort an in-flight export. Owner only. */
export const cancelExport = Bouncer.ability((user: User, row: ProductExport) => Number(row.userId) === Number(user.id));

/** Generate a signed-URL download for a completed export. Owner only. */
export const downloadExport = Bouncer.ability((user: User, row: ProductExport) => Number(row.userId) === Number(user.id));

/**
 * View / download a queued orders export. Owner only, and within the owner's shop — the tenant
 * check is defense in depth on top of RLS (user ids are global across tenants).
 */
export const ownOrderExport = Bouncer.ability(
    (user: User, row: OrderExport) => Number(row.userId) === Number(user.id) && String(row.tenantId) === String(user.tenantId),
);
