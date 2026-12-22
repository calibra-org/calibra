"use client";

import { preloadModule } from "@raayti/panel-kit/lazy-module";
import { type ComponentType, useEffect, useState } from "react";

import type { PdfViewerProps } from "./pdf-pages";

/** pdf.js (~0.5 MB) and its worker come with this import, never with a page. */
const loadPages = () => import("./pdf-pages").then((module) => module.PdfPages);

/** Starts the download early, beside the PDF itself. */
export function preloadPdfViewer(): void {
    void preloadModule(loadPages)?.catch(() => undefined);
}

/**
 * Shows a PDF inside the page the same way in every browser: zoom (buttons, Ctrl / ⌘ + wheel, pinch,
 * double-click, `+` `-` `0`), drag to pan, fit to width or page, full screen. `placeholder` holds the box
 * while the viewer loads; `fallback` stands in when it cannot load or draw the file.
 */
export function PdfViewer(props: PdfViewerProps) {
    const [Pages, setPages] = useState<ComponentType<PdfViewerProps> | "failed" | null>(null);
    useEffect(() => {
        let current = true;
        preloadModule(loadPages)?.then(
            (component) => current && setPages(() => component),
            () => current && setPages("failed"),
        );
        return () => {
            current = false;
        };
    }, []);
    const { onDrawn } = props;
    useEffect(() => {
        if (Pages === "failed") onDrawn?.();
    }, [Pages, onDrawn]);
    if (Pages === null) return props.placeholder;
    if (Pages === "failed") return props.fallback;
    return <Pages {...props} />;
}
