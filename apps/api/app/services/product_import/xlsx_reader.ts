import ExcelJS from "exceljs";
import { createReadStream } from "node:fs";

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

interface WorkbookReaderMeta {
    model?: { sheets?: Array<{ name?: string }> };
}

/**
 * True when `worksheet` is the first tab. ExcelJS fills in `name` once `workbook.xml` is parsed;
 * without that metadata the first worksheet the zip yields is taken.
 */
function isFirstSheet(reader: unknown, worksheet: unknown): boolean {
    const first = (reader as WorkbookReaderMeta).model?.sheets?.[0]?.name;
    /**
     * ExcelJS's `WorksheetReader.name` getter dereferences `workbook.model.sheets`. A sheet's stream
     * can arrive before `workbook.xml` is parsed (zip entry order + load timing), and touching `.name`
     * then throws "Cannot read properties of undefined (reading 'sheets')". So only read the name once
     * the workbook model exists; until then the first emitted sheet is the first sheet.
     */
    if (first === undefined) return true;
    let name: string | undefined;
    try {
        name = (worksheet as { name?: string }).name;
    } catch {
        return true;
    }
    if (name === undefined) return true;
    return name === first;
}
