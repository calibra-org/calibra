import db from "@adonisjs/lucid/services/db";

import { RESERVED_SLUGS } from "#services/platform/reserved_slugs";

export interface ReservedSlugTenant {
    id: number;
    slug: string;
    status: string;
}

/**
 * Shops (not deleted) whose slug is a reserved platform label — created before the label was
 * reserved. Migration-free: the boot check (`start/reserved_slug_check.ts`) logs them so the operator
 * can rename them. Control-plane read on the admin connection.
 */
export async function findReservedSlugTenants(): Promise<ReservedSlugTenant[]> {
    const rows = await db
        .connection("postgres_admin")
        .from("tenants")
        .whereNull("deleted_at")
        .whereIn("slug", [...RESERVED_SLUGS])
        .orderBy("id", "asc")
        .select("id", "slug", "status");
    return rows.map((row) => ({ id: Number(row.id), slug: String(row.slug), status: String(row.status) }));
}
