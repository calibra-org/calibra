import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";

/**
 * Pre-flight checks for an uploaded `.xlsx` before ExcelJS touches it. An `.xlsx` is a zip of XML
 * parts, so a small upload can inflate into gigabytes (a zip bomb). ExcelJS' streaming reader
 * spools worksheets that precede `sharedStrings.xml` to a temp file and caches every shared string
 * in memory, so the bound has to be enforced *before* it runs:
 *
 *   1. Signature sniffing — an OLE2 compound file (legacy `.xls`, even when renamed to `.xlsx`) is
 *      rejected with `xls_unsupported`; anything that is not a zip is `invalid_xlsx`.
 *   2. Central-directory scan — entry count, declared uncompressed sizes (per entry and in total),
 *      no encryption, no zip64, only stored/deflate entries.
 *   3. Layout check — the local entries must sit back to back from byte 0 up to the central
 *      directory, with names and methods matching the directory. That makes the sequential view
 *      ExcelJS' unzipper sees identical to the directory view validated here (no hidden entries).
 *   4. Dry-run inflate — every entry is actually decompressed into a byte counter (nothing kept in
 *      memory) and must produce exactly its declared size. A lying header can't slip past this.
 *
 * Row/column caps are enforced separately while the sheet streams (see `xlsx_reader.ts`).
 */

/** Machine codes surfaced to the operator via `messages.errors.imports.<code>`. */
export type SpreadsheetRejectionCode = "xls_unsupported" | "sheet_too_large" | "invalid_xlsx";

/**
 * Thrown when an uploaded spreadsheet is refused. `params` feeds the translated message (e.g. the
 * row/column caps for `sheet_too_large`).
 */
export class SpreadsheetRejectedError extends Error {
    constructor(
        readonly code: SpreadsheetRejectionCode,
        message: string,
        readonly params: Record<string, number> = {},
    ) {
        super(message);
        this.name = "SpreadsheetRejectedError";
    }
}

/**
 * Limits for `.xlsx` imports. Mutable (like `orderExportSettings`) so specs can lower them to
 * exercise the guards without building multi-megabyte fixtures.
 */
export const xlsxLimits = {
    /** Max non-empty data rows (header excluded) on the imported sheet. */
    maxRows: 100_000,
    /** Max column index (1-based) any non-empty cell may sit in. */
    maxColumns: 1_000,
    /** Max zip entries in the workbook. */
    maxEntries: 10_000,
    /** Max inflated size of any one part (a worksheet or `sharedStrings.xml`). */
    maxEntryBytes: 256 * 1024 * 1024,
    /** Max inflated size of the whole workbook. */
    maxTotalBytes: 512 * 1024 * 1024,
};

const OLE2_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const LOCAL_HEADER_SIG = 0x04034b50;
const CENTRAL_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const DATA_DESCRIPTOR_SIG = 0x08074b50;
const EOCD_MIN_LENGTH = 22;
const MAX_COMMENT_LENGTH = 0xffff;

interface CentralEntry {
    name: string;
    flags: number;
    method: number;
    compressedSize: number;
    uncompressedSize: number;
    localOffset: number;
}

function tooLarge(): SpreadsheetRejectedError {
    return new SpreadsheetRejectedError("sheet_too_large", "workbook exceeds the import size limits", {
        maxRows: xlsxLimits.maxRows,
        maxColumns: xlsxLimits.maxColumns,
    });
}

function invalid(reason: string): SpreadsheetRejectedError {
    return new SpreadsheetRejectedError("invalid_xlsx", `not a valid .xlsx workbook: ${reason}`);
}

/**
 * Run every pre-flight check against the file at `filePath`. Resolves when the workbook is safe to
 * hand to ExcelJS; rejects with a {@link SpreadsheetRejectedError} otherwise.
 */
export async function assertSafeXlsx(filePath: string): Promise<void> {
    const handle = await open(filePath, "r");
    let entries: Array<CentralEntry & { dataStart: number }>;
    try {
        const { size } = await handle.stat();
        const head = Buffer.alloc(Math.min(8, size));
        await handle.read(head, 0, head.length, 0);
        if (head.length === 8 && head.equals(OLE2_SIGNATURE)) {
            throw new SpreadsheetRejectedError("xls_unsupported", "legacy .xls (OLE2) workbooks are not supported");
        }
        if (head.length < 4 || head.readUInt32LE(0) !== LOCAL_HEADER_SIG) throw invalid("missing zip signature");

        const central = await readCentralDirectory(handle, size);
        entries = await verifyLayout(handle, central.entries, central.offset);
    } finally {
        await handle.close();
    }

    for (const entry of entries) {
        await dryRunInflate(filePath, entry);
    }
}

