import { BaseMail } from "@adonisjs/mail";
import { randomUUID } from "node:crypto";

import { escapeHtml, layout } from "#mails/_layout";

type Locale = "fa" | "en";

const ACCENT = "#6E50F5";

/** The moments a shop member hears about by email (`docs/support.md` §2 "Notifications for the requester"). */
export type SupportMailMoment = "replied" | "awaiting_you" | "reminder" | "solved" | "incident_update" | "feature_shipped";

export interface SupportMailPayload {
    to: string;
    locale: Locale;
    moment: SupportMailMoment;
    /** The ticket, for every moment but an incident update without a ticket. */
    ticket: { id: number; number: number; subject: string } | null;
    shopName: string;
    /** «مشاهدهٔ تیکت» (or the incident's page): a dashboard deep link, through the staff sign-in. */
    url: string;
    /** The operator's first name on a reply. */
    agentName?: string | null;
    /** The reply's plain text, trimmed. */
    excerpt?: string | null;
    /** Solved: the three CSAT faces, each a link that opens the ticket with the face preselected. */
    csatUrls?: { great: string; okay: string; unhappy: string } | null;
    /** Reminder: business days until the ticket is solved on its own. */
    autoSolveDays?: number;
    /** Incident or feature title, and the incident's status line. */
    title?: string | null;
    statusLine?: string | null;
}

/** The domain Message-IDs are minted under (never the shop's: the mail is Raayti's). */
const MESSAGE_ID_DOMAIN = "support.raayti.com";

/** The thread every mail of one ticket belongs to (`References`), so mail clients group them. */
export function ticketThreadId(ticketId: number): string {
    return `<ticket-${ticketId}@${MESSAGE_ID_DOMAIN}>`;
}

function paragraph(html: string): string {
    return `<p style="margin:0 0 16px;font-size:14px;line-height:1.8;color:#334155">${html}</p>`;
}

function button(url: string, label: string): string {
    return `
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0 8px">
                <tr><td align="center">
                    <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 28px;background:${ACCENT};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">${escapeHtml(label)}</a>
                </td></tr>
            </table>`;
}

function quote(text: string): string {
    const lines = escapeHtml(text).replace(/\n/g, "<br />");
    return `<div style="margin:0 0 16px;padding:12px 16px;border-inline-start:3px solid #e2e8f0;background:#f8fafc;border-radius:6px;font-size:14px;line-height:1.8;color:#0f172a">${lines}</div>`;
}

function faces(urls: NonNullable<SupportMailPayload["csatUrls"]>, en: boolean): string {
    const cell = (url: string, face: string, label: string) =>
        `<td align="center" style="padding:0 6px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 14px;border:1px solid #e2e8f0;border-radius:8px;text-decoration:none;color:#0f172a;font-size:13px"><span style="font-size:22px;display:block">${face}</span>${escapeHtml(label)}</a></td>`;
    return `
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 16px">
                <tr>
                    ${cell(urls.great, "😊", en ? "Great" : "عالی")}
                    ${cell(urls.okay, "😐", en ? "Okay" : "معمولی")}
                    ${cell(urls.unhappy, "🙁", en ? "Unhappy" : "ناراضی")}
                </tr>
            </table>`;
}

/** The button's label: the incident page, the dashboard (a feature notice without a ticket), else the ticket. */
function ctaLabel(moment: SupportMailMoment, hasTicket: boolean, en: boolean): string {
    if (moment === "incident_update") return en ? "View details" : "مشاهدهٔ جزئیات";
    if (!hasTicket) return en ? "Open the dashboard" : "ورود به پیشخوان";
    return en ? "View ticket" : "مشاهدهٔ تیکت";
}

/** The subject line: `[#1234] …` for a ticket, so a member can find the thread in their inbox. */
export function supportMailSubject(payload: Pick<SupportMailPayload, "moment" | "ticket" | "locale" | "title">): string {
    const en = payload.locale === "en";
    if (payload.moment === "incident_update")
        return en ? `Service update: ${payload.title ?? ""}` : `به‌روزرسانی اختلال: ${payload.title ?? ""}`;
    if (payload.moment === "feature_shipped")
        return en
            ? `Your requested feature is live: ${payload.title ?? ""}`
            : `قابلیت درخواستی شما آماده شد: ${payload.title ?? ""}`;
    const ticket = payload.ticket!;
    return `[#${ticket.number}] ${ticket.subject}`;
}

