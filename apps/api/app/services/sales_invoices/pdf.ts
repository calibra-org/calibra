import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import drive from "@adonisjs/drive/services/main";
import { qrSvg } from "@raayti/invoicing/qr";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import Media from "#models/media";
import type SalesInvoice from "#models/sales_invoice";
import { keyFromPublicUrl, MEDIA_DISK } from "#services/media_storage";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import { type PdfFile, PdfRenderError } from "#services/pdf/gotenberg_client";
import { pdfRenderer } from "#services/pdf/renderer";
import { addressRegionName } from "#services/sales_invoices/address_region";
import { renderSalesInvoiceHtml, type SalesInvoicePdfTemplate } from "#services/sales_invoices/document_html";
import {
    type ContentSnapshot,
    contentSnapshot,
    salesInvoiceDocumentView,
    storedComputation,
    storedContent,
} from "#services/sales_invoices/document_view";
import { displayState } from "#services/sales_invoices/invoice_rules";
import { salesInvoiceLines } from "#services/sales_invoices/invoice_service";
import { readSalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import { lineImageUrls } from "#services/sales_invoices/line_images";
import { revealLinkToken, salesInvoiceLinkUrl } from "#services/sales_invoices/links";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { consumePdfBudget, type PdfAudience } from "#services/sales_invoices/pdf_limits";
import { safeColor } from "#services/sales_invoices/templates/parts";
import { versionEvent } from "#services/sales_invoices/versions";
import { loadTenantBranding } from "#services/storefront_branding_service";
import { currentTenantId } from "#services/tenant_context";

/**
 * A sales invoice as a PDF (`docs/invoices.md` §8): the stored document, its images from the shop's
 * media and the QR code of its link, printed by the PDF service. Made per request and never stored.
 */

/** The bundled fonts, resolved from this module (the same layout in source and build). */
async function font(file: string): Promise<PdfFile> {
    const path = fileURLToPath(new URL(`../../../resources/fonts/vazirmatn/${file}`, import.meta.url));
    return { name: file, content: await readFile(path), mime: "font/ttf" };
}

let fonts: Promise<PdfFile[]> | null = null;

/** Regular and Bold, read once per process. A failed read is tried again next time. */
function loadFonts(): Promise<PdfFile[]> {
    fonts ??= Promise.all([font("Vazirmatn-Regular.ttf"), font("Vazirmatn-Bold.ttf")]).catch((error: unknown) => {
        fonts = null;
        throw error;
    });
    return fonts;
}

/** Image types Chromium draws, by the stored object's extension. */
const IMAGE_MIME: Record<string, string> = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
};

/** An image that takes longer than this is left out rather than holding the render up. */
const IMAGE_TIMEOUT_MS = 5_000;

/**
 * An image of the shop's media library as a file of the document. `null` when it is unset, deleted or
 * unreadable: a missing stamp must not cost the customer the document.
 */
