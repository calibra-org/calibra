import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import { RETURN_STATUS_VALUES, type ReturnStatus } from "#enums/return_status";
import { AccountRuleException } from "#exceptions/domain_exceptions";
import ReturnRequest from "#models/return_request";
import { numericParam } from "#services/account/shopper";
import { recordAudit } from "#services/admin_audit_log_service";
import { withDeletedActors } from "#services/deleted_admins";
import { returnService } from "#services/return_service";
import { adminReturnsView, type AdminReturnsViewQuery } from "#table_views/admin/returns";
import ReturnRequestTransformer from "#transformers/return_request_transformer";
import {
    adminReturnListValidator,
    approveReturnValidator,
    receiveReturnValidator,
    refundReturnValidator,
    rejectReturnValidator,
} from "#validators/account/return_validator";

function withAdminRelations(query: ModelQueryBuilderContract<typeof ReturnRequest, ReturnRequest>) {
    return query
        .preload("order")
        .preload("customer")
        .preload("decidedBy")
        .preload("items", (items) =>
            items
                .orderBy("id", "asc")
                .preload("lineItem", (line) =>
                    line
                        .preload("product", (product) => product.preload("images", (images) => images.preload("media")))
                        .preload("variation", (variation) => variation.preload("image")),
                ),
        );
}

/**
 * `/api/v1/admin/returns` — the operator's return queue. Approve / reject / mark received /
 * refund are discrete actions (each writes immediately, each is audited); refunds go through the
 * regular refund service so the PSP hook, restock and shopper notification all apply.
 */
export default class AdminReturnsController {
    async index(ctx: HttpContext) {
        const parsed = (await adminReturnListValidator.validate(ctx.request.qs())) as AdminReturnsViewQuery & {
            tab?: "all" | ReturnStatus;
            q?: string;
        };
        const builder = withAdminRelations(ReturnRequest.query());
        if (parsed.tab && parsed.tab !== "all") builder.where("status", parsed.tab);
        if (parsed.q) {
            const digits = parsed.q.replace(/\D/g, "");
            builder.where((sub) => {
                if (digits.length > 0) {
                    sub.where("return_number", Number(digits)).orWhereHas("order", (order) =>
                        order.where("order_number", Number(digits)),
                    );
                } else {
                    sub.whereRaw("1 = 0");
                }
            });
        }
        const { data, meta } = await adminReturnsView.run<ReturnRequest>(builder, parsed);
        await withDeletedActors(data, "decidedByUserId", "decidedBy");
        return { data: data.map((row) => new ReturnRequestTransformer(row).forAdmin()), meta };
    }

    /** `GET /api/v1/admin/returns/counts` — one count per status tab plus `all`. */
    async counts() {
        const rows = (await ReturnRequest.query().select("status").count("* as total").groupBy("status").pojo()) as Array<{
            status: string;
            total: string | number;
        }>;
        const counts: Record<string, number> = { all: 0 };
        for (const status of RETURN_STATUS_VALUES) counts[status] = 0;
        for (const row of rows) {
            counts[row.status] = Number(row.total);
            counts.all += Number(row.total);
        }
        return { data: counts };
    }

    async show(ctx: HttpContext) {
        const [row] = await withDeletedActors([await this.load(ctx)], "decidedByUserId", "decidedBy");
        return { data: new ReturnRequestTransformer(row).forAdmin() };
    }

    async approve(ctx: HttpContext) {
        const row = await this.load(ctx);
        const payload = await ctx.request.validateUsing(approveReturnValidator);
        await returnService.approve(row, ctx.auth.getUserOrFail(), payload.note ?? null);
        return this.respondAfter(ctx, row, "return.approve", { note: payload.note ?? null });
    }

    async reject(ctx: HttpContext) {
        const row = await this.load(ctx);
        const payload = await ctx.request.validateUsing(rejectReturnValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider("messages.account_validator"),
        });
        await returnService.reject(row, ctx.auth.getUserOrFail(), payload.note);
        return this.respondAfter(ctx, row, "return.reject", { note: payload.note });
    }

    async receive(ctx: HttpContext) {
        const row = await this.load(ctx);
        const payload = await ctx.request.validateUsing(receiveReturnValidator);
        await returnService.markReceived(row, payload.note ?? null);
        return this.respondAfter(ctx, row, "return.receive", { note: payload.note ?? null });
    }

    async refund(ctx: HttpContext) {
        const row = await this.load(ctx);
        const payload = await ctx.request.validateUsing(refundReturnValidator);
        await returnService.refund(row, ctx.auth.getUserOrFail(), { restock: payload.restock ?? true });
        return this.respondAfter(ctx, row, "return.refund", { restock: payload.restock ?? true });
    }

    private async respondAfter(ctx: HttpContext, row: ReturnRequest, action: string, payload: Record<string, unknown>) {
        await recordAudit({ ctx, action, entityKind: "return_request", entityId: Number(row.id), payload });
        const fresh = await withAdminRelations(ReturnRequest.query().where("id", Number(row.id))).firstOrFail();
        return { data: new ReturnRequestTransformer(fresh).forAdmin() };
    }

    private async load(ctx: HttpContext): Promise<ReturnRequest> {
        const id = numericParam(ctx.params.id, "Return not found");
        const row = await withAdminRelations(ReturnRequest.query().where("id", id)).first();
        if (!row) throw new AccountRuleException("E_NOT_FOUND", "Return not found", 404);
        return row;
    }
}
