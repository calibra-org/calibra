import drive from "@adonisjs/drive/services/main";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiResponse } from "@japa/api-client";
import { test } from "@japa/runner";

import Media from "#models/media";
import ProductImage from "#models/product_image";
import { MEDIA_DISK, publicUrlForKey } from "#services/media_storage";
import { type PdfDocument, PdfRenderError, type PdfRenderer } from "#services/pdf/gotenberg_client";
import { setPdfRenderer } from "#services/pdf/renderer";
import { salesInvoicePdfLimit } from "#services/sales_invoices/pdf_limits";
import { createMember } from "#tests/helpers/members";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { resetWithMockGateway } from "#tests/helpers/mock_psp";
import {
    createDraft,
    dataOf,
    errorOf,
    offer,
    payThrough,
    publicPath,
    resetSalesInvoices,
    SALES_INVOICES,
    sendDocument,
} from "#tests/helpers/sales_invoices";

/** The PDF of a document (`docs/invoices.md` §8): who may print it, what goes to the renderer, and an outage. */

/** Records what it was asked to print. */
class FakeRenderer implements PdfRenderer {
    readonly documents: PdfDocument[] = [];
    up = true;
    failure: PdfRenderError | null = null;

    available() {
        return this.up;
    }

    async render(document: PdfDocument) {
        this.documents.push(document);
        if (this.failure) throw this.failure;
        return Buffer.from("%PDF-1.7 fake");
    }

    get html() {
        return this.documents.at(-1)!.index;
    }

    get files() {
        return this.documents.at(-1)!.files.map((file) => file.name);
    }
}

const FONTS = ["Vazirmatn-Regular.ttf", "Vazirmatn-Bold.ttf"];
const pdfPath = (id: number, query = "") => `${SALES_INVOICES}/${id}/pdf${query}`;
const bytes = (res: ApiResponse) => Buffer.from(res.body() as Uint8Array).toString("utf8");

