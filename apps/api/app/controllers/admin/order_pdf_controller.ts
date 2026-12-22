import type { HttpContext } from "@adonisjs/core/http";

import { orderPdf } from "#services/orders/documents/order_pdf";
import { sendPdf } from "#services/pdf/document_files";
import { orderPdfValidator } from "#validators/admin/order_pdf_validator";

export default class OrderPdfController {
    /** `GET /api/v1/admin/orders/pdf?ids=1,2&document=invoice` — one file with the document of every order. Dashboard only. */
    async show(ctx: HttpContext) {
        const { ids, document, template } = await orderPdfValidator.validate(ctx.request.qs());
        const pdf = await orderPdf([...new Set(ids)], { document, template, requestId: ctx.request.id() ?? "" });
        ctx.response.header("Content-Disposition", `inline; filename="${pdf.filename}"`);
        return sendPdf(ctx, pdf.body);
    }
}