async function readCentralDirectory(
    handle: Awaited<ReturnType<typeof open>>,
    size: number,
): Promise<{ entries: CentralEntry[]; offset: number }> {
    const tailLength = Math.min(size, EOCD_MIN_LENGTH + MAX_COMMENT_LENGTH);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    let eocd = -1;
    for (let i = tailLength - EOCD_MIN_LENGTH; i >= 0; i--) {
        if (tail.readUInt32LE(i) === EOCD_SIG) {
            eocd = i;
            break;
        }
    }
    if (eocd === -1) throw invalid("end of central directory not found");

    const entryCount = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw tooLarge();
    if (entryCount > xlsxLimits.maxEntries) throw tooLarge();
    const eocdAbsolute = size - tailLength + eocd;
    if (cdOffset + cdSize !== eocdAbsolute) throw invalid("central directory offset mismatch");

    const cd = Buffer.alloc(cdSize);
    await handle.read(cd, 0, cdSize, cdOffset);
    const entries: CentralEntry[] = [];
    let total = 0;
    let pos = 0;
    for (let i = 0; i < entryCount; i++) {
        if (pos + 46 > cd.length || cd.readUInt32LE(pos) !== CENTRAL_HEADER_SIG) throw invalid("corrupt central directory");
        const nameLength = cd.readUInt16LE(pos + 28);
        const extraLength = cd.readUInt16LE(pos + 30);
        const commentLength = cd.readUInt16LE(pos + 32);
        const entry: CentralEntry = {
            flags: cd.readUInt16LE(pos + 8),
            method: cd.readUInt16LE(pos + 10),
            compressedSize: cd.readUInt32LE(pos + 20),
            uncompressedSize: cd.readUInt32LE(pos + 24),
            localOffset: cd.readUInt32LE(pos + 42),
            name: cd.toString("utf8", pos + 46, pos + 46 + nameLength),
        };
        if ((entry.flags & 0x1) !== 0) throw invalid("encrypted entries are not supported");
        if (entry.method !== 0 && entry.method !== 8) throw invalid(`unsupported compression method ${entry.method}`);
        if (entry.uncompressedSize === 0xffffffff || entry.compressedSize === 0xffffffff) throw tooLarge();
        if (entry.uncompressedSize > xlsxLimits.maxEntryBytes) throw tooLarge();
        total += entry.uncompressedSize;
        if (total > xlsxLimits.maxTotalBytes) throw tooLarge();
        entries.push(entry);
        pos += 46 + nameLength + extraLength + commentLength;
    }
    return { entries, offset: cdOffset };
}

async function verifyLayout(
    handle: Awaited<ReturnType<typeof open>>,
    entries: CentralEntry[],
    cdOffset: number,
): Promise<Array<CentralEntry & { dataStart: number }>> {
    const sorted = [...entries].sort((a, b) => a.localOffset - b.localOffset);
    const out: Array<CentralEntry & { dataStart: number }> = [];
    let expected = 0;
    const header = Buffer.alloc(30);
    const word = Buffer.alloc(4);
    for (const entry of sorted) {
        if (entry.localOffset !== expected) throw invalid("unexpected bytes between zip entries");
        await handle.read(header, 0, 30, entry.localOffset);
        if (header.readUInt32LE(0) !== LOCAL_HEADER_SIG) throw invalid("corrupt local header");
        if (header.readUInt16LE(8) !== entry.method) throw invalid("local/central method mismatch");
        const nameLength = header.readUInt16LE(26);
        const extraLength = header.readUInt16LE(28);
        const name = Buffer.alloc(nameLength);
        await handle.read(name, 0, nameLength, entry.localOffset + 30);
        if (name.toString("utf8") !== entry.name) throw invalid("local/central name mismatch");

        const dataStart = entry.localOffset + 30 + nameLength + extraLength;
        const dataEnd = dataStart + entry.compressedSize;
        expected = dataEnd;
        if ((header.readUInt16LE(6) & 0x8) !== 0) {
            await handle.read(word, 0, 4, dataEnd);
            expected += word.readUInt32LE(0) === DATA_DESCRIPTOR_SIG ? 16 : 12;
        }
        out.push({ ...entry, dataStart });
    }
    if (expected !== cdOffset) throw invalid("unexpected bytes before the central directory");
    return out;
}

/**
 * Inflate one entry into a counter. Stops as soon as the output passes the declared size (so a
 * bomb costs at most `maxEntryBytes` of CPU, never memory) and insists the final count matches.
 */
async function dryRunInflate(filePath: string, entry: CentralEntry & { dataStart: number }): Promise<void> {
    if (entry.method === 0) {
        if (entry.compressedSize !== entry.uncompressedSize) throw invalid("stored entry size mismatch");
        return;
    }
    if (entry.compressedSize === 0) throw invalid("empty deflate stream");

    let produced = 0;
    const counter = new Writable({
        write(chunk: Buffer, _encoding, callback) {
            produced += chunk.length;
            if (produced > entry.uncompressedSize) {
                callback(tooLarge());
                return;
            }
            callback();
        },
    });
    try {
        await pipeline(
            createReadStream(filePath, { start: entry.dataStart, end: entry.dataStart + entry.compressedSize - 1 }),
            createInflateRaw(),
            counter,
        );
    } catch (err) {
        if (err instanceof SpreadsheetRejectedError) throw err;
        throw invalid(`entry ${entry.name} does not inflate`);
    }
    if (produced !== entry.uncompressedSize) throw invalid(`entry ${entry.name} size mismatch`);
}