test.group("Sales invoice PDF", (group) => {
    let renderer: FakeRenderer;

    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        renderer = new FakeRenderer();
        setPdfRenderer(renderer);
        return () => {
            setPdfRenderer(null);
            return restoreMessagingDefaults();
        };
    });

    test("the customer downloads the document through its link", async ({ client, assert }) => {
        const { token, doc } = await offer(client, { notes_internal: "مشتری بدحساب", notes_customer: "تحویل فردا" });
        const res = await client.get(publicPath(token, "pdf"));
        res.assertStatus(200);
        assert.equal(bytes(res), "%PDF-1.7 fake");
        assert.equal(res.header("content-type"), "application/pdf");
        assert.equal(res.header("content-disposition"), `attachment; filename="proforma-${doc.proforma_number}.pdf"`);
        assert.equal(res.header("cache-control"), "private, no-store");
        assert.equal(res.header("x-content-type-options"), "nosniff");
        assert.equal(res.header("x-robots-tag"), "noindex");

        assert.deepEqual(renderer.files, [...FONTS, "qr.svg"]);
        assert.include(renderer.html, "علی رضایی");
        assert.include(renderer.html, "۰۹۱۲۱۲۳۴۵۶۷");
        assert.include(renderer.html, "تحویل فردا");
        assert.notInclude(renderer.html, "مشتری بدحساب");
        assert.notInclude(renderer.html, token);
    });

    test("each request renders again", async ({ client, assert }) => {
        const { token } = await offer(client);
        await client.get(publicPath(token, "pdf"));
        await client.get(publicPath(token, "pdf"));
        assert.lengthOf(renderer.documents, 2);
    });

    test("a member prints a draft: watermarked, with no link to scan", async ({ client, assert }) => {
        const staff = await createMember({ email: "staff@invoices.test", role: "staff" });
        const draft = await createDraft(client, staff, { kind: "invoice" });
        const res = await client.get(pdfPath(draft.id)).loginAs(staff);
        res.assertStatus(200);
        assert.equal(res.header("content-disposition"), `inline; filename="invoice-draft.pdf"`);
        assert.include(renderer.html, "پیش‌نویس");
        assert.deepEqual(renderer.files, FONTS);
    });

    test("a member picks the layout; without one, and on the customer's link, the shop's default prints", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "layout-owner@invoices.test" });
        const draft = await createDraft(client, owner);
        (await client.get(pdfPath(draft.id, "?template=official")).loginAs(owner)).assertStatus(200);
        assert.include(renderer.html, "A4 landscape");
        assert.include(renderer.html, "مشخصات کالا یا خدمات مورد معامله");
        (await client.get(pdfPath(draft.id)).loginAs(owner)).assertStatus(200);
        assert.include(renderer.html, "--accent:");
        (await client.get(pdfPath(draft.id, "?template=fancy")).loginAs(owner)).assertStatus(422);

        (
            await client.patch("/api/v1/admin/settings/sales-invoices").loginAs(owner).json({ pdf_template: "official" })
        ).assertStatus(200);
        (await client.get(pdfPath(draft.id)).loginAs(owner)).assertStatus(200);
        assert.include(renderer.html, "A4 landscape");
        const { token } = await offer(client);
        (await client.get(publicPath(token, "pdf"))).assertStatus(200);
        assert.include(renderer.html, "A4 landscape");
    });

    test("a paid proforma prints as the invoice it became", async ({ client, assert }) => {
        const offered = await offer(client);
        await payThrough(client, offered);
        const res = await client.get(publicPath(offered.token, "pdf"));
        res.assertStatus(200);
        assert.match(String(res.header("content-disposition")), /filename="invoice-\d+\.pdf"/);
        assert.include(renderer.html, "پرداخت شد");
        assert.include(renderer.html, "فاکتور فروش");
        assert.include(renderer.html, "اعتبارسنجی فاکتور");
    });

    test("an earlier version prints what the customer saw then", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: "09121234567" } });
        await sendDocument(client, owner, doc.id);
        const saved = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({
                expected_version: 1,
                kind: "proforma",
                tax_enabled: false,
                buyer: { phone: "09121234567" },
                lines: [{ kind: "custom", name: "خدمات پشتیبانی", quantity_milli: 1000, unit_price: 9_000_000 }],
            });
        saved.assertStatus(200);

        (await client.get(pdfPath(doc.id, "?version=1")).loginAs(owner)).assertStatus(200);
        assert.include(renderer.html, "خدمات نصب");
        assert.include(renderer.html, "نسخهٔ قبلی");
        assert.deepEqual(renderer.files, FONTS);

        (await client.get(pdfPath(doc.id, "?version=2")).loginAs(owner)).assertStatus(200);
        assert.include(renderer.html, "خدمات پشتیبانی");
        assert.notInclude(renderer.html, "نسخهٔ قبلی");
        assert.include(renderer.files, "qr.svg");

        const missing = await client.get(pdfPath(doc.id, "?version=9")).loginAs(owner);
        missing.assertStatus(404);
        assert.equal(errorOf(missing.body()).code, "E_SALES_INVOICE_NOT_FOUND");
        (await client.get(pdfPath(doc.id, "?version=zero")).loginAs(owner)).assertStatus(422);
    });

    test("the seller's stamp is embedded; an image that is gone is left out", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const image = async (key: string, stored: boolean) => {
            if (stored) await drive.use(MEDIA_DISK).put(key, "webp-bytes");
            return Media.create({ filename: key, url: publicUrlForKey(key), kind: "image", mime: "image/webp" });
        };
        const stamp = await image("tenants/1/media/stamp-test.webp", true);
        const signature = await image("tenants/1/media/gone-test.webp", false);
        const settings = await client
            .patch("/api/v1/admin/settings/sales-invoices")
            .loginAs(owner)
            .json({
                seller: { name: "بازرگانی آریا", stamp_media_id: Number(stamp.id), signature_media_id: Number(signature.id) },
            });
        settings.assertStatus(200);

        const draft = await createDraft(client, owner);
        (await client.get(pdfPath(draft.id)).loginAs(owner)).assertStatus(200);
        assert.deepEqual(renderer.files, [...FONTS, "stamp.webp"]);
        assert.include(renderer.html, `src="stamp.webp"`);
        assert.include(renderer.html, "بازرگانی آریا");
        await db
            .from("media")
            .whereIn("id", [Number(stamp.id), Number(signature.id)])
            .delete();
    });

    test("an outage is 503 with a message, and the page hides the button", async ({ client, assert }) => {
        const { token, doc, owner } = await offer(client);
        assert.isTrue(dataOf<{ pdf_available: boolean }>((await client.get(publicPath(token))).body()).pdf_available);

        renderer.failure = new PdfRenderError("timeout", "slow");
        const failed = await client.get(publicPath(token, "pdf")).header("Accept-Language", "fa");
        failed.assertStatus(503);
        assert.equal(errorOf(failed.body()).code, "E_PDF_UNAVAILABLE");
        assert.include(String(errorOf(failed.body()).message), "ساخت PDF فعلاً ممکن نیست");

        renderer.up = false;
        const calls = renderer.documents.length;
        const closed = await client.get(pdfPath(doc.id)).loginAs(owner);
        closed.assertStatus(503);
        assert.lengthOf(renderer.documents, calls);
        assert.isFalse(dataOf<{ pdf_available: boolean }>((await client.get(publicPath(token))).body()).pdf_available);
    });

    test("with no PDF service configured the PDF is unavailable", async ({ client, assert }) => {
        setPdfRenderer(null);
        const { token } = await offer(client);
        (await client.get(publicPath(token, "pdf"))).assertStatus(503);
        assert.isFalse(dataOf<{ pdf_available: boolean }>((await client.get(publicPath(token))).body()).pdf_available);
    });

    test("an unknown link is the same 404 and a stranger gets nothing", async ({ client, assert }) => {
        const { doc } = await offer(client);
        const unknown = await client.get(publicPath("A".repeat(22), "pdf"));
        unknown.assertStatus(404);
        assert.equal(errorOf(unknown.body()).code, "E_SALES_INVOICE_NOT_FOUND");
        (await client.get(pdfPath(doc.id))).assertStatus(401);
        assert.lengthOf(renderer.documents, 0);
    });

    test("ten in ten minutes per address, then 429", async ({ client }) => {
        const { token } = await offer(client);
        for (let i = 0; i < 10; i += 1) (await client.get(publicPath(token, "pdf"))).assertStatus(200);
        (await client.get(publicPath(token, "pdf"))).assertStatus(429);
    });

    test("«مدرن» embeds each product's photo once; «رسمی» and custom rows have none", async ({ client, assert }) => {
        const { doc, owner, productId } = await offer(client);
        const key = "tenants/1/media/line-test.webp";
        await drive.use(MEDIA_DISK).put(key, "webp-bytes");
        const photo = await Media.create({ filename: key, url: publicUrlForKey(key), kind: "image", mime: "image/webp" });
        await ProductImage.create({ productId, mediaId: Number(photo.id), position: 0 });

        (await client.get(pdfPath(doc.id, "?template=modern")).loginAs(owner)).assertStatus(200);
        assert.deepEqual(renderer.files, [...FONTS, "qr.svg", "line-1.webp"]);
        assert.lengthOf(renderer.html.match(/src="line-1\.webp"/g) ?? [], 1);

        (await client.get(pdfPath(doc.id, "?template=official")).loginAs(owner)).assertStatus(200);
        assert.deepEqual(renderer.files, [...FONTS, "qr.svg"]);

        await ProductImage.query().where("media_id", Number(photo.id)).delete();
        await db.from("media").where("id", Number(photo.id)).delete();
    });

    test("the dashboard has a wider allowance than the link, for its previews", async ({ client }) => {
        const { doc, owner } = await offer(client);
        for (let i = 0; i < 12; i += 1) (await client.get(pdfPath(doc.id)).loginAs(owner)).assertStatus(200);
    });

    test("unknown links and outages never use up the shop's budget", async ({ client, assert }) => {
        const { token, doc, owner } = await offer(client);
        const from = (index: number) => `198.51.100.${index + 1}`;
        for (let i = 0; i <= salesInvoicePdfLimit.requests; i += 1) {
            const res = await client.get(publicPath("A".repeat(22), "pdf")).header("X-Forwarded-For", from(i));
            res.assertStatus(404);
        }
        renderer.up = false;
        for (let i = 0; i <= salesInvoicePdfLimit.requests; i += 1) {
            (await client.get(publicPath(token, "pdf")).header("X-Forwarded-For", from(i))).assertStatus(503);
        }
        renderer.up = true;
        (await client.get(publicPath(token, "pdf"))).assertStatus(200);
        (await client.get(pdfPath(doc.id)).loginAs(owner)).assertStatus(200);
        assert.lengthOf(renderer.documents, 2);
    }).timeout(60_000);

    test("a shop's renders are capped per hour, links apart from the dashboard", async ({ client, assert }) => {
        const { token, doc, owner } = await offer(client);
        for (let i = 0; i < salesInvoicePdfLimit.requests; i += 1) {
            const res = await client.get(publicPath(token, "pdf")).header("X-Forwarded-For", `198.51.100.${i + 1}`);
            res.assertStatus(200);
        }
        (await client.get(publicPath(token, "pdf"))).assertStatus(429);
        assert.lengthOf(renderer.documents, salesInvoicePdfLimit.requests);
        (await client.get(pdfPath(doc.id)).loginAs(owner)).assertStatus(200);
    }).timeout(60_000);
});
