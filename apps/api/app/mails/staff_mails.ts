import { BaseMail } from "@adonisjs/mail";

import { escapeHtml, layout } from "#mails/_layout";

type Locale = "fa" | "en";

const ACCENT = "#6E50F5";

function paragraph(html: string): string {
    return `<p style="margin:0 0 16px;font-size:14px;line-height:1.8;color:#334155">${html}</p>`;
}

/**
 * The staff password-reset mail (`POST /staff/auth/password/forgot`): a single-use link on the one
 * admin origin. The token is never stored in plaintext (only its sha256 in `password_reset_tokens`,
 * keyed on the account).
 */
export class StaffResetMail extends BaseMail {
    subject: string;

    constructor(private readonly payload: { to: string; resetUrl: string; ttlMinutes: number; locale: Locale }) {
        super();
        this.subject = payload.locale === "en" ? "Reset your Raayti password" : "بازنشانی رمز عبور رایتی";
    }

    prepare() {
        const { to, resetUrl, ttlMinutes, locale } = this.payload;
        const en = locale === "en";
        const body = `
            ${paragraph(
                en
                    ? "Someone asked to reset the password of your Raayti account. If it was you, choose a new password:"
                    : "درخواست بازنشانی رمز عبور حساب رایتی شما ثبت شد. اگر خودتان درخواست داده‌اید، رمز تازه‌ای انتخاب کنید:",
            )}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0 8px">
                <tr><td align="center">
                    <a href="${escapeHtml(resetUrl)}" style="display:inline-block;padding:12px 28px;background:${ACCENT};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">${en ? "Choose a new password" : "انتخاب رمز تازه"}</a>
                </td></tr>
            </table>
            <p style="margin:8px 0 0;font-size:12px;color:#94a3b8;text-align:center">${
                en
                    ? `The link works once and expires in ${ttlMinutes} minutes. If you did not ask for it, ignore this email.`
                    : `این لینک یک بار و تا ${ttlMinutes} دقیقه اعتبار دارد. اگر درخواست نداده‌اید، این ایمیل را نادیده بگیرید.`
            }</p>
        `;
        this.message.to(to).html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: en ? "Account security" : "امنیت حساب",
                title: this.subject,
                accent: ACCENT,
                body,
                footerId: "Raayti",
                footerLabel: en ? "Sent by" : "فرستنده",
                locale,
            }),
        );
    }
}

/** A one-time code proving a new email address (`POST /staff/me/email`). */
export class StaffCodeMail extends BaseMail {
    subject: string;

    constructor(private readonly payload: { to: string; code: string; ttlMinutes: number; locale: Locale }) {
        super();
        this.subject = payload.locale === "en" ? "Your Raayti verification code" : "کد تأیید رایتی";
    }

    prepare() {
        const { to, code, ttlMinutes, locale } = this.payload;
        const en = locale === "en";
        const body = `
            ${paragraph(
                en
                    ? "Enter this code to confirm the new email address of your Raayti account:"
                    : "برای تأیید ایمیل تازهٔ حساب رایتی خود، این کد را وارد کنید:",
            )}
            <p style="margin:16px 0;text-align:center;font-size:28px;letter-spacing:6px;font-weight:700;direction:ltr;color:#0f172a">${escapeHtml(code)}</p>
            <p style="margin:8px 0 0;font-size:12px;color:#94a3b8;text-align:center">${
                en
                    ? `The code expires in ${ttlMinutes} minutes. Do not share it with anyone.`
                    : `این کد تا ${ttlMinutes} دقیقه اعتبار دارد. آن را به کسی ندهید.`
            }</p>
        `;
        this.message.to(to).html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: en ? "Account security" : "امنیت حساب",
                title: this.subject,
                accent: ACCENT,
                body,
                footerId: "Raayti",
                footerLabel: en ? "Sent by" : "فرستنده",
                locale,
            }),
        );
    }
}

/** Tells the previous address that the account's email or mobile number changed. */
export class StaffContactNoticeMail extends BaseMail {
    subject: string;

    constructor(private readonly payload: { to: string; field: "email" | "phone"; masked: string; locale: Locale }) {
        super();
        this.subject = payload.locale === "en" ? "Your Raayti account details changed" : "اطلاعات حساب رایتی شما تغییر کرد";
    }

    prepare() {
        const { to, field, masked, locale } = this.payload;
        const en = locale === "en";
        const what = en ? (field === "email" ? "email address" : "mobile number") : field === "email" ? "ایمیل" : "شمارهٔ موبایل";
        const body = paragraph(
            en
                ? `The ${what} of your Raayti account was changed to <bdi>${escapeHtml(masked)}</bdi>. If you did not make this change, reset your password and contact support.`
                : `${what} حساب رایتی شما به <bdi>${escapeHtml(masked)}</bdi> تغییر کرد. اگر این تغییر کار شما نبوده، رمز عبور خود را بازنشانی کنید و با پشتیبانی تماس بگیرید.`,
        );
        this.message.to(to).html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: en ? "Account security" : "امنیت حساب",
                title: this.subject,
                accent: ACCENT,
                body,
                footerId: "Raayti",
                footerLabel: en ? "Sent by" : "فرستنده",
                locale,
            }),
        );
    }
}

