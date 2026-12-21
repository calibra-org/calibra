import { test } from "@japa/runner";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { AI_ERROR_STATUS } from "#exceptions/ai_error";
import { invoiceIssuesError, SALES_INVOICE_ERROR_STATUS } from "#exceptions/sales_invoice_error";

function catalog(locale: "fa" | "en") {
    const path = fileURLToPath(new URL(`../../../resources/lang/${locale}/messages.json`, import.meta.url));
    return JSON.parse(readFileSync(path, "utf8")) as { errors: Record<string, Record<string, string>> };
}

/**
 * Every refusal of the sales-invoice API has a message in both catalogs, and the money package's
 * camelCase issue fields reach the client as the API's snake_case paths with the row and bounds.
 */
test.group("sales invoice errors", () => {
    test("both catalogs translate every code, the MCP draft-only refusal included", ({ assert }) => {
        for (const locale of ["fa", "en"] as const) {
            const { errors } = catalog(locale);
            for (const code of Object.keys(SALES_INVOICE_ERROR_STATUS)) {
                assert.isString(errors.sales_invoices?.[code], `${locale}: ${code}`);
            }
            assert.isString(errors.ai?.E_MCP_DRAFT_ONLY, `${locale}: E_MCP_DRAFT_ONLY`);
        }
        assert.equal(AI_ERROR_STATUS.E_MCP_DRAFT_ONLY, 403);
    });

    test("issue fields map to request paths", ({ assert }) => {
        const error = invoiceIssuesError([
            { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "unitPrice", line: 2 },
            { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "shippingAmount", min: 0, max: 100 },
            { code: "E_SALES_INVOICE_EMPTY", field: "lines" },
        ]);
        assert.equal(error.status, 422);
        assert.deepEqual(
            error.entries.map((entry) => ({ code: entry.code, ...entry.meta })),
            [
                { code: "E_SALES_INVOICE_AMOUNT_STEP", field: "lines.2.unit_price", line: 2 },
                { code: "E_SALES_INVOICE_OUT_OF_RANGE", field: "shipping.amount", min: 0, max: 100 },
                { code: "E_SALES_INVOICE_EMPTY", field: "lines" },
            ],
        );
    });
});