/**
 * The one Raayti Support mail (`docs/support.md` §5 "Mail"): an RTL `layout()` shell, a unique
 * Message-ID per send and `References` to the ticket's thread, the subject `[#1234] …`, the moment's
 * line, the reply's text when there is one, «مشاهدهٔ تیکت», and the CSAT faces on solve.
 */
export class SupportTicketMail extends BaseMail {
    subject: string;

    constructor(private readonly payload: SupportMailPayload) {
        super();
        this.subject = supportMailSubject(payload);
    }

    private intro(): string {
        const { moment, ticket, agentName, autoSolveDays, title, statusLine, locale } = this.payload;
        const en = locale === "en";
        const subject = ticket ? `<bdi>${escapeHtml(ticket.subject)}</bdi>` : "";
        const agent = agentName ? `<bdi>${escapeHtml(agentName)}</bdi>` : en ? "Our team" : "کارشناس ما";
        switch (moment) {
            case "replied":
                return en
                    ? `${agent} from the Raayti team replied to «${subject}».`
                    : `${agent} از تیم رایتی به «${subject}» پاسخ داد.`;
            case "awaiting_you":
                return en
                    ? `${agent} from the Raayti team replied to «${subject}» and needs your answer to continue.`
                    : `${agent} از تیم رایتی به «${subject}» پاسخ داد و برای ادامهٔ بررسی منتظر پاسخ شماست.`;
            case "reminder":
                return en
                    ? `We are still waiting for your answer on «${subject}». Without one, the ticket will be marked solved in ${autoSolveDays ?? 4} business days.`
                    : `هنوز منتظر پاسخ شما دربارهٔ «${subject}» هستیم. اگر پاسخی نرسد، این تیکت ${autoSolveDays ?? 4} روز کاری دیگر حل‌شده در نظر گرفته می‌شود.`;
            case "solved":
                return en
                    ? `«${subject}» is marked solved. If anything is still wrong, reply to the ticket and it opens again.`
                    : `«${subject}» حل‌شده علامت خورد. اگر هنوز مشکلی هست، در همین تیکت پاسخ دهید تا دوباره باز شود.`;
            case "incident_update":
                return `<strong><bdi>${escapeHtml(title ?? "")}</bdi></strong>${statusLine ? ` — ${escapeHtml(statusLine)}` : ""}`;
            case "feature_shipped":
                return en
                    ? `Good news: «<bdi>${escapeHtml(title ?? "")}</bdi>», the feature you asked for, is now live on Raayti.`
                    : `خبر خوب: قابلیت «<bdi>${escapeHtml(title ?? "")}</bdi>» که درخواست داده بودید، اکنون در رایتی در دسترس است.`;
        }
    }

    prepare() {
        const { to, locale, moment, ticket, url, excerpt, csatUrls, shopName } = this.payload;
        const en = locale === "en";
        const parts = [paragraph(this.intro())];
        if (excerpt && excerpt.trim().length > 0) parts.push(quote(excerpt.trim()));
        if (moment === "solved" && csatUrls) {
            parts.push(paragraph(en ? "How was our support on this ticket?" : "پاسخ‌گویی ما در این تیکت چطور بود؟"));
            parts.push(faces(csatUrls, en));
        }
        const cta = ctaLabel(moment, ticket !== null, en);
        parts.push(button(url, cta));
        parts.push(
            `<p style="margin:8px 0 0;font-size:12px;color:#94a3b8;text-align:center">${
                en
                    ? `You get this email because you are on this ticket of <bdi>${escapeHtml(shopName)}</bdi>. Replies to this email are not read; answer in the dashboard.`
                    : `این ایمیل را دریافت کرده‌اید چون در این تیکت فروشگاه <bdi>${escapeHtml(shopName)}</bdi> حضور دارید. پاسخ به این ایمیل خوانده نمی‌شود؛ لطفاً در پیشخوان پاسخ دهید.`
            }</p>`,
        );
        const message = this.message.to(to).messageId(`<support-${ticket?.id ?? "notice"}-${randomUUID()}@${MESSAGE_ID_DOMAIN}>`);
        if (ticket) message.references([ticketThreadId(ticket.id)]);
        message.html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: en ? "Raayti Support" : "پشتیبانی رایتی",
                title: this.subject,
                accent: ACCENT,
                body: parts.join("\n"),
                footerId: ticket ? `#${ticket.number}` : "Raayti",
                footerLabel: en ? (ticket ? "Ticket" : "Sent by") : ticket ? "تیکت" : "فرستنده",
                locale,
            }),
        );
    }
}
