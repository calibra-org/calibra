import drive from "@adonisjs/drive/services/main";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import ExcelJS from "exceljs";
import { writeFile } from "node:fs/promises";
import { Readable } from "node:stream";

import Product from "#models/product";
import ProductExport from "#models/product_export";
import ProductExportFilterPreset from "#models/product_export_filter_preset";
import ProductImport from "#models/product_import";
import User from "#models/user";
import { parseFile } from "#services/product_import/csv_parser";
import { createExportAdmin, seedTestProducts, truncateExportTables } from "#tests/helpers/product_exports";
import { createImportAdmin, truncateImportTables } from "#tests/helpers/product_imports";
import { tempPath } from "#tests/helpers/xlsx_fixtures";

async function createCustomer(email: string): Promise<User> {
    return User.create({ email, passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
}

test.group("/api/v1/admin/products/export — auth", (group) => {
    group.each.setup(async () => {
        await truncateExportTables();
    });

    test("non-admin user gets 403 on count", async ({ client }) => {
        const customer = await createCustomer("nope-exp@calibra.dev");
        const response = await client.get("/api/v1/admin/products/export/count").withGuard("api").loginAs(customer);
        response.assertStatus(403);
    });

    test("unauthenticated request to start is rejected", async ({ client }) => {
        const response = await client.post("/api/v1/admin/products/export/start");
        response.assertStatus(401);
    });
});

test.group("/api/v1/admin/products/export — count", (group) => {
    group.each.setup(async () => {
        await truncateExportTables();
        await seedTestProducts();
    });

    test("unfiltered count returns every product", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const response = await client.get("/api/v1/admin/products/export/count").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        const body = response.body() as { data: { products: number; variations: number; total_rows: number } };
        assert.equal(body.data.products, 3);
        assert.equal(body.data.total_rows, 3);
    });

    test("status filter narrows the count", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const response = await client
            .get("/api/v1/admin/products/export/count")
            .qs({ "status[]": "publish" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        const body = response.body() as { data: { products: number } };
        assert.equal(body.data.products, 2);
    });

    test("type filter + featured combine via AND", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const response = await client
            .get("/api/v1/admin/products/export/count")
            .qs({ "type[]": "simple", featured: "true" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        const body = response.body() as { data: { products: number } };
        assert.equal(body.data.products, 1, "only test-export-a is simple AND featured");
    });

    test("sku_pattern glob translates * → %", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const response = await client
            .get("/api/v1/admin/products/export/count")
            .qs({ sku_pattern: "test-export-*" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        const body = response.body() as { data: { products: number } };
        assert.equal(body.data.products, 3);
    });
});

test.group("/api/v1/admin/products/export — start + lifecycle", (group) => {
    group.each.setup(async () => {
        await truncateExportTables();
        await seedTestProducts();
    });

    test("start kicks off the runner and reaches completed", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const start = await client
            .post("/api/v1/admin/products/export/start")
            .withGuard("api")
            .loginAs(admin)
            .json({ columns: ["sku", "name", "regular_price"], status: ["publish"] });
        start.assertStatus(202);
        const id = (start.body() as { data: { id: number } }).data.id;

        await waitForCompletion(id);
        const fresh = await ProductExport.findOrFail(id);
        assert.equal(fresh.status, "completed");
        assert.equal(fresh.processedRows, 2);
        assert.isAtLeast(Number(fresh.fileSizeBytes), 1);
        assert.isNotNull(fresh.downloadTokenHash);
    });

    test("cancel endpoint sets the cancellation flag", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const start = await client
            .post("/api/v1/admin/products/export/start")
            .withGuard("api")
            .loginAs(admin)
            .json({ columns: ["sku"], status: ["publish"] });
        const id = (start.body() as { data: { id: number } }).data.id;

        const cancel = await client.post(`/api/v1/admin/products/export/${id}/cancel`).withGuard("api").loginAs(admin);
        cancel.assertStatus(200);
        const fresh = await ProductExport.findOrFail(id);
        assert.isNotNull(fresh.cancellationRequestedAt);
    });

    test("history list returns user's own exports only", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const other = await createExportAdmin("export-admin-2@calibra.dev");

        const a = await client
            .post("/api/v1/admin/products/export/start")
            .withGuard("api")
            .loginAs(admin)
            .json({ columns: ["sku"] });
        const otherStart = await client
            .post("/api/v1/admin/products/export/start")
            .withGuard("api")
            .loginAs(other)
            .json({ columns: ["sku"] });

        const list = await client.get("/api/v1/admin/products/export/history").withGuard("api").loginAs(admin);
        list.assertStatus(200);
        const body = list.body() as { data: Array<{ id: number; user_id: number }> };
        assert.isAtLeast(body.data.length, 1);
        for (const row of body.data) assert.equal(row.user_id, Number(admin.id));
        const ids = body.data.map((r) => r.id);
        assert.include(ids, (a.body() as { data: { id: number } }).data.id);
        assert.notInclude(ids, (otherStart.body() as { data: { id: number } }).data.id);
    });
});

test.group("/api/v1/admin/products/export — download signed URL", (group) => {
    group.each.setup(async () => {
        await truncateExportTables();
        await seedTestProducts();
    });

    test("download with wrong token returns 403", async ({ client }) => {
        const admin = await createExportAdmin();
        const start = await client
            .post("/api/v1/admin/products/export/start")
            .withGuard("api")
            .loginAs(admin)
            .json({ columns: ["sku"], status: ["publish"] });
        const id = (start.body() as { data: { id: number } }).data.id;
        await waitForCompletion(id);

        const response = await client
            .get(`/api/v1/admin/products/export/${id}/download`)
            .qs({ token: "forged.token" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(403);
    });

    /**
     * Regression test for the seconds-vs-milliseconds TTL bug. The signed-URL helper passed
     * `Math.floor((expiresAt - now) / 1000)` to `messageVerifier.sign`'s `expiresIn` arg, but
     * Adonis interprets a numeric `expiresIn` as MILLISECONDS — so a 24h window collapsed to
     * ~86 seconds. The download endpoint failed minutes after the export completed. We
     * verify two things here: (1) the happy path returns 200 with a real CSV body, and (2)
     * the token's embedded `expiryDate` actually sits in the long future, not seconds away.
     */
    test("download with freshly minted token returns the CSV — TTL well in the future", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const start = await client
            .post("/api/v1/admin/products/export/start")
            .withGuard("api")
            .loginAs(admin)
            .json({ columns: ["sku"], status: ["publish"] });
        const id = (start.body() as { data: { id: number } }).data.id;
        await waitForCompletion(id);

        const show = await client.get(`/api/v1/admin/products/export/${id}`).withGuard("api").loginAs(admin);
        show.assertStatus(200);
        const token = (show.body() as { download_token: string | null }).download_token;
        assert.isString(token);
        assert.isAbove(token!.length, 0);

        /**
         * Decode the verifier's payload (base64url first segment, no signature check —
         * that's the api's job at /download). The embedded `expiryDate` must be far
         * enough in the future that an operator clicking download within ~1 hour still
         * works. The bug had this expiry at "now + ~86s".
         */
        const [encoded] = token!.split(".");
        const padded = encoded + "=".repeat((4 - (encoded.length % 4)) % 4);
        const payload = JSON.parse(Buffer.from(padded, "base64url").toString("utf8")) as {
            message: { userId: number; exportId: number };
            purpose: string;
            expiryDate: string;
        };
        assert.equal(payload.purpose, "export_download");
        assert.equal(payload.message.exportId, id);
        const ttlMs = new Date(payload.expiryDate).getTime() - Date.now();
        assert.isAbove(
            ttlMs,
            60 * 60 * 1000,
            `download token TTL ${ttlMs}ms is < 1h — likely the seconds-vs-ms regression returned`,
        );

        const download = await client
            .get(`/api/v1/admin/products/export/${id}/download`)
            .qs({ token: token! })
            .withGuard("api")
            .loginAs(admin);
        download.assertStatus(200);
        assert.match(download.headers()["content-type"] ?? "", /text\/csv/);
        assert.include(download.text(), "sku");
    });
});

test.group("/api/v1/admin/products/export — xlsx", (group) => {
    group.each.setup(async () => {
        await truncateExportTables();
        await seedTestProducts();
    });

    const COLUMNS = ["sku", "name", "type", "status", "regular_price", "sale_price", "featured"];

    test("xlsx export: same rows as CSV, numeric prices, bold frozen header, RTL for fa", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const xlsxId = await startExport(client, admin, { columns: COLUMNS, format: "xlsx" }, "fa");
        const fresh = await ProductExport.findOrFail(xlsxId);
        assert.equal(fresh.status, "completed");
        assert.match(fresh.originalFilename ?? "", /\.xlsx$/);
        assert.isFalse(fresh.compressed, "xlsx is already zipped — auto never gzips it");

        const download = await downloadExport(client, admin, xlsxId);
        download.assertStatus(200);
        assert.equal(download.headers()["content-type"], "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        assert.match(download.headers()["content-disposition"] ?? "", /\.xlsx"$/);

        const workbook = await loadExportWorkbook(fresh.filePath!);
        const sheet = workbook.worksheets[0]!;
        assert.equal(sheet.name, "Products");
        assert.equal(sheet.views[0]?.state, "frozen");
        assert.equal((sheet.views[0] as { ySplit?: number }).ySplit, 1);
        assert.isTrue(sheet.views[0]?.rightToLeft);
        assert.isTrue(sheet.getRow(1).getCell(1).font?.bold);
        assert.isAtLeast(sheet.getColumn(2).width ?? 0, 40);
        assert.deepEqual(rowValues(sheet, 1), COLUMNS);
        assert.equal(sheet.rowCount, 4);
        assert.deepEqual(rowValues(sheet, 2), ["test-export-a", "Test product 1", "simple", "publish", 1_000_000, null, "1"]);
        assert.deepEqual(rowValues(sheet, 3), ["test-export-b", "Test product 2", "simple", "draft", 500_000, 400_000, "0"]);
        assert.strictEqual(sheet.getRow(2).getCell(5).numFmt, "0");

        const csvId = await startExport(client, admin, { columns: COLUMNS, format: "csv" }, "fa");
        const csvRow = await ProductExport.findOrFail(csvId);
        const csvPath = await tempPath("export.csv");
        await writeFile(csvPath, await drive.use("exports").getBytes(csvRow.filePath!));
        const xlsxPath = await tempPath("export.xlsx");
        await writeFile(xlsxPath, await drive.use("exports").getBytes(fresh.filePath!));

        const fromCsv = await parseFile(csvPath);
        const fromXlsx = await parseFile(xlsxPath);
        assert.deepEqual(fromXlsx.headers, fromCsv.headers);
        assert.deepEqual(fromXlsx.rows, fromCsv.rows);
        assert.equal(fromXlsx.totalRows, 3);
    });

    test("en export is left-to-right; Toman/Persian-digit values stay text exactly like the CSV", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const options = { columns: ["sku", "regular_price"], money_format: "major", digit_style: "persian" };
        const xlsxId = await startExport(client, admin, { ...options, format: "xlsx", header_language: "en" }, "en");
        const csvId = await startExport(client, admin, { ...options, format: "csv", header_language: "en" }, "en");

        const xlsxRow = await ProductExport.findOrFail(xlsxId);
        const workbook = await loadExportWorkbook(xlsxRow.filePath!);
        const sheet = workbook.worksheets[0]!;
        assert.isFalse(sheet.views[0]?.rightToLeft ?? false);
        const price = sheet.getRow(2).getCell(2).value;
        assert.isString(price);

        const csvText = await drive.use("exports").get((await ProductExport.findOrFail(csvId)).filePath!);
        assert.include(csvText, `"${String(price)}"`);
    });

    /**
     * The importer reads `regular_price` / `sale_price` in the store's display (major) unit and
     * scales by `base_ratio`, so the exact round trip uses `money_format: "major"` — true for the
     * CSV export as much as for XLSX (the default `minor` re-imports scaled by `base_ratio` in both).
     */
    test("export → import round trip recreates the products from the xlsx", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const columns = ["sku", "name", "regular_price", "sale_price", "status"];
        const exportId = await startExport(
            client,
            admin,
            { columns, format: "xlsx", money_format: "major", status: ["publish", "draft"] },
            "en",
        );
        const exported = await ProductExport.findOrFail(exportId);
        const path = await tempPath("round-trip.xlsx");
        await writeFile(path, await drive.use("exports").getBytes(exported.filePath!));

        await truncateImportTables();
        const importer = await createImportAdmin();
        const upload = await client
            .post("/api/v1/admin/products/import/upload")
            .withGuard("api")
            .loginAs(importer)
            .file("file", path);
        upload.assertStatus(201);
        const importId = (upload.body() as { data: { id: number } }).data.id;
        const start = await client
            .post("/api/v1/admin/products/import/start")
            .withGuard("api")
            .loginAs(importer)
            .json({
                import_id: importId,
                mapping: { sku: "sku", name: "name", regular_price: "regular_price", sale_price: "sale_price", status: "status" },
                update_existing: false,
            });
        start.assertStatus(202);
        await waitForImport(importId);

        const finished = await ProductImport.findOrFail(importId);
        assert.equal(finished.status, "completed");
        assert.equal(finished.createdCount, 3);
        assert.equal(finished.failedCount, 0);
        const products = await Product.query().orderBy("sku", "asc");
        assert.deepEqual(
            products.map((p) => [p.sku, Number(p.regularPrice), p.salePrice === null ? null : Number(p.salePrice), p.status]),
            [
                ["test-export-a", 1_000_000, null, "publish"],
                ["test-export-b", 500_000, 400_000, "draft"],
                ["test-export-c", 2_000_000, null, "publish"],
            ],
        );
    });

    /**
     * Guards the default path merchants actually use: export with NO money options (CSV), edit
     * nothing, re-import → identical prices. Includes a price that isn't a whole display unit
     * (1,000,005 Rial = 100,000.5 Toman) so the display-unit output must be exact, not rounded.
     */
    test("default csv export re-imports with identical prices, including non-whole display units", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        await Product.query().where("sku", "test-export-a").update({ regularPrice: 1_000_005 });
        const columns = ["sku", "name", "regular_price", "sale_price", "status"];
        const exportId = await startExport(client, admin, { columns, format: "csv", status: ["publish", "draft"] }, "en");
        const exported = await ProductExport.findOrFail(exportId);
        const path = await tempPath("round-trip-default.csv");
        await writeFile(path, await drive.use("exports").getBytes(exported.filePath!));

        await truncateImportTables();
        const importer = await createImportAdmin();
        const upload = await client
            .post("/api/v1/admin/products/import/upload")
            .withGuard("api")
            .loginAs(importer)
            .file("file", path);
        upload.assertStatus(201);
        const importId = (upload.body() as { data: { id: number } }).data.id;
        const start = await client
            .post("/api/v1/admin/products/import/start")
            .withGuard("api")
            .loginAs(importer)
            .json({
                import_id: importId,
                mapping: { sku: "sku", name: "name", regular_price: "regular_price", sale_price: "sale_price", status: "status" },
                update_existing: false,
            });
        start.assertStatus(202);
        await waitForImport(importId);

        const finished = await ProductImport.findOrFail(importId);
        assert.equal(finished.status, "completed");
        assert.equal(finished.failedCount, 0);
        const products = await Product.query().orderBy("sku", "asc");
        assert.deepEqual(
            products.map((p) => [p.sku, Number(p.regularPrice), p.salePrice === null ? null : Number(p.salePrice)]),
            [
                ["test-export-a", 1_000_005, null],
                ["test-export-b", 500_000, 400_000],
                ["test-export-c", 2_000_000, null],
            ],
        );
    });
});

