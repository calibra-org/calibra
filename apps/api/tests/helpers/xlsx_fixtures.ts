import ExcelJS from "exceljs";
import { pbkdf2 } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { xlsxLimits } from "#services/product_import/xlsx_guard";

/**
 * Build `.xlsx` fixtures on the fly with ExcelJS (no binary blobs in the repo). Each helper writes
 * into a process-scoped temp dir and returns the absolute path, ready for `parseFile` or for
 * `@japa/api-client`'s `.file("file", path)`.
 */

let counter = 0;

/** Fresh absolute temp path ending in `name`. */
export async function tempPath(name: string): Promise<string> {
    const dir = join(tmpdir(), "calibra-xlsx-tests");
    await mkdir(dir, { recursive: true });
    counter++;
    return join(dir, `${process.pid}-${Date.now()}-${counter}-${name}`);
}

/**
 * Write a workbook built by `build` (in-memory ExcelJS writer: shared strings, no data
 * descriptors) to a temp `.xlsx`.
 */
export async function writeWorkbook(name: string, build: (workbook: ExcelJS.Workbook) => void): Promise<string> {
    const workbook = new ExcelJS.Workbook();
    build(workbook);
    const path = await tempPath(name);
    await workbook.xlsx.writeFile(path);
    return path;
}

/** Write a single-sheet workbook from a plain matrix. */
export async function writeMatrix(name: string, rows: unknown[][]): Promise<string> {
    return writeWorkbook(name, (workbook) => {
        const sheet = workbook.addWorksheet("Sheet1");
        for (const row of rows) sheet.addRow(row);
    });
}

/**
 * Write a single-sheet workbook whose zip entries are STORED (no deflate), in the in-memory
 * writer's order: the worksheet before `sharedStrings.xml`, `workbook.xml` last. Without inflate
 * work on the libuv pool, unzipping the rest is pure JavaScript, so it can outrun ExcelJS' spool
 * of the worksheet to a temp file whenever the pool is busy.
 */
export async function writeMatrixStored(name: string, rows: unknown[][]): Promise<string> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Sheet1");
    for (const row of rows) sheet.addRow(row);
    const path = await tempPath(name);
    await workbook.xlsx.writeFile(path, { zip: { compression: "STORE" } });
    return path;
}

/**
 * Run `body` while every libuv pool thread is kept busy with short CPU jobs, so file-system calls
 * (temp files, reads) wait in the pool queue while pure-JavaScript work races ahead. Waits for the
 * in-flight jobs to drain before resolving.
 */
export async function withBusyThreadPool<T>(body: () => Promise<T>): Promise<T> {
    const threads = Number(process.env.UV_THREADPOOL_SIZE) || 4;
    let stopped = false;
    const chains = Array.from(
        { length: threads },
        () =>
            new Promise<void>((resolve) => {
                const next = () => {
                    if (stopped) return resolve();
                    pbkdf2("busy", "pool", 20_000, 32, "sha256", next);
                };
                next();
            }),
    );
    try {
        return await body();
    } finally {
        stopped = true;
        await Promise.all(chains);
    }
}

/**
 * Write a single-sheet workbook with ExcelJS' *streaming* writer (inline strings, zip entries
 * with data descriptors) — the shape the product exporter produces.
 */
export async function writeMatrixStreaming(name: string, rows: unknown[][]): Promise<string> {
    const path = await tempPath(name);
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: path, useSharedStrings: false, useStyles: true });
    const sheet = workbook.addWorksheet("Sheet1");
    for (const row of rows) sheet.addRow(row).commit();
    await workbook.commit();
    return path;
}

/** Run `body` with some {@link xlsxLimits} lowered, restoring the defaults afterwards. */
export async function withXlsxLimits<T>(overrides: Partial<typeof xlsxLimits>, body: () => Promise<T>): Promise<T> {
    const saved = { ...xlsxLimits };
    Object.assign(xlsxLimits, overrides);
    try {
        return await body();
    } finally {
        Object.assign(xlsxLimits, saved);
    }
}
