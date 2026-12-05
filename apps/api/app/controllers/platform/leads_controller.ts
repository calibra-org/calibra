import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";

import { PlatformError } from "#exceptions/platform_error";
import PlatformLead, { LEAD_STATUSES, type LeadStatus } from "#models/platform_lead";
import { toLatinDigits } from "#services/messaging/phone";
import { LeadService } from "#services/platform/lead_service";
import { platformLeadsView } from "#table_views/platform/leads";
import { toPlatformLead } from "#transformers/platform/lead_transformer";
import { updateLeadValidator } from "#validators/platform/lead_validator";

const leadsListValidator = platformLeadsView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        status: vine.enum(LEAD_STATUSES).optional(),
    },
});

function admin() {
    return db.connection("postgres_admin");
}

type Scoped = {
    where: (column: any, op?: any, value?: any) => unknown;
};

/**
 * Phone digits (Persian digits folded, separators dropped) or shop-name text. A query that is all
 * digits after folding matches anywhere in the stored `09…` number, so «۹۱۲۳» and «0912 3» both work.
 */
function applySearch(builder: Scoped, q: string | undefined) {
    if (!q) return;
    const digits = toLatinDigits(q).replace(/[\s\-+().]/g, "");
    builder.where((b: any) => {
        b.whereILike("shop_name", `%${q}%`);
        if (/^\d+$/.test(digits)) b.orWhere("phone", "like", `%${digits.replace(/^98/, "")}%`);
    });
}

/**
 * Console → Leads: the list (TableView + `q` + `status`, with per-status counts and the last-24-hours
 * count the overview KPI reads) and the status / note edit. Thin: the write rules (same-value no-op,
 * audit `lead.update`) live in `LeadService`. Guarded by `platformAuth`.
 */
export default class PlatformLeadsController {
    async index(ctx: HttpContext) {
        const parsed = await leadsListValidator.validate(ctx.request.qs());
        const { q: rawQ, status } = parsed as { q?: string; status?: LeadStatus };
        const q = rawQ?.trim() || undefined;

        const builder = PlatformLead.query({ client: admin() });
        applySearch(builder as unknown as Scoped, q);
        if (status) builder.where("status", status);
        const { data, meta } = await platformLeadsView.run(builder, parsed);

        return {
            data: (data as PlatformLead[]).map(toPlatformLead),
            meta: { ...meta, ...(await this.counts(q)) },
        };
    }

    /** Per-status counts honouring the search, plus leads first seen in the last 24 hours (unfiltered). */
    private async counts(q: string | undefined) {
        const query = admin().from("platform_leads");
        applySearch(query as unknown as Scoped, q);
        const row = await query
            .select(
                admin().raw("COUNT(*)::int AS all"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'new')::int AS new"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'contacted')::int AS contacted"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'converted')::int AS converted"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'spam')::int AS spam"),
            )
            .first();
        const recent = await admin()
            .from("platform_leads")
            .where("created_at", ">=", admin().raw("now() - interval '24 hours'"))
            .whereNot("status", "spam")
            .count("* as n")
            .first();
        return {
            status_counts: {
                all: Number(row?.all ?? 0),
                new: Number(row?.new ?? 0),
                contacted: Number(row?.contacted ?? 0),
                converted: Number(row?.converted ?? 0),
                spam: Number(row?.spam ?? 0),
            },
            new_last_24h: Number(recent?.n ?? 0),
        };
    }

    /** Status select + note. A same-value PATCH answers 200 with the current row and writes nothing. */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateLeadValidator);
        const id = Number(ctx.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) throw new PlatformError(404, "E_LEAD_NOT_FOUND", "Lead not found");
        const { changed } = await LeadService.update(ctx, id, payload);
        const lead = await PlatformLead.query({ client: admin() }).where("id", id).firstOrFail();
        return { data: toPlatformLead(lead), changed };
    }
}