const ROLE_LABELS: Record<Locale, Record<"owner" | "admin" | "staff", string>> = {
    fa: { owner: "مالک", admin: "مدیر", staff: "کارمند" },
    en: { owner: "owner", admin: "admin", staff: "staff member" },
};

function button(url: string, label: string): string {
    return `
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0 8px">
                <tr><td align="center">
                    <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 28px;background:${ACCENT};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">${escapeHtml(label)}</a>
                </td></tr>
            </table>`;
}

/**
 * The team invitation (`docs/multi-workspace.md` §3.7): who invited the person, to which shop and
 * role, and a single-use link on the one admin origin (`/invite/<token>`). The token travels only in
 * this mail; the database keeps its sha256.
 */
export class StaffInvitationMail extends BaseMail {
    subject: string;

    constructor(
        private readonly payload: {
            to: string;
            inviteUrl: string;
            shopName: string;
            inviterName: string | null;
            role: "owner" | "admin" | "staff";
            expiresAt: Date;
            locale: Locale;
        },
    ) {
        super();
        this.subject =
            payload.locale === "en"
                ? `You are invited to join ${payload.shopName} on Raayti`
                : `دعوت به تیم فروشگاه ${payload.shopName} در رایتی`;
    }

    prepare() {
        const { to, inviteUrl, shopName, inviterName, role, expiresAt, locale } = this.payload;
        const en = locale === "en";
        const shop = `<bdi>${escapeHtml(shopName)}</bdi>`;
        const who = inviterName ? `<bdi>${escapeHtml(inviterName)}</bdi>` : en ? "The Raayti team" : "تیم رایتی";
        const roleLabel = ROLE_LABELS[locale][role];
        const days = Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / 86_400_000));
        const body = `
            ${paragraph(
                en
                    ? `${who} invited you to join the team of ${shop} on Raayti as ${roleLabel}.`
                    : `${who} شما را به تیم فروشگاه ${shop} در رایتی با نقش «${roleLabel}» دعوت کرده است.`,
            )}
            ${paragraph(
                en
                    ? "Sign in with your Raayti account, or create one with this email address, to accept."
                    : "برای پذیرفتن دعوت، با حساب رایتی خود وارد شوید یا با همین ایمیل حساب تازه‌ای بسازید.",
            )}
            ${button(inviteUrl, en ? "Accept the invitation" : "پذیرفتن دعوت")}
            <p style="margin:8px 0 0;font-size:12px;color:#94a3b8;text-align:center">${
                en
                    ? `The link works once and expires in ${days} days. If you did not expect this invitation, ignore this email.`
                    : `این لینک یک بار و تا ${days} روز اعتبار دارد. اگر انتظار این دعوت را نداشتید، این ایمیل را نادیده بگیرید.`
            }</p>
        `;
        this.message.to(to).html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: en ? "Team invitation" : "دعوت به تیم",
                title: this.subject,
                accent: ACCENT,
                body,
                footerId: "Raayti",
                footerLabel: en ? "Sent by" : "فرستنده",
                locale,
            }),
        );
    }
}

/** Confirms a shop created from the shop switcher: its name, address, trial length and admin link. */
export class ShopCreatedMail extends BaseMail {
    subject: string;

    constructor(
        private readonly payload: {
            to: string;
            shopName: string;
            shopUrl: string;
            adminUrl: string;
            trialDays: number;
            pendingReview: boolean;
            locale: Locale;
        },
    ) {
        super();
        this.subject =
            payload.locale === "en" ? `Your shop ${payload.shopName} is ready` : `فروشگاه ${payload.shopName} ساخته شد`;
    }

    prepare() {
        const { to, shopName, shopUrl, adminUrl, trialDays, pendingReview, locale } = this.payload;
        const en = locale === "en";
        const shop = `<bdi>${escapeHtml(shopName)}</bdi>`;
        const address = `<bdi dir="ltr">${escapeHtml(shopUrl)}</bdi>`;
        const body = `
            ${paragraph(
                en
                    ? `${shop} was created at ${address}. It has a free ${trialDays}-day trial.`
                    : `فروشگاه ${shop} در نشانی ${address} ساخته شد و ${trialDays} روز آزمایشی رایگان دارد.`,
            )}
            ${
                pendingReview
                    ? paragraph(
                          en
                              ? "The storefront opens to visitors once our team has reviewed it. You can set it up in the meantime."
                              : "ویترین فروشگاه پس از بررسی تیم ما برای بازدیدکنندگان باز می‌شود. تا آن زمان می‌توانید آن را آماده کنید.",
                      )
                    : ""
            }
            ${button(adminUrl, en ? "Open the shop admin" : "ورود به پنل فروشگاه")}
        `;
        this.message.to(to).html(
            layout({
                sender: "raayti",
                subject: this.subject,
                category: en ? "New shop" : "فروشگاه تازه",
                title: this.subject,
                accent: ACCENT,
                body,
                footerId: "Raayti",
                footerLabel: en ? "Sent by" : "فرستنده",
                locale,
            }),
        );
    }
}
