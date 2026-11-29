import ExcelJS from "exceljs";
import type { Writable } from "node:stream";
import Papa from "papaparse";

import { resolveRow } from "#services/product_export/export_field_resolver";
import type { ExportableProduct, ExportFormatOptions } from "#services/product_export/export_field_resolver";
import { IMPORT_FIELD_BY_KEY } from "#services/product_import/import_field_catalog";

/**
 * Stateful row emitter the runner uses across chunks. The runner constructs one per export job,
 * writes the header line once, then calls `.appendRow(product)` for every product (and once per
 * variation when `include_variations` is on). At the end it calls `.close()` to flush.
 *
 * Header source-of-truth: the same `IMPORT_FIELDS` catalog the importer reads. When
 * `header_language: "fa"` is set, header strings are pulled from a Persian alias map maintained
 * in the same catalog (falls back to the field key when no alias).
 *
 * The text emitters serialize via `Papa.unparse` (CSV) and `JSON.stringify` (a JSON array). XLSX
 * can't be produced as independent string chunks (it is a zip), so the runner talks to every
 * format through {@link createExportSink}: CSV/JSON sinks write the emitter's chunks into the
 * output stream, the XLSX sink drives ExcelJS' streaming `WorkbookWriter` into the same stream.
 * Every format resolves cells through the same `resolveRow`, so the XLSX holds exactly the CSV's
 * columns and rows (see `createXlsxSink` for the cell-typing rules).
 */

export interface EmitterOptions extends ExportFormatOptions {
    format: "csv" | "xlsx" | "json";
    delimiter: "," | ";" | "\t";
    enclosure?: string;
    encoding: "utf-8-bom" | "utf-8" | "windows-1256";
    line_ending: "\n" | "\r\n";
    header_language?: "en" | "fa";
}

export interface RowEmitter {
    /** Write the CSV/JSON header line. Call once before any `appendRow`. */
    writeHeader(): string;
    /** Serialize a single product row and return the chunk to be written. */
    appendRow(product: ExportableProduct): string;
    /** Optional close-of-file marker (e.g. JSON closing bracket). Empty string for CSV. */
    close(): string;
}

/**
 * Build a fresh emitter bound to the supplied column list + format options. The runner pipes
 * each chunk's bytes into a writable stream — keeping the emitter stateless across rows means
 * back-pressure is trivial (the runner controls the pacing).
 */
export function createRowEmitter(columns: readonly string[], opts: EmitterOptions): RowEmitter {
    if (opts.format === "json") return createJsonEmitter(columns, opts);
    return createCsvEmitter(columns, opts);
}

function createCsvEmitter(columns: readonly string[], opts: EmitterOptions): RowEmitter {
    const headers = columns.map((c) => resolveHeader(c, opts.header_language ?? "en"));
    const bom = opts.encoding === "utf-8-bom" ? "﻿" : "";
    const newline = opts.line_ending;
    const quoteChar = opts.enclosure ?? '"';

    let isFirstWrite = true;
    return {
        writeHeader(): string {
            const line = Papa.unparse([headers], {
                delimiter: opts.delimiter,
                newline,
                quoteChar,
                quotes: true,
            });
            isFirstWrite = false;
            return `${bom}${line}${newline}`;
        },
        appendRow(product: ExportableProduct): string {
            const row = resolveRow(product, columns, opts);
            const values = columns.map((c) => row[c] ?? "");
            const line = Papa.unparse([values], {
                delimiter: opts.delimiter,
                newline,
                quoteChar,
                quotes: true,
                header: false,
            });
            const prefix = isFirstWrite ? bom : "";
            isFirstWrite = false;
            return `${prefix}${line}${newline}`;
        },
        close(): string {
            return "";
        },
    };
}

function createJsonEmitter(columns: readonly string[], opts: EmitterOptions): RowEmitter {
    let firstRow = true;
    const newline = opts.line_ending;
    return {
        writeHeader(): string {
            return `[${newline}`;
        },
        appendRow(product: ExportableProduct): string {
            const row = resolveRow(product, columns, opts);
            const prefix = firstRow ? "  " : `,${newline}  `;
            firstRow = false;
            return `${prefix}${JSON.stringify(row)}`;
        },
        close(): string {
            return `${newline}]${newline}`;
        },
    };
}

/**
 * Map a field key to its header string in the chosen language. `en` uses the canonical key
 * (`regular_price`) — the importer's auto-mapper recognises this as itself, so round-trip is
 * lossless. `fa` uses the first Persian alias the catalog ships; if none is present (e.g. for
 * `meta:*` columns or fields that have only English aliases), fall back to the key.
 */
export function resolveHeader(column: string, language: "en" | "fa"): string {
    if (column.startsWith("meta:")) return column;
    if (language === "en") return column;
    const field = IMPORT_FIELD_BY_KEY.get(column);
    if (field === undefined) return column;
    for (const alias of field.aliases) {
        if (/[؀-ۿ]/.test(alias)) return alias;
    }
    return column;
}

