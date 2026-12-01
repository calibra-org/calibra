import type { Assert } from "@japa/assert";
import { test } from "@japa/runner";
import { readFile, stat, writeFile } from "node:fs/promises";

import { parseFile } from "#services/product_import/csv_parser";
import { formatNumber } from "#services/product_import/xlsx_cell_text";
import { SpreadsheetRejectedError } from "#services/product_import/xlsx_guard";
import {
    tempPath,
    withBusyThreadPool,
    withXlsxLimits,
    writeMatrix,
    writeMatrixStored,
    writeMatrixStreaming,
    writeWorkbook,
} from "#tests/helpers/xlsx_fixtures";

/** Assert `promise` rejects with a {@link SpreadsheetRejectedError} carrying `code`. */
async function expectRejection(assert: Assert, promise: Promise<unknown>, code: SpreadsheetRejectedError["code"]): Promise<void> {
    try {
        await promise;
    } catch (err) {
        assert.instanceOf(err, SpreadsheetRejectedError);
        assert.equal((err as SpreadsheetRejectedError).code, code);
        return;
    }
    assert.fail(`expected a ${code} rejection`);
}

test.group("product_import / xlsx reader / parity", () => {
    /**
     * Expected strings were cross-checked against the previous SheetJS reader
     * (`sheet_to_json(header: 1, raw: false, defval: "")`) on the same workbook.
     */
    test("formatted text, dates, rich text, formulas, hyperlinks and Persian text match the old reader", async ({ assert }) => {
        const path = await writeWorkbook("parity.xlsx", (workbook) => {
            const sheet = workbook.addWorksheet("Products");
            sheet.addRow(["sku", "name", "regular_price", "date", "pct", "bool", "formula", "rich", "link", "dec", "big", "neg"]);
            const row = sheet.addRow([
                "SKU-1",
                "محصول اول",
                1500000,
                new Date(Date.UTC(2024, 0, 15)),
                0.125,
                true,
                { formula: "C2*2", result: 3000000 },
                { richText: [{ text: "Bold" }, { font: { bold: true }, text: " normal" }] },
                { text: "site", hyperlink: "https://example.ir" },
                1234.5678,
                123456789012,
                -42.5,
            ]);
            row.getCell(3).numFmt = "#,##0";
            row.getCell(4).numFmt = "yyyy-mm-dd";
            row.getCell(5).numFmt = "0.00%";
            row.getCell(10).numFmt = "0.00";
            row.getCell(12).numFmt = "#,##0.00;(#,##0.00)";
            const second = sheet.addRow([
                "SKU-2",
                "x_x000D_y",
                0.1 + 0.2,
                new Date(Date.UTC(2024, 5, 3, 13, 5, 9)),
                1 / 3,
                false,
                { formula: "B3", result: "str" },
                "۱۲۳۴",
                null,
                1e-7,
                3e9,
                -7,
            ]);
            second.getCell(4).numFmt = "m/d/yy h:mm AM/PM";
            second.getCell(5).numFmt = "0.00E+00";
            const third = sheet.addRow(["SKU-3", null, 0, new Date(Date.UTC(2024, 1, 29)), 2, null, null, null, null, 99.999]);
            third.getCell(3).numFmt = '"$"#,##0.00';
            third.getCell(4).numFmt = "mm-dd-yy";
            third.getCell(5).numFmt = "dd/mm/yyyy";
            third.getCell(10).numFmt = "#,##0.0";
            workbook.addWorksheet("Ignored").addRow(["not", "read"]);
        });

        const parsed = await parseFile(path);
        assert.deepEqual(parsed.headers, [
            "sku",
            "name",
            "regular_price",
            "date",
            "pct",
            "bool",
            "formula",
            "rich",
            "link",
            "dec",
            "big",
            "neg",
        ]);
        assert.equal(parsed.totalRows, 3);
        assert.deepEqual(Object.values(parsed.rows[0]!), [
            "SKU-1",
            "محصول اول",
            "1,500,000",
            "2024-01-15",
            "12.50%",
            "TRUE",
            "3000000",
            "Bold normal",
            "site",
            "1234.57",
            "1.23457E+11",
            "(42.50)",
        ]);
        assert.deepEqual(Object.values(parsed.rows[1]!), [
            "SKU-2",
            "x\ry",
            "0.3",
            "6/3/24 1:05 PM",
            "3.33E-01",
            "FALSE",
            "str",
            "۱۲۳۴",
            "",
            "0.0000001",
            "3000000000",
            "-7",
        ]);
        assert.deepEqual(Object.values(parsed.rows[2]!), [
            "SKU-3",
            "",
            "$0.00",
            "2/29/24",
            "02/01/1900",
            "",
            "",
            "",
            "",
            "100.0",
            "",
            "",
        ]);
    });

    test("blank and whitespace-only rows are skipped, the used column range is kept", async ({ assert }) => {
        const path = await writeWorkbook("sparse.xlsx", (workbook) => {
            const sheet = workbook.addWorksheet("Sheet1");
            sheet.getCell("B3").value = "sku";
            sheet.getCell("C3").value = "name";
            sheet.getCell("B5").value = "a-1";
            sheet.getCell("C5").value = "اول";
            sheet.getCell("B6").value = "   ";
            sheet.getCell("B8").value = "a-2";
            sheet.getCell("D8").value = "extra";
            sheet.getCell("B20").value = "";
        });

        const parsed = await parseFile(path);
        assert.deepEqual(parsed.headers, ["sku", "name", "column_3"]);
        assert.deepEqual(parsed.rows, [
            { sku: "a-1", name: "اول", column_3: "" },
            { sku: "a-2", name: "", column_3: "extra" },
        ]);
    });

    test("the preview limit counts data rows only", async ({ assert }) => {
        const rows: unknown[][] = [["sku", "name"]];
        for (let i = 1; i <= 50; i++) rows.push([`s-${i}`, `n-${i}`]);
        const path = await writeMatrix("limit.xlsx", rows);

        const parsed = await parseFile(path, { limit: 10 });
        assert.equal(parsed.totalRows, 10);
        assert.equal(parsed.rows[9]!.sku, "s-10");
        assert.deepEqual(parsed.samples.sku, ["s-1", "s-2", "s-3"]);
    });

    test("workbooks from the streaming writer (inline strings, data descriptors) parse too", async ({ assert }) => {
        const path = await writeMatrixStreaming("streamed.xlsx", [
            ["sku", "name", "regular_price"],
            ["st-1", "کالای یک", 2500000],
            ["st-2", "Two", 10],
        ]);
        const parsed = await parseFile(path);
        assert.deepEqual(parsed.rows, [
            { sku: "st-1", name: "کالای یک", regular_price: "2500000" },
            { sku: "st-2", name: "Two", regular_price: "10" },
        ]);
    });

    test("a few thousand rows stream through", async ({ assert }) => {
        const rows: unknown[][] = [["sku", "name", "regular_price", "stock_quantity"]];
        for (let i = 1; i <= 5000; i++) rows.push([`bulk-${i}`, `محصول ${i}`, i * 1000, i % 7]);
        const path = await writeMatrixStreaming("bulk.xlsx", rows);
        const parsed = await parseFile(path);
        assert.equal(parsed.totalRows, 5000);
        assert.deepEqual(parsed.rows[4999], {
            sku: "bulk-5000",
            name: "محصول 5000",
            regular_price: "5000000",
            stock_quantity: "2",
        });
    });

    /**
     * Regression: unzipper ends its entry stream as soon as it has parsed the central directory, and
     * ExcelJS stopped walking entries there. While ExcelJS was still spooling the worksheet (it
     * precedes `sharedStrings.xml`) to a temp file, the remaining entries were dropped and the read
     * failed with "Cannot read properties of undefined (reading 'sheets')". A busy libuv pool makes
     * the spool lose that race every time.
     */
    test("a sheet spooled while the libuv pool is busy still sees shared strings and workbook.xml", async ({ assert }) => {
        const path = await writeMatrixStored("spooled.xlsx", [
            ["sku", "name"],
            ["sp-1", "اول"],
            ["sp-2", "Two"],
        ]);
        for (let i = 0; i < 5; i++) {
            const parsed = await withBusyThreadPool(() => parseFile(path));
            assert.deepEqual(parsed.rows, [
                { sku: "sp-1", name: "اول" },
                { sku: "sp-2", name: "Two" },
            ]);
        }
    });
});

