"use client";

import { type CSSProperties, useEffect } from "react";

import { ERROR_COPY, ERROR_HOME_HREF } from "#/lib/error-copy";
import { reloadOnceIfStaleAction } from "#/lib/stale-action";

/**
 * The colours of the copied Calm Neutral tokens (`src/styles/tokens.css`), as literals: this page
 * replaces the root layout when that layout itself fails, so neither `globals.css` nor the fonts are
 * loaded and no token resolves here.
 */
const INK = "#26262c";
const MUTED = "#4c4c53";
const CANVAS = "#fafafb";
const PRIMARY = "#7654e2";

const page: CSSProperties = {
    margin: 0,
    minHeight: "100dvh",
    display: "grid",
    placeItems: "center",
    padding: "24px",
    background: CANVAS,
    color: INK,
    fontFamily: "ui-sans-serif, system-ui, Tahoma, sans-serif",
    lineHeight: 1.9,
};

const button: CSSProperties = {
    marginTop: "24px",
    height: "44px",
    padding: "0 20px",
    border: 0,
    borderRadius: "9999px",
    background: PRIMARY,
    color: "#ffffff",
    font: "inherit",
    fontWeight: 600,
    cursor: "pointer",
};

/**
 * The last-resort error page (PLAN P5.11), for a failure in the root layout itself. Self-contained
 * by necessity: its own `<html lang="fa" dir="rtl">`, the system font stack, inline styles, the copy
 * from `ERROR_COPY`, and «دوباره امتحان کنید» (`retry`) plus a plain link home (a full page load:
 * the router may be what failed). The header's lead dialog lives in the layout, so a stale action
 * from it lands here and reloads once (`reloadOnceIfStaleAction`), as on the page-level boundary.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
    useEffect(() => {
        reloadOnceIfStaleAction(error);
    }, [error]);
    return (
        <html lang="fa" dir="rtl">
            <body style={page}>
                <title>{ERROR_COPY.title}</title>
                <main style={{ maxWidth: "32rem" }}>
                    <h1 style={{ margin: 0, fontSize: "28px", lineHeight: 1.45, fontWeight: 600 }}>{ERROR_COPY.title}</h1>
                    <p style={{ margin: "12px 0 0", color: MUTED }}>{ERROR_COPY.body}</p>
                    <button type="button" style={button} onClick={() => retry()}>
                        {ERROR_COPY.retry}
                    </button>
                    <p style={{ margin: "16px 0 0" }}>
                        <a href={ERROR_HOME_HREF} style={{ color: PRIMARY }}>
                            {ERROR_COPY.home}
                        </a>
                    </p>
                </main>
            </body>
        </html>
    );
}
