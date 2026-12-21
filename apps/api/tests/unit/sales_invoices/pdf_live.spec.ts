import { test } from "@japa/runner";
import { qrSvg } from "@raayti/invoicing/qr";
import { writeFile } from "node:fs/promises";
import sharp from "sharp";

import { GotenbergClient } from "#services/pdf/gotenberg_client";
import { renderSalesInvoiceHtml } from "#services/sales_invoices/document_html";
import type { SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";
import { documentAssets, documentLine, documentView, fontBytes } from "#tests/helpers/sales_invoice_document";

/**
 * A real render, run only against a Gotenberg you name: `GOTENBERG_LIVE_URL=http://127.0.0.1:3000`.
 * `GOTENBERG_LIVE_OUT=<dir>` keeps the files for a look.
 */
const url = process.env.GOTENBERG_LIVE_URL;
const out = process.env.GOTENBERG_LIVE_OUT;

/** Pages of a Chromium-made PDF, whose page objects are not compressed. */
function pageCount(pdf: Buffer): number {
    return pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
}

async function render(name: string, view: SalesInvoiceDocumentView, images = false): Promise<Buffer> {
    const art = (color: string) =>
        sharp({ create: { width: 300, height: 220, channels: 4, background: color } })
            .webp()
            .toBuffer();
    const index = renderSalesInvoiceHtml(
        view,
        documentAssets({
            qr: view.mark === "draft" ? null : "qr.svg",
            ...(images ? { logo: "logo.webp", stamp: "stamp.webp", signature: "signature.webp" } : {}),
        }),
    );
    const files = [
        { name: "vazirmatn-regular.ttf", content: fontBytes("Vazirmatn-Regular.ttf"), mime: "font/ttf" },
        { name: "vazirmatn-bold.ttf", content: fontBytes("Vazirmatn-Bold.ttf"), mime: "font/ttf" },
        { name: "qr.svg", content: qrSvg("https://volta.raayti.com/i/AbCdEfGhIjKlMnOpQrStUv"), mime: "image/svg+xml" },
    ];
    if (images) {
        files.push(
            { name: "logo.webp", content: await art("#7c3aed"), mime: "image/webp" },
            { name: "stamp.webp", content: await art("#1d4ed8aa"), mime: "image/webp" },
            { name: "signature.webp", content: await art("#0f172a66"), mime: "image/webp" },
        );
    }
    const pdf = await new GotenbergClient({ url }).render({ index, files }, { traceId: `live-${name}` });
    if (out) await writeFile(`${out}/${name}.pdf`, pdf);
    return pdf;
}

test.group("Gotenberg live render", (group) => {
    group.tap((spec) => spec.skip(!url, "set GOTENBERG_LIVE_URL to render against a real Gotenberg").timeout(60_000));

    test("one page for a short document, with its images", async ({ assert }) => {
        const pdf = await render("short", documentView(), true);
        assert.equal(pageCount(pdf), 1);
    });

    test("sixty rows run over pages; a very long name wraps", async ({ assert }) => {
        const view = documentView();
        const lines = Array.from({ length: 60 }, (_, position) =>
            documentLine({
                position,
                name: position === 3 ? "کابل‌شبکهٔ‌ضدآب".repeat(12) : `کابل شبکهٔ ${position + 1} متری`,
                sku: `CAT6-${position + 1}`,
                note: position === 5 ? "گارانتی ۱۲ ماهه\nتحویل حضوری" : null,
                variant_terms: position % 4 === 0 ? [{ attribute: "رنگ", term: "مشکی" }] : [],
            }),
        );
        const pdf = await render(
            "long",
            documentView({
                lines,
                shippingTitle: "پست پیشتاز",
                notesCustomer: "هزینهٔ نصب جداگانه محاسبه می‌شود.\nتحویل تا سه روز کاری.",
                seller: { ...view.seller, footer_note: "کالا تا هفت روز قابل بازگشت است." },
                totals: { ...view.totals, discount_total: 500_000, shipping_total: 450_000 },
            }),
        );
        assert.isAtLeast(pageCount(pdf), 3);
    });

    test("paid, cancelled and draft documents print", async ({ assert }) => {
        const paidAt = new Date("2026-12-15T08:00:00Z");
        for (const [name, view] of Object.entries({
            paid: documentView({ kind: "invoice", number: 1007, proformaNumber: 1024, mark: "paid", paidAt }),
            cancelled: documentView({ mark: "cancelled" }),
            draft: documentView({ mark: "draft", issuedAt: null }),
        })) {
            assert.equal(pageCount(await render(name, view)), 1, name);
        }
    });
});
