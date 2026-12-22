/** The frame of the last print: it must outlive the print dialog, so the next print clears it. */
let frame: HTMLIFrameElement | null = null;

/** Prints the file through the browser's own PDF viewer in a hidden frame; `fallback` runs where that is refused. */
export function printPdf(url: string, fallback: () => void): void {
    frame?.remove();
    const next = document.createElement("iframe");
    frame = next;
    next.setAttribute("aria-hidden", "true");
    next.tabIndex = -1;
    next.style.cssText = "position:fixed;inset:auto 0 0 auto;width:0;height:0;border:0;visibility:hidden";
    next.addEventListener("load", () => {
        try {
            next.contentWindow?.focus();
            next.contentWindow?.print();
        } catch {
            fallback();
        }
    });
    next.src = url;
    document.body.append(next);
}
