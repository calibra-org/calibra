import { createHash } from "node:crypto";

import { routes } from "#/lib/routes";

/**
 * The tiny page `/__editor/start` answers with (never a redirect): the editor cookie is
 * SameSite=Strict, and a navigation chain that started on another site (the admin panel) may not
 * carry it after a cross-site redirect (Firefox drops it). A same-origin `location.replace()` from
 * this document starts a fresh same-site navigation, and removes the one-time token from the
 * address bar and history. Strict CSP: only this exact inline script may run, nothing loads.
 */
export interface Interstitial {
    html: string;
    headers: Record<string, string>;
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function page(body: string, script: string | null): Interstitial {
    const scriptTag = script ? `<script>${script}</script>` : "";
    const hash = script ? `'sha256-${createHash("sha256").update(script).digest("base64")}'` : "'none'";
    const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>…</title><style>body{font:16px/1.7 system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;color:#1f2430;background:#fafafa;text-align:center}p{max-width:32rem}</style></head><body>${body}${scriptTag}</body></html>`;
    return {
        html,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex",
            "Content-Security-Policy": `default-src 'none'; script-src ${hash}; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
        },
    };
}

/** Continue to the editor (same-origin navigation; `target` is a path on this shop). */
export function continueTo(target: string): Interstitial {
    const safe = target.startsWith("/") && !target.startsWith("//") ? target : routes.editor.generate();
    const script = `location.replace(${JSON.stringify(safe)});`;
    return page(`<p><a href="${escapeHtml(safe)}">ادامه / Continue</a></p>`, script);
}

/** The handoff failed (expired, reused, not allowed): say so, in both languages. */
export function handoffFailed(): Interstitial {
    return page(
        `<div><p>لینک ویرایش منقضی شده؛ از پنل مدیریت دوباره «ویرایش ظاهر فروشگاه» را بزنید.</p><p dir="ltr" lang="en">This editing link has expired. Open “Edit shop design” from the admin panel again.</p></div>`,
        null,
    );
}
