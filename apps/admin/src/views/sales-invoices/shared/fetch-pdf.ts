import { type SalesInvoicePdfTemplate, salesInvoicePdfUrl } from "#/lib/queries/sales-invoices";

/** The API's own sentence for a failed PDF («سازندهٔ PDF در دسترس نیست»), when it sent one. */
async function refusalOf(response: Response): Promise<string | null> {
    const body = (await response.json().catch(() => null)) as { errors?: { message?: unknown }[] } | null;
    const message = body?.errors?.[0]?.message;
    return typeof message === "string" ? message : null;
}

/** Thrown with the API's reason when the document cannot be printed. */
export class InvoicePdfError extends Error {}

/** The document as an object URL. The caller navigates to it, so a refusal is a message and never a page of JSON. */
export async function fetchInvoicePdf(id: number, shop: string, template?: SalesInvoicePdfTemplate): Promise<string> {
    const response = await fetch(salesInvoicePdfUrl(id, shop, template), { credentials: "same-origin" });
    if (!response.ok) throw new InvoicePdfError((await refusalOf(response)) ?? "");
    return URL.createObjectURL(await response.blob());
}
