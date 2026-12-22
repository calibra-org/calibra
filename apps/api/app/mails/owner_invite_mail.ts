import { BaseMail } from "@adonisjs/mail";

import { escapeHtml, layout } from "#mails/_layout";

interface OwnerInvitePayload {
    to: string;
    shopName: string;
    /** Absolute `…/reset-password?token=…&invite=1` link on the shop's admin host. */
    inviteUrl: string;
    expiresAt: Date;
}

/** Persian date + time, falling back to ISO if Intl doesn't know the Persian calendar. */
function formatJalali(date: Date): string {
    try {
        return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(date);
    } catch {
        return date.toISOString();
    }
}

/**
 * Owner hand-off invite (fa, RTL). Carries a single-use set-password link on the shop's own admin
 * host; the token itself is never stored in plaintext (only its SHA-256 digest lives in
 * `password_reset_tokens` with `purpose='invite'`).
 */
export class OwnerInviteMail extends BaseMail {
    subject = "فروشگاه شما آماده است — رمز عبور خود را تعیین کنید";

    constructor(private readonly payload: OwnerInvitePayload) {
        super();
    }

    prepare() {
        const { to, shopName, inviteUrl, expiresAt } = this.payload;
        const body = `
            <p style="margin:0 0 16px;font-size:14px;line-height:1.8;color:#334155">
                فروشگاه <strong style="color:#0f172a">${escapeHtml(shopName)}</strong> ساخته شد.
                برای ورود به پنل مدیریت، ابتدا رمز عبور خود را تعیین کنید.
            </p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0 8px">
                <tr><td align="center">
                    <a href="${escapeHtml(inviteUrl)}" style="display:inline-block;padding:12px 28px;background:#6E50F5;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">تعیین رمز عبور</a>
                </td></tr>
            </table>
            <p style="margin:8px 0 0;font-size:12px;color:#94a3b8;text-align:center">
                این لینک فقط یک بار قابل استفاده است و تا ${escapeHtml(formatJalali(expiresAt))} اعتبار دارد.
            </p>
        `;
        this.message.to(to).html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: "دعوت مالک فروشگاه",
                title: this.subject,
                accent: "#6E50F5",
                body,
                footerId: shopName,
                footerLabel: "فروشگاه",
            }),
        );
    }
}
