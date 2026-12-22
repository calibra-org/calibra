import { platformDomain } from "#services/platform/domain_suffixes";

/**
 * Shared email shell for every inline-HTML `BaseMail` (product import/export notices, owner invites,
 * and later billing mail). Pure helpers: no mailer state.
 */

export interface LayoutOptions {
    /** Who writes: `raayti` heads the card with Raayti's logo; `shop` mail to customers never carries it. */
    sender: "raayti" | "shop";
    subject: string;
    /** Small uppercase tag above the title, e.g. "گزارش وارد کردن — موفق". */
    category: string;
    title: string;
    /** Hex colour for the top accent bar. */
    accent: string;
    /** Pre-rendered HTML for the card body. Must already contain its own paragraph wrappers. */
    body: string;
    /** Reference shown in the footer, e.g. `#42`. */
    footerId: string;
    /** Label before the footer reference. Defaults to the job-id label used by the import/export mails. */
    footerLabel?: string;
    /** `en` renders an LTR shell with English chrome; anything else (default) is Persian RTL. */
    locale?: string;
}

/** Raayti's logo, a PNG on the marketing site (`render-brand.mjs`): mail apps draw no SVG. With images off, its name shows. */
function logoRow(): string {
    return `<tr><td style="padding:24px 28px 0"><img src="https://${platformDomain()}/brand/email-logo.png" width="96" height="32" alt="رایتی" style="display:block;border:0;font-size:16px;font-weight:700;color:#0b0a14" /></td></tr>`;
}

/**
 * Email-client-safe centered-card shell. Table-based layout because Outlook desktop still
 * mangles div + flex/grid; styles are inlined for the same reason. Persian font stack falls
 * back to Tahoma (preinstalled on every Windows since XP) so glyphs render even if the client
 * lacks Vazirmatn / Iran Sans.
 */
export function layout(opts: LayoutOptions): string {
    const en = opts.locale === "en";
    const dir = en ? "ltr" : "rtl";
    const autoNote = en ? "This message was sent automatically." : "این پیام به‌صورت خودکار از سامانه ارسال شده است.";
    return `<!DOCTYPE html>
<html lang="${en ? "en" : "fa"}" dir="${dir}">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(opts.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Tahoma,Vazirmatn,'Iran Sans','Segoe UI',Arial,sans-serif;color:#0f172a;direction:${dir}">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f4f5f7;padding:32px 16px">
        <tr><td align="center">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;box-shadow:0 1px 3px rgba(15,23,42,0.08);overflow:hidden">
                <tr><td style="background:${opts.accent};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
                ${opts.sender === "raayti" ? logoRow() : ""}
                <tr><td style="padding:24px 28px 4px">
                    <div style="font-size:11px;color:#64748b;letter-spacing:.5px;text-transform:uppercase;font-weight:600">${escapeHtml(opts.category)}</div>
                    <h1 style="margin:6px 0 0;font-size:20px;line-height:1.4;font-weight:700;color:#0f172a">${escapeHtml(opts.title)}</h1>
                </td></tr>
                <tr><td style="padding:16px 28px 8px">${opts.body}</td></tr>
                <tr><td style="padding:16px 28px 24px;border-top:1px solid #f1f5f9">
                    <p style="margin:12px 0 0;font-size:12px;color:#94a3b8">
                        ${escapeHtml(opts.footerLabel ?? "شناسهٔ کار")}:
                        <code style="background:#f1f5f9;padding:2px 8px;border-radius:4px;font-family:Consolas,'SF Mono',monospace;direction:ltr;display:inline-block;color:#475569">${escapeHtml(opts.footerId)}</code>
                    </p>
                </td></tr>
            </table>
            <p style="margin:16px 0 0;font-size:11px;color:#cbd5e1;text-align:center">${autoNote}</p>
        </td></tr>
    </table>
</body>
</html>`;
}

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