async function imageFile(name: string, url: string | null): Promise<PdfFile | null> {
    const key = url === null ? null : keyFromPublicUrl(url);
    if (key === null) return null;
    const extension = extname(key).toLowerCase();
    const mime = IMAGE_MIME[extension];
    if (mime === undefined) return null;
    let timer: NodeJS.Timeout | undefined;
    try {
        const late = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`no answer in ${IMAGE_TIMEOUT_MS} ms`)), IMAGE_TIMEOUT_MS);
        });
        const content = await Promise.race([drive.use(MEDIA_DISK).getBytes(key), late]);
        return { name: `${name}${extension}`, content, mime };
    } catch (error) {
        logger.warn({ err: error, image: name }, "sales invoice PDF: image left out");
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function mediaUrl(id: number | null): Promise<string | null> {
    return id === null ? null : ((await Media.find(id))?.url ?? null);
}

/**
 * The rows' photos as files, one per distinct photo, and the file each row shows. A photo that is gone
 * or slow is left out like any other image.
 */
async function lineImageFiles(lines: ContentSnapshot["lines"]): Promise<{ files: PdfFile[]; names: (string | null)[] }> {
    const urls = await lineImageUrls(lines);
    const distinct = [...new Set(urls.filter((url): url is string => url !== null))];
    const files = await Promise.all(distinct.map((url, index) => imageFile(`line-${index + 1}`, url)));
    const nameOf = new Map(distinct.map((url, index) => [url, files[index]?.name ?? null]));
    return {
        files: files.filter((file): file is PdfFile => file !== null),
        names: urls.map((url) => (url === null ? null : (nameOf.get(url) ?? null))),
    };
}

/** The content to print: the stored document, or the snapshot of an earlier version. */
async function printedContent(invoice: SalesInvoice, version: number | undefined) {
    const id = Number(invoice.id);
    if (version === undefined || (version === invoice.version && invoice.status !== "draft")) {
        const lines = await salesInvoiceLines(id);
        return { snapshot: contentSnapshot(storedContent(invoice, lines), storedComputation(invoice, lines)) };
    }
    const event = await versionEvent(id, version);
    const snapshot = (event?.payload as { snapshot?: ContentSnapshot } | undefined)?.snapshot;
    if (!event || !snapshot) throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND", { version });
    return { snapshot, superseded: { version, recordedAt: event.occurredAt.toJSDate() } };
}

export interface SalesInvoicePdf {
    /** `proforma-1024.pdf`, `invoice-1007.pdf`; a draft invoice has no number yet. */
    filename: string;
    body: Buffer;
}

/**
 * Prints a document in `template` (else the shop's default). `version` prints what the customer saw at
 * an earlier version. Throws 503
 * `E_PDF_UNAVAILABLE` when the PDF service is off, busy or down, and 429 when the shop has used up the
 * hourly budget of this `audience`.
 */
export async function salesInvoicePdf(
    invoice: SalesInvoice,
    options: { audience: PdfAudience; requestId: string; version?: number; template?: SalesInvoicePdfTemplate },
): Promise<SalesInvoicePdf> {
    const { snapshot, superseded } = await printedContent(invoice, options.version);
    /** Before the images are read, so an outage answers at once. */
    if (!pdfRenderer().available()) throw salesInvoiceError("E_PDF_UNAVAILABLE");
    await consumePdfBudget(options.audience);

    const id = Number(invoice.id);
    const payment = (await paymentStates([invoice])).get(id)!;
    const state = displayState(
        { status: invoice.status, expiresAt: invoice.expiresAt?.toJSDate() ?? null },
        new Date(),
        payment.paying,
        payment.settled,
    );
    const settings = await readSalesInvoiceSettings();
    const seller = invoice.seller ?? settings.seller;
    const template = options.template ?? settings.pdfTemplate;
    const shop = await shopIdentity(currentTenantId());
    const branding = await loadTenantBranding(shop.name);
    const token = invoice.status === "draft" || superseded ? null : revealLinkToken(invoice.tokenCiphertext);
    const [stampUrl, signatureUrl] = [await mediaUrl(seller.stamp_media_id), await mediaUrl(seller.signature_media_id)];
    const [logo, stamp, signature, [regular, bold], photos] = await Promise.all([
        imageFile("logo", seller.show_logo ? branding.logoUrl : null),
        imageFile("stamp", stampUrl),
        imageFile("signature", signatureUrl),
        loadFonts(),
        template === "modern" ? lineImageFiles(snapshot.lines) : { files: [], names: [] },
    ]);
    const origin = await storefrontUrlFor(shop);
    const qr: PdfFile | null =
        token === null ? null : { name: "qr.svg", content: qrSvg(salesInvoiceLinkUrl(origin, token)), mime: "image/svg+xml" };
    const files: PdfFile[] = [
        regular!,
        bold!,
        ...[logo, stamp, signature, qr].filter((file): file is PdfFile => file !== null),
        ...photos.files,
    ];

    const view = salesInvoiceDocumentView({
        invoice,
        snapshot,
        state,
        seller,
        shopName: branding.name,
        region: await addressRegionName(snapshot.address, "fa"),
        superseded,
    });
    const index = renderSalesInvoiceHtml(
        view,
        {
            logo: logo?.name ?? null,
            stamp: stamp?.name ?? null,
            signature: signature?.name ?? null,
            qr: qr?.name ?? null,
            lineImages: photos.names,
            fontRegular: regular!.name,
            fontBold: bold!.name,
            brand: {
                accent: safeColor(branding.palette.accent, "oklch(55% 0.17 265)"),
                accentInk: safeColor(branding.palette.accentForeground, "#ffffff"),
                tagline: branding.tagline.trim() || null,
                website: hostOf(origin),
            },
        },
        template,
    );
    try {
        const body = await pdfRenderer().render({ index, files }, { traceId: options.requestId });
        return { filename: `${view.kind}-${view.number ?? "draft"}.pdf`, body };
    } catch (error) {
        if (!(error instanceof PdfRenderError)) throw error;
        logger.error({ err: error, result: error.result, invoice_id: id }, "sales invoice PDF failed");
        throw salesInvoiceError("E_PDF_UNAVAILABLE");
    }
}

/** `https://volta.raayti.com` → `volta.raayti.com`; `null` for anything unparsable. */
function hostOf(origin: string): string | null {
    try {
        return new URL(origin).host;
    } catch {
        return null;
    }
}

/** Answers with the file: financial and personal, so never stored, and never read as anything but a PDF. */
export function sendPdf(ctx: HttpContext, body: Buffer): void {
    ctx.response.header("Content-Type", "application/pdf");
    ctx.response.header("X-Content-Type-Options", "nosniff");
    ctx.response.header("Cache-Control", "private, no-store");
    ctx.response.send(body);
}
