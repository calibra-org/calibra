import { BaseMail } from "@adonisjs/mail";

import { escapeHtml, layout } from "#mails/_layout";

type Locale = "fa" | "en";

const ACCENT = "#7c3aed";

/** One notice of the AI features (`docs/mcp.md` §7.8): a few short paragraphs and one dashboard link. */
export interface AiNoticePayload {
    to: string;
    locale: Locale;
    subject: { fa: string; en: string };
    paragraphs: { fa: string[]; en: string[] };
    link: { url: string; fa: string; en: string };
    shop: string;
}

/**
 * The AI-connection mails: a new connection and a new personal token (to the owners), and a
 * connection used from a new place inside the refresh grace window (to the member). Plain notices;
 * every value is escaped.
 */
export class AiNoticeMail extends BaseMail {
    subject: string;

    constructor(private readonly payload: AiNoticePayload) {
        super();
        this.subject = payload.locale === "en" ? payload.subject.en : payload.subject.fa;
    }

    prepare() {
        const { to, locale, paragraphs, link, shop } = this.payload;
        const en = locale === "en";
        const text = (en ? paragraphs.en : paragraphs.fa)
            .map(
                (line) =>
                    `<p style="margin:0 0 16px;font-size:14px;line-height:1.8;color:#334155">${escapeHtml(line)}</p>`,
            )
            .join("");
        const body = `
            ${text}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0 8px">
                <tr><td align="center">
                    <a href="${escapeHtml(link.url)}" style="display:inline-block;padding:12px 28px;background:${ACCENT};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">${escapeHtml(en ? link.en : link.fa)}</a>
                </td></tr>
            </table>
        `;
        this.message.to(to).html(
            layout({
                subject: this.subject,
                category: en ? "AI apps" : "اپ‌های هوش مصنوعی",
                title: this.subject,
                accent: ACCENT,
                body,
                footerId: shop,
                footerLabel: en ? "Shop" : "فروشگاه",
                locale,
            }),
        );
    }
}