/** Start an export with `body`, wait for the runner, return the export id. */
async function startExport(client: ApiClient, admin: User, body: Record<string, unknown>, locale: "fa" | "en"): Promise<number> {
    const start = await client
        .post("/api/v1/admin/products/export/start")
        .header("Accept-Language", locale)
        .withGuard("api")
        .loginAs(admin)
        .json(body);
    start.assertStatus(202);
    start.assertAgainstApiSpec();
    const id = (start.body() as { data: { id: number } }).data.id;
    await waitForCompletion(id);
    return id;
}

/** Fetch the signed token from the detail endpoint and hit the download route with it. */
async function downloadExport(client: ApiClient, admin: User, id: number) {
    const show = await client.get(`/api/v1/admin/products/export/${id}`).withGuard("api").loginAs(admin);
    const token = (show.body() as { download_token: string }).download_token;
    return client.get(`/api/v1/admin/products/export/${id}/download`).qs({ token }).withGuard("api").loginAs(admin);
}

/** Load a stored export (Drive key) into an in-memory ExcelJS workbook. */
async function loadExportWorkbook(key: string): Promise<ExcelJS.Workbook> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.read(Readable.from([Buffer.from(await drive.use("exports").getBytes(key))]));
    return workbook;
}

/** Cell values of one worksheet row (1-based), empty cells as `null`. */
function rowValues(sheet: ExcelJS.Worksheet, rowNumber: number): unknown[] {
    const row = sheet.getRow(rowNumber);
    return Array.from({ length: sheet.columnCount }, (_v, i) => row.getCell(i + 1).value ?? null);
}

