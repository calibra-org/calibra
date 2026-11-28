import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";

import Payment from "#models/payment";
import { InvoicePresenter, paymentsQuery, toPayment } from "#services/platform/invoice_presenter";
import { PaymentService } from "#services/platform/payment_service";
import { platformPaymentsView } from "#table_views/platform/payments";
import { reasonValidator, recordPaymentValidator } from "#validators/platform/invoice_validator";

const paymentsListValidator = platformPaymentsView.compileStrict({
    extras: { q: vine.string().trim().maxLength(120).optional() },
});

function admin() {
    return db.connection("postgres_admin");
}

async function presentPayment(id: number) {
    const row = await paymentsQuery().where("p.id", id).first();
    return toPayment(row);
}

/** Manual payments: record against an invoice, reverse, and the fleet-wide ledger. */
export default class PlatformPaymentsController {
    async index(ctx: HttpContext) {
        const parsed = await paymentsListValidator.validate(ctx.request.qs());
        const q = (parsed as { q?: string }).q?.trim();
        const builder = Payment.query({ client: admin() });
        if (q) {
            builder.where((b) =>
                b
                    .whereILike("reference", `%${q}%`)
                    .orWhereIn("invoice_id", (sub) => sub.from("invoices").select("id").whereILike("number", `%${q}%`))
                    .orWhereIn("tenant_id", (sub) =>
                        sub
                            .from("tenants")
                            .select("id")
                            .where((t) => t.whereILike("slug", `%${q}%`).orWhereILike("name", `%${q}%`)),
                    ),
            );
        }
        const { data, meta } = await platformPaymentsView.run(builder, parsed);
        const ids = (data as Payment[]).map((p) => Number(p.id));
        const rows = ids.length ? await paymentsQuery().whereIn("p.id", ids) : [];
        const byId = new Map(rows.map((r: Record<string, any>) => [Number(r.id), r]));
        return { data: ids.filter((id) => byId.has(id)).map((id) => toPayment(byId.get(id)!)), meta };
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(recordPaymentValidator);
        const result = await new PaymentService().record(ctx, Number(ctx.params.id), payload);
        ctx.response.status(201);
        return {
            data: {
                payment: await presentPayment(result.paymentId),
                invoice: await InvoicePresenter.detail(result.invoiceId),
                suggest_restore: result.suggestRestore,
            },
        };
    }

    async reverse(ctx: HttpContext) {
        const { reason } = await ctx.request.validateUsing(reasonValidator);
        const id = Number(ctx.params.id);
        await new PaymentService().reverse(ctx, id, reason);
        return { data: await presentPayment(id) };
    }
}
