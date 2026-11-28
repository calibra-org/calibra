import { belongsTo, column } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { OrderExportSchema } from "#database/schema";
import User from "#models/user";
import type { StoredOrdersExportQuery } from "#services/order_export/orders_export_query";

export type OrderExportStatus = "queued" | "running" | "completed" | "failed";

/**
 * `OrderExport` — one queued orders CSV export, from kick-off to file ready. Only exports above
 * the synchronous ceiling create a row (see the create migration). The download bookkeeping
 * mirrors `ProductExport`: `download_token_hash` is the sha256 of the signed token, never the token.
 */
export default class OrderExport extends OrderExportSchema {
    static table = "order_exports";

    @column()
    declare status: OrderExportStatus;

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}), consume: parseQuery })
    declare query: StoredOrdersExportQuery;

    @belongsTo(() => User, { foreignKey: "userId" })
    declare user: BelongsTo<typeof User>;

    /** True while the signed download window is open and the file is on disk. */
    get isDownloadable(): boolean {
        if (this.status !== "completed" || this.filePath === null) return false;
        const expires = this.downloadExpiresAt;
        return expires !== null && expires !== undefined && Date.now() < expires.toMillis();
    }
}

function parseQuery(value: unknown): StoredOrdersExportQuery {
    if (typeof value === "string") {
        try {
            return JSON.parse(value) as StoredOrdersExportQuery;
        } catch {
            return { filter: {}, filterOr: {}, sort: [], q: null, trashed: false, country: [] };
        }
    }
    return value as StoredOrdersExportQuery;
}