test.group("product_import / xlsx reader / guards", () => {
    test("more data rows than the cap → sheet_too_large", async ({ assert }) => {
        const rows: unknown[][] = [["sku"]];
        for (let i = 0; i < 30; i++) rows.push([`r-${i}`]);
        const path = await writeMatrix("rows.xlsx", rows);

        await withXlsxLimits({ maxRows: 30 }, async () => {
            const parsed = await parseFile(path);
            assert.equal(parsed.totalRows, 30);
        });
        await withXlsxLimits({ maxRows: 29 }, () => expectRejection(assert, parseFile(path), "sheet_too_large"));
    });

    test("a cell beyond the column cap → sheet_too_large", async ({ assert }) => {
        const path = await writeWorkbook("wide.xlsx", (workbook) => {
            const sheet = workbook.addWorksheet("Sheet1");
            sheet.getCell("A1").value = "sku";
            sheet.getCell("XFD2").value = "far away";
        });
        await expectRejection(assert, parseFile(path), "sheet_too_large");
    });

    test("a part that inflates past the size cap is refused before parsing (zip bomb)", async ({ assert }) => {
        const rows: unknown[][] = [["sku", "name"]];
        for (let i = 0; i < 20_000; i++) rows.push(["same-sku", "یک متن تکراری که خیلی خوب فشرده می‌شود"]);
        const path = await writeMatrixStreaming("bomb.xlsx", rows);
        const { size } = await stat(path);

        await withXlsxLimits({ maxEntryBytes: size * 2 }, () => expectRejection(assert, parseFile(path), "sheet_too_large"));
        await withXlsxLimits({ maxTotalBytes: size * 2 }, () => expectRejection(assert, parseFile(path), "sheet_too_large"));
    });

    test("a central directory that under-declares a part's size is caught by the dry-run inflate", async ({ assert }) => {
        const path = await writeMatrix("liar.xlsx", [["sku"], ["a"], ["b"]]);
        const bytes = await readFile(path);
        const name = Buffer.from("xl/worksheets/sheet1.xml");
        let patched = false;
        for (let i = 0; i < bytes.length - 46; i++) {
            if (bytes.readUInt32LE(i) !== 0x02014b50) continue;
            const nameLength = bytes.readUInt16LE(i + 28);
            if (bytes.subarray(i + 46, i + 46 + nameLength).equals(name)) {
                bytes.writeUInt32LE(10, i + 24);
                patched = true;
            }
        }
        assert.isTrue(patched);
        const liar = await tempPath("liar-patched.xlsx");
        await writeFile(liar, bytes);
        await expectRejection(assert, parseFile(liar), "sheet_too_large");
    });

    test("a legacy OLE2 .xls renamed to .xlsx → xls_unsupported", async ({ assert }) => {
        const path = await tempPath("legacy.xlsx");
        await writeFile(path, Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504)]));
        await expectRejection(assert, parseFile(path), "xls_unsupported");
    });

    test("non-zip bytes and prepended junk → invalid_xlsx", async ({ assert }) => {
        const garbage = await tempPath("garbage.xlsx");
        await writeFile(garbage, "sku,name\na,b\n");
        await expectRejection(assert, parseFile(garbage), "invalid_xlsx");

        const valid = await readFile(await writeMatrix("valid.xlsx", [["sku"], ["a"]]));
        const shifted = await tempPath("shifted.xlsx");
        await writeFile(shifted, Buffer.concat([Buffer.from("PK\u0003\u0004junk"), valid]));
        await expectRejection(assert, parseFile(shifted), "invalid_xlsx");
    });
});