async function waitForImport(importId: number, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const row = await ProductImport.find(importId);
        if (row !== null && ["completed", "completed_with_errors", "failed", "cancelled"].includes(row.status)) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`import ${importId} did not complete in ${timeoutMs}ms`);
}

test.group("/api/v1/admin/products/export — presets CRUD", (group) => {
    group.each.setup(async () => {
        await truncateExportTables();
    });

    test("create + list + delete round-trip", async ({ client, assert }) => {
        const admin = await createExportAdmin();
        const created = await client
            .post("/api/v1/admin/products/export/presets")
            .withGuard("api")
            .loginAs(admin)
            .json({ name: "Catalog brands", filters: { type: ["simple"] }, columns: ["sku", "name"] });
        created.assertStatus(201);
        const id = (created.body() as { data: { id: number } }).data.id;

        const list = await client.get("/api/v1/admin/products/export/presets").withGuard("api").loginAs(admin);
        list.assertStatus(200);
        const items = (list.body() as { data: Array<{ id: number; name: string }> }).data;
        assert.equal(items.length, 1);
        assert.equal(items[0]!.name, "Catalog brands");

        const del = await client.delete(`/api/v1/admin/products/export/presets/${id}`).withGuard("api").loginAs(admin);
        del.assertStatus(204);
        const fresh = await ProductExportFilterPreset.find(id);
        assert.isNull(fresh);
    });
});

async function waitForCompletion(exportId: number, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const row = await ProductExport.find(exportId);
        if (row !== null && (row.status === "completed" || row.status === "failed" || row.status === "cancelled")) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`export ${exportId} did not complete in ${timeoutMs}ms`);
}