/**
 * Format-independent writer the runner drives: header once, one call per row, then `finish()`
 * (which ends the output stream). `abort()` is the cancellation path — it closes the stream
 * cleanly without the caller needing to know whether a zip container is still open.
 */
export interface ExportSink {
    writeHeader(): void;
    appendRow(product: ExportableProduct): void;
    finish(): Promise<void>;
    abort(): Promise<void>;
}

export interface XlsxSheetOptions {
    /** Lay the sheet out right-to-left (Persian content / headers). */
    rightToLeft: boolean;
}

/** Build the sink for `opts.format`, writing into `stream`. */
export function createExportSink(
    columns: readonly string[],
    opts: EmitterOptions,
    stream: Writable,
    sheet: XlsxSheetOptions = { rightToLeft: false },
): ExportSink {
    if (opts.format === "xlsx") return createXlsxSink(columns, opts, stream, sheet);
    const emitter = createRowEmitter(columns, opts);
    return {
        writeHeader(): void {
            stream.write(emitter.writeHeader());
        },
        appendRow(product: ExportableProduct): void {
            stream.write(emitter.appendRow(product));
        },
        async finish(): Promise<void> {
            stream.write(emitter.close());
            stream.end();
        },
        async abort(): Promise<void> {
            stream.end();
        },
    };
}

/** A plain ASCII decimal, as the CSV prints numeric columns by default. */
const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/**
 * XLSX sink over ExcelJS' streaming writer — rows are committed as they arrive, so memory stays
 * flat for 20k+ product exports. Mirrors the CSV exactly:
 *
 *  - same headers (`header_language`), same columns in the same order, same resolved values,
 *  - a value becomes a numeric cell only when the column is numeric in the import catalog
 *    (`regular_price`, `stock_quantity`, `weight`, …) AND the CSV text is a plain ASCII decimal a
 *    double holds exactly — so prices stay integer Rial minor units, while Toman-grouped
 *    (`money_format: "major"`) or Persian-digit values stay text, character for character what
 *    the CSV has,
 *  - numeric cells get a fixed format (`0`, `0.00`, … matching the CSV's decimals) so long Rial
 *    amounts never collapse into `1.23E+11` under `General` when the importer or Excel renders them,
 *  - every other value is a string cell (a leading `=` is never evaluated as a formula).
 *
 * Presentation: bold, frozen header row; widths from the column kind; right-to-left sheet view
 * when the export's content is Persian.
 */
function createXlsxSink(columns: readonly string[], opts: EmitterOptions, stream: Writable, sheet: XlsxSheetOptions): ExportSink {
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream, useStyles: true, useSharedStrings: false });
    const worksheet = workbook.addWorksheet("Products", {
        views: [{ state: "frozen", ySplit: 1, rightToLeft: sheet.rightToLeft }],
    });
    const headers = columns.map((c) => resolveHeader(c, opts.header_language ?? "en"));
    worksheet.columns = columns.map((column, index) => ({ key: column, width: columnWidth(column, headers[index]!) }));
    const numeric = columns.map((c) => !c.startsWith("meta:") && IMPORT_FIELD_BY_KEY.get(c)?.type === "number");
    let committed = false;

    const commit = async (): Promise<void> => {
        if (committed) return;
        committed = true;
        await workbook.commit();
    };

    return {
        writeHeader(): void {
            const row = worksheet.addRow(headers);
            row.font = { bold: true };
            row.commit();
        },
        appendRow(product: ExportableProduct): void {
            const resolved = resolveRow(product, columns, opts);
            const row = worksheet.addRow(columns.map((c, i) => toCellValue(resolved[c] ?? "", numeric[i]!)));
            row.eachCell((cell) => {
                if (typeof cell.value === "number") cell.numFmt = exactNumFmt(cell.value);
            });
            row.commit();
        },
        finish: commit,
        abort: commit,
    };
}

function toCellValue(text: string, numericColumn: boolean): string | number | null {
    if (text === "") return null;
    if (!numericColumn || !PLAIN_NUMBER.test(text)) return text;
    const value = Number(text);
    /** Only when the number prints back as the exact CSV text (`1.50`, `-0` and 2^53+ stay text). */
    if (String(value) !== text) return text;
    return Number.isInteger(value) && !Number.isSafeInteger(value) ? text : value;
}

/** `0` / `0.00…` with exactly the decimals the CSV text has, so the cell displays that text. */
function exactNumFmt(value: number): string {
    const decimals = String(value).split(".")[1]?.length ?? 0;
    return decimals === 0 ? "0" : `0.${"0".repeat(decimals)}`;
}

/** Character widths by column kind; never narrower than the header text. */
function columnWidth(column: string, header: string): number {
    const field = IMPORT_FIELD_BY_KEY.get(column);
    let base = 16;
    if (column === "name" || column === "short_description" || column === "description") base = 40;
    else if (field?.type === "list" || field?.type === "url") base = 36;
    else if (column === "sku" || column === "parent_sku") base = 18;
    else if (field?.type === "number" || field?.type === "boolean") base = 12;
    else if (field?.type === "date") base = 14;
    return Math.min(60, Math.max(base, header.length + 2));
}
