import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { PlatformError } from "#exceptions/platform_error";
import type { LeadStatus } from "#models/platform_lead";
import { PlatformAudit } from "#services/platform/platform_audit";

function admin() {
    return db.connection("postgres_admin");
}

export interface LeadUpdateInput {
    status?: LeadStatus;
    note?: string | null;
}

interface LeadRow {
    id: number | string;
    phone: string;
    status: LeadStatus;
    note: string | null;
    contacted_at: Date | null;
}

/** Postgres unique-violation SQLSTATE. */
const UNIQUE_VIOLATION = "23505";

/**
 * The numbers people left on raayti.com before it had signup. Nothing writes new ones; the console still
 * reads them and settles their status and note. Runs on `postgres_admin`: leads are global rows, no RLS.
 */
export const LeadService = {
    /**
     * Applies a console edit. Values equal to what the row holds are ignored; when nothing is left
     * the call is a no-op (no write, no audit row) and returns `changed: false`. The first move to
     * `contacted` stamps `contacted_at` / `contacted_by` with the operator.
     */
    async update(ctx: HttpContext, id: number, input: LeadUpdateInput): Promise<{ changed: boolean }> {
        return admin().transaction(async (trx) => {
            const current = (await trx.from("platform_leads").where("id", id).forUpdate().first()) as LeadRow | null;
            if (!current) throw new PlatformError(404, "E_LEAD_NOT_FOUND", "Lead not found");

            const patch: Record<string, unknown> = {};
            const from: Record<string, unknown> = {};
            const to: Record<string, unknown> = {};
            if (input.status !== undefined && input.status !== current.status) {
                patch.status = input.status;
                from.status = current.status;
                to.status = input.status;
                if (input.status === "contacted" && current.contacted_at === null) {
                    patch.contacted_at = new Date();
                    patch.contacted_by = ctx.platformUser ? Number(ctx.platformUser.id) : null;
                }
            }
            if (input.note !== undefined) {
                const note = input.note?.trim() || null;
                if (note !== (current.note ?? null)) {
                    patch.note = note;
                    from.note = current.note ?? null;
                    to.note = note;
                }
            }
            if (Object.keys(to).length === 0) return { changed: false };

            try {
                await trx
                    .from("platform_leads")
                    .where("id", id)
                    .update({ ...patch, updated_at: new Date() });
            } catch (error) {
                if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
                    /** The transaction is aborted after the violation, so the open lead is read on its own connection. */
                    const open = (await admin()
                        .from("platform_leads")
                        .where("phone", current.phone)
                        .whereNot("status", "spam")
                        .whereNot("id", id)
                        .select("id")
                        .first()) as { id: number | string } | null;
                    throw new PlatformError(409, "E_LEAD_DUPLICATE", "This number already has an open lead", {
                        field: "status",
                        duplicate_id: open ? Number(open.id) : null,
                    });
                }
                throw error;
            }
            await PlatformAudit.record(
                ctx,
                { action: "lead.update", entityKind: "lead", entityId: id, payload: { from, to } },
                trx,
            );
            return { changed: true };
        });
    },
};
