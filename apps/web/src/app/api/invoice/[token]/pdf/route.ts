import type { NextRequest } from "next/server";

import { clientHeaders } from "#/composer/runtime/bff";
import { apiOrigin, hostTenantRef } from "#/lib/api";
import { requestLocale } from "#/lib/bff-route";
import { getPathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { SALES_INVOICE_HEADERS } from "#/lib/sales-invoice/request";
import { TENANT_HEADER } from "#/lib/tenant/constants";

/** A cold render (fonts, images, a busy PDF service) takes far longer than any other read. */
const PDF_TIMEOUT_MS = 45_000;

/**
 * `GET /api/invoice/{token}/pdf`: a sales invoice as a file, streamed from the API on the shop's own
 * origin (the public API host never answers this path). A plain link opens it, in-app browsers included,
 * so a failure goes back to the page with a notice instead of leaving the customer on a JSON error.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const tenant = await hostTenantRef();
    const upstream = await fetch(`${apiOrigin()}/api/v1/storefront/sales-invoices/${encodeURIComponent(token)}/pdf`, {
        headers: { ...clientHeaders(request.headers), ...(tenant ? { [TENANT_HEADER]: tenant } : {}), accept: "application/pdf" },
        cache: "no-store",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(PDF_TIMEOUT_MS)]),
    }).catch(() => null);

    if (!upstream?.ok || !upstream.body || !upstream.headers.get("content-type")?.startsWith("application/pdf")) {
        await upstream?.body?.cancel().catch(() => undefined);
        const back = getPathname({ href: routes.invoice.generate({ token }, { pdf: "failed" }), locale: requestLocale(request) });
        return new Response(null, { status: 303, headers: { ...SALES_INVOICE_HEADERS, Location: back } });
    }
    const headers = new Headers({ ...SALES_INVOICE_HEADERS, "Content-Type": "application/pdf" });
    for (const name of ["content-disposition", "content-length"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { headers });
}