test.group("product_import / xlsx cell text / number formats", () => {
    test("General follows the 11-character rule", ({ assert }) => {
        assert.equal(formatNumber(1500000, "General"), "1500000");
        assert.equal(formatNumber(0.1 + 0.2, undefined), "0.3");
        assert.equal(formatNumber(12345678901, "General"), "12345678901");
        assert.equal(formatNumber(123456789012, "General"), "1.23457E+11");
        assert.equal(formatNumber(Number.NaN, "General"), "");
    });

    test("fixed, grouped, percent, scientific, literal and multi-section formats", ({ assert }) => {
        assert.equal(formatNumber(123456789012, "0"), "123456789012");
        assert.equal(formatNumber(2.5, "0.00"), "2.50");
        assert.equal(formatNumber(1.005, "0.00"), "1.01");
        assert.equal(formatNumber(1234567.891, "#,##0"), "1,234,568");
        assert.equal(formatNumber(0.5, "#.00"), ".50");
        assert.equal(formatNumber(7, "000"), "007");
        assert.equal(formatNumber(0.125, "0.0%"), "12.5%");
        assert.equal(formatNumber(12345, "0.00E+00"), "1.23E+04");
        assert.equal(formatNumber(1500, '#,##0 "ریال"'), "1,500 ریال");
        assert.equal(formatNumber(-5, "0;(0);zero"), "(5)");
        assert.equal(formatNumber(0, '0;(0);"-"'), "-");
        assert.equal(formatNumber(-5, "0.0"), "-5.0");
        assert.equal(formatNumber(42, "@"), "42");
        assert.equal(formatNumber(0.75, "# ?/?"), "0.75");
    });

    test("date formats", ({ assert }) => {
        const jan15 = 45306;
        assert.equal(formatNumber(jan15, "mm-dd-yy"), "1/15/24");
        assert.equal(formatNumber(jan15, "yyyy/mm/dd"), "2024/01/15");
        assert.equal(formatNumber(jan15 + 0.75, "d.m.yyyy hh:mm:ss"), "15.1.2024 18:00:00");
        assert.equal(formatNumber(jan15, "dddd, mmmm d, yyyy"), "Monday, January 15, 2024");
        assert.equal(formatNumber(jan15 + 0.5, "h:mm AM/PM"), "12:00 PM");
        assert.equal(formatNumber(60, "yyyy-mm-dd"), "1900-02-29");
    });
});
