import { loadFonts } from "#services/pdf/document_files";
import { GotenbergClient, PDF_REUSE_MS, type PdfRenderer } from "#services/pdf/gotenberg_client";
import env from "#start/env";

/**
 * The process's PDF renderer: Gotenberg at `GOTENBERG_URL`. One client per process, because its
 * render slots and breaker are the process's. Specs install a fake with {@link setPdfRenderer}.
 */

let client: GotenbergClient | null = null;
let override: PdfRenderer | null = null;

export function pdfRenderer(): PdfRenderer {
    if (override) return override;
    return gotenberg();
}

function gotenberg(): GotenbergClient {
    client ??= new GotenbergClient({
        url: env.get("GOTENBERG_URL"),
        timeoutMs: env.get("GOTENBERG_TIMEOUT_MS"),
        reuseMs: PDF_REUSE_MS,
    });
    return client;
}

/** A small page that touches what every document does: both fonts, Persian shaping, a table, an SVG. */
const WARM_PAGE = `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><style>
@font-face{font-family:V;src:url("Vazirmatn-Regular.ttf")}
@font-face{font-family:V;font-weight:700;src:url("Vazirmatn-Bold.ttf")}
@page{size:A4;margin:12mm;@bottom-center{content:counter(page,persian)}}
body{font-family:V}
</style><h1>پیش‌فاکتور ۱۰۰۰</h1><table><tr><th>کالا</th><th>مبلغ</th></tr><tr><td>نمونه</td><td>۱۲٬۰۰۰ تومان</td></tr></table>
<svg width="40" height="40"><rect width="40" height="40" rx="8" fill="#7c3aed"/></svg></html>`;

/** Keeps the PDF service awake (`start/pdf_warm.ts`); see {@link GotenbergClient.warm}. */
export async function warmPdfRenderer(idleMs: number): Promise<boolean> {
    if (!gotenberg().available()) return false;
    return gotenberg().warm({ index: WARM_PAGE, files: await loadFonts() }, idleMs);
}

/** Whether a PDF can be offered now (`pdf_available`). */
export function pdfAvailable(): boolean {
    return pdfRenderer().available();
}

/** Specs: installs a renderer; `null` restores the real one. */
export function setPdfRenderer(renderer: PdfRenderer | null): void {
    override = renderer;
}
