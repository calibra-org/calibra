import ExcelJS from "exceljs";
import { createReadStream, type ReadStream } from "node:fs";
import { Readable } from "node:stream";

import { cellText, type XlsxCellValue } from "#services/product_import/xlsx_cell_text";
import { assertSafeXlsx, SpreadsheetRejectedError, xlsxLimits } from "#services/product_import/xlsx_guard";

/**
 * Stream the first worksheet (workbook tab order, hidden sheets included — same pick as the old
 * SheetJS `SheetNames[0]`) of an `.xlsx` into a string matrix the CSV parser's record builder
 * consumes:
 *
 *  - every cell becomes its displayed text (see `xlsx_cell_text.ts`), empty cells become `""`,
 *  - rows whose cells are all blank are dropped, so the header is the first non-blank row — the
 *    same rule papaparse's `skipEmptyLines: "greedy"` applies to CSV,
 *  - the matrix spans the used column range (leftmost to rightmost non-blank cell), so a sheet that
 *    starts in column B reads like one that starts in A, as SheetJS' `!ref` range did.
 *
 * Reading is streamed through `ExcelJS.stream.xlsx.WorkbookReader`: rows are visited one at a time
 * and only non-blank ones are kept, so memory tracks the useful data rather than the sheet's XML.
 * {@link assertSafeXlsx} runs first to bound the decompressed size, and the row/column caps in
 * {@link xlsxLimits} are enforced while streaming.
 *
 * Every worksheet is always iterated to its end, even past `dataRowLimit` or a cap breach: ExcelJS
 * spools some worksheets to temp files and only deletes them (and closes their streams) when its
 * iterator runs to completion, so breaking out early would leak those files.
 */
export async function readFirstSheetMatrix(filePath: string, dataRowLimit?: number): Promise<string[][]> {
    await assertSafeXlsx(filePath);

    const input = createReadStream(filePath);
    holdZipEndUntilDrained(input);
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(input, {
        worksheets: "emit",
        sharedStrings: "cache",
        styles: "cache",
        hyperlinks: "ignore",
        entries: "ignore",
    });

    const kept: Array<Map<number, string>> = [];
    const rowCap = dataRowLimit === undefined ? Number.POSITIVE_INFINITY : dataRowLimit + 1;
    let nonBlankRows = 0;
    let breached = false;
    let picked = false;
    let minCol = Number.POSITIVE_INFINITY;
    let maxCol = 0;

    try {
        for await (const worksheet of reader) {
            if (picked || !isFirstSheet(reader, worksheet)) {
                /** Drain other sheets so their (possibly temp-file backed) streams are released. */
                for await (const _row of worksheet) {
                    /** Intentionally empty. */
                }
                continue;
            }
            picked = true;
            for await (const row of worksheet) {
                if (breached) continue;
                const cells = new Map<number, string>();
                let blank = true;
                row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
                    const text = cellText(cell.value as XlsxCellValue, cell.numFmt);
                    if (text === "") return;
                    if (colNumber > xlsxLimits.maxColumns) breached = true;
                    cells.set(colNumber, text);
                    if (text.trim() !== "") blank = false;
                });
                if (breached || blank) continue;
                nonBlankRows++;
                if (nonBlankRows - 1 > xlsxLimits.maxRows) {
                    breached = true;
                    continue;
                }
                if (kept.length >= rowCap) continue;
                kept.push(cells);
                for (const col of cells.keys()) {
                    if (col < minCol) minCol = col;
                    if (col > maxCol) maxCol = col;
                }
            }
        }
    } catch (err) {
        if (err instanceof SpreadsheetRejectedError) throw err;
        throw new SpreadsheetRejectedError(
            "invalid_xlsx",
            `not a valid .xlsx workbook: ${err instanceof Error ? err.message : String(err)}`,
        );
    } finally {
        input.destroy();
    }

    if (breached) {
        throw new SpreadsheetRejectedError("sheet_too_large", "sheet exceeds the import row/column limits", {
            maxRows: xlsxLimits.maxRows,
            maxColumns: xlsxLimits.maxColumns,
        });
    }
    if (kept.length === 0) return [];

    const width = maxCol - minCol + 1;
    return kept.map((cells) => {
        const out = Array.from({ length: width }, () => "");
        for (const [col, text] of cells) out[col - minCol] = text;
        return out;
    });
}

/**
 * Stop ExcelJS from ending its walk over the zip entries before it has seen them all.
 *
 * `WorkbookReader` pipes `input` into an `unzipper` `Parse` stream and walks the entries with its
 * own `iterateStream` helper, which stops at the first `'end'` event once its local queue is empty.
 * But `Parse` emits a synthetic `'end'` as soon as its *writable* side finishes — when it reaches
 * the end-of-central-directory record — not when its parsed entries have been read. Those can still
 * sit in its readable buffer while ExcelJS is busy, e.g. spooling a worksheet that precedes
 * `sharedStrings.xml` to a temp file. When that spool is slower than the parse (busy disk or libuv
 * pool), the walk stops early: `sharedStrings.xml`, `styles.xml` and `workbook.xml` are silently
 * skipped, and ExcelJS then dereferences the missing workbook model ("Cannot read properties of
 * undefined (reading 'sheets')").
 *
 * So the `Parse` stream's `'end'` is let through only once the stream has really ended:
 * `readableEnded` is set by Node just before it emits the genuine `'end'`, after the last entry is
 * read. Errors (a truncated zip) still surface through `'error'`.
 */
function holdZipEndUntilDrained(input: ReadStream): void {
    const pipe = input.pipe.bind(input);
    input.pipe = ((destination: NodeJS.WritableStream, options?: { end?: boolean }) => {
        if (destination instanceof Readable) {
            const zip: Readable = destination;
            const emit = zip.emit.bind(zip);
            zip.emit = ((event: string | symbol, ...args: unknown[]) =>
                event === "end" && !zip.readableEnded ? false : emit(event, ...args)) as typeof zip.emit;
        }
        return pipe(destination, options);
    }) as typeof input.pipe;
}

interface WorkbookReaderMeta {
    model?: { sheets?: Array<{ name?: string }> };
}

/**
 * True when `worksheet` is the first tab. ExcelJS names each worksheet from `model.sheets` once
 * `workbook.xml` is parsed; a worksheet emitted before that is taken as the first.
 */
function isFirstSheet(reader: unknown, worksheet: unknown): boolean {
    const first = (reader as WorkbookReaderMeta).model?.sheets?.[0]?.name;
    const name = (worksheet as { name?: string }).name;
    if (first === undefined || name === undefined) return true;
    return name === first;
}
