import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

import Customer from "#models/customer";
import CustomerNote from "#models/customer_note";
import { recordAudit } from "#services/admin_audit_log_service";
import { withDeletedActors } from "#services/deleted_admins";
import { adminCustomerNotesView } from "#table_views/admin/customer_notes";
import CustomerNoteTransformer from "#transformers/customer_note_transformer";
import { adminCustomerNoteCreateValidator, adminCustomerNoteUpdateValidator } from "#validators/admin/customer_validator";

const adminCustomerNotesListValidator = adminCustomerNotesView.compileStrict({ defaultLimit: 100 });

export default class AdminCustomerNotesController {
    /** GET /api/v1/admin/customers/:customer_id/notes — newest first. */
    async index(ctx: HttpContext) {
        await this.findCustomerOrFail(ctx.params.customer_id);
        const parsed = await adminCustomerNotesListValidator.validate(ctx.request.qs());
        const builder = CustomerNote.query().where("customer_id", Number(ctx.params.customer_id)).preload("author");
        const { data: rows, meta } = await adminCustomerNotesView.run<CustomerNote>(builder, parsed);
        await withDeletedActors(rows, "authorUserId", "author");
        return { data: rows.map((n) => new CustomerNoteTransformer(n).toObject()), meta };
    }

    async store(ctx: HttpContext) {
        const customer = await this.findCustomerOrFail(ctx.params.customer_id);
        const payload = await ctx.request.validateUsing(adminCustomerNoteCreateValidator);
        const auth = ctx.auth.getUserOrFail();
        const note = await CustomerNote.create({
            customerId: Number(customer.id),
            authorUserId: Number(auth.id),
            body: payload.body,
        });
        await recordAudit({
            ctx,
            action: "customer.note.create",
            entityKind: "customer",
            entityId: Number(customer.id),
            payload: { note_id: Number(note.id) },
        });
        await note.load("author");
        await withDeletedActors([note], "authorUserId", "author");
        ctx.response.status(201);
        return { data: new CustomerNoteTransformer(note).toObject() };
    }

    async update(ctx: HttpContext) {
        const note = await this.findNoteOrFail(ctx.params.customer_id, ctx.params.id);
        const payload = await ctx.request.validateUsing(adminCustomerNoteUpdateValidator);
        note.body = payload.body;
        await note.save();
        await recordAudit({
            ctx,
            action: "customer.note.update",
            entityKind: "customer",
            entityId: Number(note.customerId),
            payload: { note_id: Number(note.id) },
        });
        await note.load("author");
        await withDeletedActors([note], "authorUserId", "author");
        return { data: new CustomerNoteTransformer(note).toObject() };
    }

    async destroy(ctx: HttpContext) {
        const note = await this.findNoteOrFail(ctx.params.customer_id, ctx.params.id);
        await note.delete();
        await recordAudit({
            ctx,
            action: "customer.note.delete",
            entityKind: "customer",
            entityId: Number(note.customerId),
            payload: { note_id: Number(note.id) },
        });
        return ctx.response.noContent();
    }

    private async findCustomerOrFail(id: unknown) {
        const numeric = Number(id);
        if (!Number.isFinite(numeric)) throw new Exception("Customer not found", { status: 404, code: "E_NOT_FOUND" });
        const customer = await Customer.query()
            .where("id", numeric)
            .whereNull("deleted_at")
            .apply((scopes) => scopes.shoppers())
            .first();
        if (!customer) throw new Exception("Customer not found", { status: 404, code: "E_NOT_FOUND" });
        return customer;
    }

    private async findNoteOrFail(customerId: unknown, noteId: unknown) {
        const customerNumeric = Number(customerId);
        const noteNumeric = Number(noteId);
        if (!Number.isFinite(customerNumeric) || !Number.isFinite(noteNumeric)) {
            throw new Exception("Note not found", { status: 404, code: "E_NOT_FOUND" });
        }
        const note = await CustomerNote.query()
            .where("customer_id", customerNumeric)
            .where("id", noteNumeric)
            .preload("author")
            .first();
        if (!note) throw new Exception("Note not found", { status: 404, code: "E_NOT_FOUND" });
        return note;
    }
}
