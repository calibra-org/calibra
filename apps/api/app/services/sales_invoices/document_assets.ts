import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import { imageFile, loadFonts, mediaUrl, photoFiles } from "#services/pdf/document_files";
import type { PdfFile } from "#services/pdf/gotenberg_client";
import type { SalesInvoiceDocumentAssets } from "#services/sales_invoices/document_html";
import type { SalesInvoiceSeller } from "#services/sales_invoices/invoice_settings";
import { safeColor } from "#services/sales_invoices/templates/parts";
import { loadTenantBranding } from "#services/storefront_branding_service";
import { currentTenantId } from "#services/tenant_context";

/** What every printed document of the shop wears: its fonts, look, marks and photos. */
export interface ShopDocumentAssets {
    /** The shop's name, printed when the invoice settings name no seller. */
    shopName: string;
    /** The upload beside the page. */
    files: PdfFile[];
    assets: SalesInvoiceDocumentAssets;
}

/**
 * Reads the seller's images, the brand and the row photos once for one document. `qr` draws the code
 * from the storefront's origin; `photoUrls` is one entry per row, or empty for a layout without photos.
 */
export async function shopDocumentAssets(input: {
    seller: Pick<SalesInvoiceSeller, "show_logo" | "stamp_media_id" | "signature_media_id">;
    photoUrls: readonly (string | null)[];
    qr?: (origin: string) => PdfFile | null;
}): Promise<ShopDocumentAssets> {
    const { seller } = input;
    const shop = await shopIdentity(currentTenantId());
    const branding = await loadTenantBranding(shop.name);
    const origin = await storefrontUrlFor(shop);
    const [stampUrl, signatureUrl] = [await mediaUrl(seller.stamp_media_id), await mediaUrl(seller.signature_media_id)];
    const [logo, stamp, signature, [regular, bold], photos] = await Promise.all([
        imageFile("logo", seller.show_logo ? branding.logoUrl : null),
        imageFile("stamp", stampUrl),
        imageFile("signature", signatureUrl),
        loadFonts(),
        photoFiles(input.photoUrls),
    ]);
    const qr = input.qr?.(origin) ?? null;
    return {
        shopName: branding.name,
        files: [
            regular!,
            bold!,
            ...[logo, stamp, signature, qr].filter((file): file is PdfFile => file !== null),
            ...photos.files,
        ],
        assets: {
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
    };
}

/** `https://volta.raayti.com` → `volta.raayti.com`; `null` for anything unparsable. */
function hostOf(origin: string): string | null {
    try {
        return new URL(origin).host;
    } catch {
        return null;
    }
}
