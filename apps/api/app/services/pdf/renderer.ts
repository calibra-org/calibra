import { GotenbergClient, type PdfRenderer } from "#services/pdf/gotenberg_client";
import env from "#start/env";

/**
 * The process's PDF renderer: Gotenberg at `GOTENBERG_URL`. One client per process, because its
 * render slots and breaker are the process's. Specs install a fake with {@link setPdfRenderer}.
 */

let client: PdfRenderer | null = null;
let override: PdfRenderer | null = null;

export function pdfRenderer(): PdfRenderer {
    if (override) return override;
    client ??= new GotenbergClient({ url: env.get("GOTENBERG_URL"), timeoutMs: env.get("GOTENBERG_TIMEOUT_MS") });
    return client;
}

/** Whether a PDF can be offered now (`pdf_available`). */
export function pdfAvailable(): boolean {
    return pdfRenderer().available();
}

/** Specs: installs a renderer; `null` restores the real one. */
export function setPdfRenderer(renderer: PdfRenderer | null): void {
    override = renderer;
}
