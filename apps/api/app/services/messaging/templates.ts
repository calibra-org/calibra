import { escapeHtml, layout } from "#mails/_layout";
import type { MessageParams } from "#models/message_delivery";
import type { MessageChannel, MessageType } from "#services/messaging/contracts";
import { salesInvoiceReminderSms, salesInvoiceSentSms, type SalesInvoiceTextInput } from "#services/sales_invoices/share_texts";

export type MessageLocale = "fa" | "en";

/** Everything a template may read. `secret` is decrypted just-in-time inside the send job. */
export interface RenderContext {
    locale: MessageLocale;
    shopName: string;
    params: MessageParams;
    secret: Record<string, string>;
}

export interface RenderedEmail {
    subject: string;
    html: string;
}

/**
 * A pre-approved provider template for a message type (today only OTP). The template NAME comes
 * from the resolved SMS account (`resolveSmsAccount().templateOtp`: the shop's `sms.template_otp`,
 * then `SMS_TEMPLATE_OTP` for the platform account); when none is set (or the provider has no
 * template support) the engine falls back to the free-text body.
 */
export interface SmsTemplateSpec {
    tokens(ctx: RenderContext): string[];
}

export interface MessageTemplate {
    channels: readonly MessageChannel[];
    /** Render inputs include a secret (OTP code / reset link) that must stay encrypted at rest. */
    secret: boolean;
    /** Transactional security messages bypass notification toggles (OTP, password reset). */
    alwaysOn: boolean;
    /**
     * Non-urgent SMS (order updates, owner alerts) wait for the end of the shop's quiet-hours
     * window. Security / transactional-critical messages (OTP, password reset, invites) must keep
     * this `false` — they are never held. Email is never held regardless.
     */
    holdInQuietHours: boolean;
    smsText?(ctx: RenderContext): string;
    smsTemplate?: SmsTemplateSpec;
    email?(ctx: RenderContext): RenderedEmail;
}

const ACCENT = { brand: "#2563eb", success: "#16a34a", warn: "#d97706", danger: "#dc2626" } as const;

function p(ctx: RenderContext, key: string): string {
    const value = ctx.params[key];
    return value === null || value === undefined ? "" : String(value);
}

function paragraph(html: string): string {
    return `<p style="margin:0 0 14px;font-size:14px;line-height:1.9;color:#334155">${html}</p>`;
}

function button(label: string, url: string, color: string = ACCENT.brand): string {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:20px 0 8px"><tr><td align="center">
        <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 28px;background:${color};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">${escapeHtml(label)}</a>
    </td></tr></table>`;
}

/** Two-column facts table (label → value); values render LTR-safe via `<bdi>`. */
function facts(rows: Array<[string, string]>): string {
    const cells = rows
        .filter(([, value]) => value.length > 0)
        .map(
            ([label, value]) =>
                `<tr><td style="padding:6px 0;font-size:13px;color:#64748b;width:40%">${escapeHtml(label)}</td><td style="padding:6px 0;font-size:13px;color:#0f172a;font-weight:600"><bdi>${escapeHtml(value)}</bdi></td></tr>`,
        )
        .join("");
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:8px 0 12px;border-top:1px solid #f1f5f9">${cells}</table>`;
}

function shell(
    ctx: RenderContext,
    o: { subject: string; category: string; accent: string; body: string; footerId: string },
): RenderedEmail {
    const en = ctx.locale === "en";
    return {
        subject: o.subject,
        html: layout({
            sender: "shop",
            subject: o.subject,
            category: o.category,
            title: o.subject,
            accent: o.accent,
            body: o.body,
            footerId: o.footerId,
            footerLabel: en ? "Shop" : "فروشگاه",
            locale: ctx.locale,
        }),
    };
}

/** Localised pick. */
/** `label + delivery phrase` when the order booked a delivery slot, else `""` (keeps SMS short). */
function deliverySuffix(ctx: RenderContext, label: string): string {
    const text = deliveryText(ctx);
    return text ? `${label}${text}` : "";
}

function t(ctx: RenderContext, fa: string, en: string): string {
    return ctx.locale === "en" ? en : fa;
}

function orderFacts(ctx: RenderContext, extra: Array<[string, string]> = []): string {
    const delivery = deliveryText(ctx);
    return facts([
        [t(ctx, "شمارهٔ سفارش", "Order number"), p(ctx, "order_number")],
        [t(ctx, "مبلغ", "Total"), p(ctx, "total")],
        ...(delivery ? ([[t(ctx, "زمان ارسال", "Delivery"), delivery]] as Array<[string, string]>) : []),
        ...extra,
    ]);
}

/** "You asked to be told about this product" footer with the one-click unsubscribe link. */
function unsubscribeNote(ctx: RenderContext): string {
    const url = p(ctx, "unsubscribe_url");
    const text = t(
        ctx,
        "این پیام را چون درخواست اطلاع‌رسانی داده بودید دریافت کرده‌اید. این اطلاع‌رسانی یک‌بار فرستاده می‌شود.",
        "You're receiving this because you asked to be notified. This alert is sent once.",
    );
    const link = url
        ? ` <a href="${escapeHtml(url)}" style="color:#64748b">${escapeHtml(t(ctx, "لغو اطلاع‌رسانی", "Unsubscribe"))}</a>`
        : "";
    return `<p style="margin:16px 0 0;font-size:12px;line-height:1.8;color:#94a3b8">${escapeHtml(text)}${link}</p>`;
}

/**
 * The booked delivery slot as one phrase — "شنبه ۸ آذر، ساعت ۰۹:۰۰ تا ۱۳:۰۰" (Jalali for Persian) /
 * "Saturday, Nov 29, 09:00–13:00" — from the `delivery_date` (`YYYY-MM-DD`, Tehran) and
 * `delivery_window` (`HH:MM–HH:MM`) params, or `""` when the order has no slot.
 */
export function deliveryText(ctx: Pick<RenderContext, "locale" | "params">): string {
    const date = p(ctx as RenderContext, "delivery_date");
    const window = p(ctx as RenderContext, "delivery_window");
    if (!date || !window) return "";
    const [from = "", to = ""] = window.split("-");
    const day = new Date(`${date}T12:00:00+03:30`);
    if (Number.isNaN(day.getTime())) return "";
    if (ctx.locale === "en") {
        const label = new Intl.DateTimeFormat("en-US", {
            weekday: "long",
            month: "short",
            day: "numeric",
            timeZone: "Asia/Tehran",
        }).format(day);
        return `${label}, ${from}–${to}`;
    }
    const label = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "Asia/Tehran",
    }).format(day);
    const digits = (value: string) => value.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!);
    return `${label}، ساعت ${digits(from)} تا ${digits(to)}`;
}

/**
 * The sales-invoice SMS inputs from a delivery's params (`kind`, `number`, `total`, `deadline_at`) and
 * its secret (`link`, encrypted at rest and wiped once the row is terminal).
 */
function salesInvoiceText(ctx: RenderContext): SalesInvoiceTextInput {
    return {
        locale: ctx.locale,
        shopName: ctx.shopName,
        kind: p(ctx, "kind") === "invoice" ? "invoice" : "proforma",
        number: p(ctx, "number"),
        total: p(ctx, "total"),
        deadlineAt: p(ctx, "deadline_at"),
        link: ctx.secret.link ?? "",
    };
}

/**
 * Message catalog: one entry per {@link MessageType}. SMS bodies stay short (one Persian SMS
 * segment is 70 chars) and always name the shop, which operators require for non-template sends.
 */
export const TEMPLATES: Record<MessageType, MessageTemplate> = {
    otp: {
        channels: ["sms", "email"],
        secret: true,
        alwaysOn: true,
        holdInQuietHours: false,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nکد ورود شما: ${ctx.secret.code}\nاین کد را در اختیار دیگران قرار ندهید.`,
                `${ctx.shopName}\nYour login code: ${ctx.secret.code}\nDo not share this code.`,
            ),
        smsTemplate: { tokens: (ctx) => [ctx.secret.code] },
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `کد ورود به ${ctx.shopName}`, `Your ${ctx.shopName} login code`),
                category: t(ctx, "ورود", "Sign in"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "کد ورود شما:", "Your login code:")) +
                    `<p style="margin:8px 0 16px;font-size:30px;letter-spacing:8px;font-weight:700;text-align:center;direction:ltr;font-family:Consolas,monospace">${escapeHtml(ctx.secret.code ?? "")}</p>` +
                    paragraph(
                        t(
                            ctx,
                            `این کد تا ${escapeHtml(p(ctx, "ttl_minutes"))} دقیقه معتبر است. اگر شما درخواست نداده‌اید، این پیام را نادیده بگیرید.`,
                            `The code expires in ${escapeHtml(p(ctx, "ttl_minutes"))} minutes. If you didn't request it, ignore this email.`,
                        ),
                    ),
            }),
    },
    order_placed: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nسفارش ${p(ctx, "order_number")} ثبت شد. مبلغ: ${p(ctx, "total")}${deliverySuffix(ctx, "\nارسال: ")}\nسپاس از خرید شما.`,
                `${ctx.shopName}\nOrder ${p(ctx, "order_number")} received. Total: ${p(ctx, "total")}${deliverySuffix(ctx, "\nDelivery: ")}\nThank you!`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `سفارش ${p(ctx, "order_number")} ثبت شد`, `Order ${p(ctx, "order_number")} received`),
                category: t(ctx, "تأیید سفارش", "Order confirmation"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            `سفارش شما در ${escapeHtml(ctx.shopName)} ثبت شد.`,
                            `Thanks for your order at ${escapeHtml(ctx.shopName)}.`,
                        ),
                    ) +
                    orderFacts(ctx) +
                    paragraph(
                        t(
                            ctx,
                            "پس از تأیید پرداخت، سفارش برای ارسال آماده می‌شود.",
                            "We'll start preparing it as soon as the payment is confirmed.",
                        ),
                    ),
            }),
    },
    order_paid: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nپرداخت سفارش ${p(ctx, "order_number")} تأیید شد. سفارش شما در حال آماده‌سازی است.`,
                `${ctx.shopName}\nPayment for order ${p(ctx, "order_number")} received. We're preparing it now.`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(
                    ctx,
                    `پرداخت سفارش ${p(ctx, "order_number")} تأیید شد`,
                    `Payment received for order ${p(ctx, "order_number")}`,
                ),
                category: t(ctx, "پرداخت", "Payment"),
                accent: ACCENT.success,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "پرداخت شما با موفقیت دریافت شد.", "Your payment was received successfully.")) +
                    orderFacts(ctx),
            }),
    },
    order_shipped: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) => {
            const tracking = p(ctx, "tracking_number");
            const carrier = p(ctx, "carrier");
            const link = p(ctx, "tracking_url");
            const fa = [`${ctx.shopName}`, `سفارش ${p(ctx, "order_number")} ارسال شد.`];
            const en = [`${ctx.shopName}`, `Order ${p(ctx, "order_number")} has shipped.`];
            if (tracking) {
                fa.push(`کد رهگیری${carrier ? ` (${carrier})` : ""}: ${tracking}`);
                en.push(`Tracking${carrier ? ` (${carrier})` : ""}: ${tracking}`);
            }
            if (link) {
                fa.push(link);
                en.push(link);
            }
            return t(ctx, fa.join("\n"), en.join("\n"));
        },
        email: (ctx) => {
            const link = p(ctx, "tracking_url");
            return shell(ctx, {
                subject: t(ctx, `سفارش ${p(ctx, "order_number")} ارسال شد`, `Order ${p(ctx, "order_number")} has shipped`),
                category: t(ctx, "ارسال سفارش", "Shipping"),
                accent: ACCENT.success,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "سفارش شما تحویل شرکت حمل‌ونقل شد.", "Your order is on its way.")) +
                    facts([
                        [t(ctx, "شمارهٔ سفارش", "Order number"), p(ctx, "order_number")],
                        [t(ctx, "شرکت حمل", "Carrier"), p(ctx, "carrier")],
                        [t(ctx, "کد رهگیری", "Tracking number"), p(ctx, "tracking_number")],
                    ]) +
                    (link ? button(t(ctx, "پیگیری مرسوله", "Track package"), link, ACCENT.success) : ""),
            });
        },
    },
    order_cancelled: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nسفارش ${p(ctx, "order_number")} لغو شد. در صورت پرداخت، مبلغ طبق رویهٔ فروشگاه بازگردانده می‌شود.`,
                `${ctx.shopName}\nOrder ${p(ctx, "order_number")} was cancelled. Any payment will be returned per the shop's policy.`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `سفارش ${p(ctx, "order_number")} لغو شد`, `Order ${p(ctx, "order_number")} cancelled`),
                category: t(ctx, "لغو سفارش", "Cancellation"),
                accent: ACCENT.danger,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "سفارش شما لغو شد.", "Your order has been cancelled.")) +
                    orderFacts(ctx) +
                    paragraph(
                        t(
                            ctx,
                            "برای هر پرسشی با پشتیبانی فروشگاه در تماس باشید.",
                            "Contact the shop's support if you have any questions.",
                        ),
                    ),
            }),
    },
    order_refunded: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nمبلغ ${p(ctx, "amount")} برای سفارش ${p(ctx, "order_number")} بازپرداخت شد.`,
                `${ctx.shopName}\n${p(ctx, "amount")} was refunded for order ${p(ctx, "order_number")}.`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `بازپرداخت سفارش ${p(ctx, "order_number")}`, `Refund for order ${p(ctx, "order_number")}`),
                category: t(ctx, "بازپرداخت", "Refund"),
                accent: ACCENT.warn,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "بازپرداخت سفارش شما ثبت شد.", "A refund has been issued for your order.")) +
                    facts([
                        [t(ctx, "شمارهٔ سفارش", "Order number"), p(ctx, "order_number")],
                        [t(ctx, "مبلغ بازپرداخت", "Refund amount"), p(ctx, "amount")],
                    ]) +
                    paragraph(
                        t(
                            ctx,
                            "زمان واریز به حساب شما به بانک بستگی دارد.",
                            "It may take a few business days to reach your account.",
                        ),
                    ),
            }),
    },
    password_reset: {
        channels: ["email"],
        secret: true,
        alwaysOn: true,
        holdInQuietHours: false,
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `بازنشانی رمز عبور ${ctx.shopName}`, `Reset your ${ctx.shopName} password`),
                category: t(ctx, "امنیت حساب", "Account security"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(ctx, "درخواست بازنشانی رمز عبور حساب شما ثبت شد.", "We received a request to reset your password."),
                    ) +
                    button(t(ctx, "تعیین رمز عبور جدید", "Choose a new password"), ctx.secret.url ?? "") +
                    paragraph(
                        t(
                            ctx,
                            `این لینک یک‌بار مصرف است و تا ${escapeHtml(p(ctx, "ttl_minutes"))} دقیقه اعتبار دارد. اگر شما درخواست نداده‌اید، این پیام را نادیده بگیرید.`,
                            `The link works once and expires in ${escapeHtml(p(ctx, "ttl_minutes"))} minutes. If you didn't ask for it, ignore this email.`,
                        ),
                    ),
            }),
    },
    account_invite: {
        channels: ["email"],
        secret: true,
        alwaysOn: true,
        holdInQuietHours: false,
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `حساب کاربری شما در ${ctx.shopName} ساخته شد`, `Your ${ctx.shopName} account is ready`),
                category: t(ctx, "دعوت", "Invitation"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            `برای شما در ${escapeHtml(ctx.shopName)} حساب کاربری ساخته شد. برای ورود، رمز عبور خود را تعیین کنید.`,
                            `An account was created for you at ${escapeHtml(ctx.shopName)}. Set a password to sign in.`,
                        ),
                    ) +
                    button(t(ctx, "تعیین رمز عبور", "Set password"), ctx.secret.url ?? "") +
                    paragraph(
                        t(
                            ctx,
                            `این لینک تا ${escapeHtml(p(ctx, "ttl_minutes"))} دقیقه اعتبار دارد.`,
                            `The link expires in ${escapeHtml(p(ctx, "ttl_minutes"))} minutes.`,
                        ),
                    ),
            }),
    },
    email_verification: {
        channels: ["email"],
        secret: true,
        alwaysOn: true,
        holdInQuietHours: false,
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `تأیید ایمیل در ${ctx.shopName}`, `Confirm your email for ${ctx.shopName}`),
                category: t(ctx, "امنیت حساب", "Account security"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            `برای ثبت این نشانی به‌عنوان ایمیل حساب شما در ${escapeHtml(ctx.shopName)}، روی دکمهٔ زیر بزنید.`,
                            `Tap the button below to use this address for your ${escapeHtml(ctx.shopName)} account.`,
                        ),
                    ) +
                    button(t(ctx, "تأیید ایمیل", "Confirm email"), ctx.secret.url ?? "") +
                    paragraph(
                        t(
                            ctx,
                            `این لینک یک‌بار مصرف است و تا ${escapeHtml(p(ctx, "ttl_hours"))} ساعت اعتبار دارد. اگر شما درخواست نداده‌اید، این پیام را نادیده بگیرید.`,
                            `The link works once and expires in ${escapeHtml(p(ctx, "ttl_hours"))} hours. If you didn't ask for it, ignore this email.`,
                        ),
                    ),
            }),
    },
    return_requested: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nدرخواست مرجوعی ${p(ctx, "return_number")} برای سفارش ${p(ctx, "order_number")} ثبت شد و پس از بررسی نتیجه اعلام می‌شود.`,
                `${ctx.shopName}\nReturn ${p(ctx, "return_number")} for order ${p(ctx, "order_number")} received. We'll let you know once it's reviewed.`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `درخواست مرجوعی ${p(ctx, "return_number")} ثبت شد`, `Return ${p(ctx, "return_number")} received`),
                category: t(ctx, "مرجوعی", "Returns"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            "درخواست مرجوعی شما ثبت شد. فروشگاه آن را بررسی می‌کند و نتیجه را به شما اطلاع می‌دهد.",
                            "We received your return request. The shop will review it and let you know.",
                        ),
                    ) +
                    facts([
                        [t(ctx, "شمارهٔ مرجوعی", "Return number"), p(ctx, "return_number")],
                        [t(ctx, "شمارهٔ سفارش", "Order number"), p(ctx, "order_number")],
                    ]),
            }),
    },
    return_approved: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nدرخواست مرجوعی ${p(ctx, "return_number")} تأیید شد. لطفاً کالا را برای فروشگاه ارسال کنید.`,
                `${ctx.shopName}\nReturn ${p(ctx, "return_number")} was approved. Please send the items back to the shop.`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `مرجوعی ${p(ctx, "return_number")} تأیید شد`, `Return ${p(ctx, "return_number")} approved`),
                category: t(ctx, "مرجوعی", "Returns"),
                accent: ACCENT.success,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            "درخواست مرجوعی شما تأیید شد. کالا را با بسته‌بندی مناسب برای فروشگاه ارسال کنید؛ پس از دریافت، مبلغ بازپرداخت می‌شود.",
                            "Your return was approved. Pack the items and send them back; we'll refund you once they arrive.",
                        ),
                    ) +
                    facts([
                        [t(ctx, "شمارهٔ مرجوعی", "Return number"), p(ctx, "return_number")],
                        [t(ctx, "شمارهٔ سفارش", "Order number"), p(ctx, "order_number")],
                        [t(ctx, "توضیح فروشگاه", "Note from the shop"), p(ctx, "note")],
                    ]),
            }),
    },
    return_rejected: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nدرخواست مرجوعی ${p(ctx, "return_number")} پذیرفته نشد. جزئیات در حساب کاربری شما.`,
                `${ctx.shopName}\nReturn ${p(ctx, "return_number")} was not accepted. See your account for details.`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(
                    ctx,
                    `مرجوعی ${p(ctx, "return_number")} پذیرفته نشد`,
                    `Return ${p(ctx, "return_number")} not accepted`,
                ),
                category: t(ctx, "مرجوعی", "Returns"),
                accent: ACCENT.danger,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "درخواست مرجوعی شما پذیرفته نشد.", "Your return request was not accepted.")) +
                    facts([
                        [t(ctx, "شمارهٔ مرجوعی", "Return number"), p(ctx, "return_number")],
                        [t(ctx, "شمارهٔ سفارش", "Order number"), p(ctx, "order_number")],
                        [t(ctx, "دلیل", "Reason"), p(ctx, "note")],
                    ]),
            }),
    },
    product_back_in_stock: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\n«${p(ctx, "product_name")}» موجود شد.\n${p(ctx, "product_url")}\nلغو: ${p(ctx, "unsubscribe_url")}`,
                `${ctx.shopName}\n"${p(ctx, "product_name")}" is back in stock.\n${p(ctx, "product_url")}\nStop: ${p(ctx, "unsubscribe_url")}`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `«${p(ctx, "product_name")}» موجود شد`, `"${p(ctx, "product_name")}" is back in stock`),
                category: t(ctx, "اطلاع‌رسانی موجودی", "Back in stock"),
                accent: ACCENT.success,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            `کالایی که منتظرش بودید در ${escapeHtml(ctx.shopName)} دوباره موجود شد. موجودی محدود است؛ تا تمام نشده سفارش دهید.`,
                            `The product you were waiting for is back at ${escapeHtml(ctx.shopName)}. Stock is limited — order before it runs out.`,
                        ),
                    ) +
                    facts([
                        [t(ctx, "کالا", "Product"), p(ctx, "product_name")],
                        [t(ctx, "قیمت", "Price"), p(ctx, "price")],
                    ]) +
                    button(t(ctx, "مشاهده و خرید", "View and buy"), p(ctx, "product_url"), ACCENT.success) +
                    unsubscribeNote(ctx),
            }),
    },
    product_price_drop: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) =>
            t(
                ctx,
                `${ctx.shopName}\nقیمت «${p(ctx, "product_name")}» کاهش یافت: ${p(ctx, "price")}\n${p(ctx, "product_url")}\nلغو: ${p(ctx, "unsubscribe_url")}`,
                `${ctx.shopName}\n"${p(ctx, "product_name")}" dropped to ${p(ctx, "price")}.\n${p(ctx, "product_url")}\nStop: ${p(ctx, "unsubscribe_url")}`,
            ),
        email: (ctx) =>
            shell(ctx, {
                subject: t(ctx, `قیمت «${p(ctx, "product_name")}» کاهش یافت`, `Price drop on "${p(ctx, "product_name")}"`),
                category: t(ctx, "کاهش قیمت", "Price drop"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            `قیمت کالایی که دنبالش می‌کردید در ${escapeHtml(ctx.shopName)} پایین آمد.`,
                            `A product you were watching at ${escapeHtml(ctx.shopName)} just got cheaper.`,
                        ),
                    ) +
                    facts([
                        [t(ctx, "کالا", "Product"), p(ctx, "product_name")],
                        [t(ctx, "قیمت قبلی", "Was"), p(ctx, "old_price")],
                        [t(ctx, "قیمت جدید", "Now"), p(ctx, "price")],
                    ]) +
                    button(t(ctx, "مشاهده و خرید", "View and buy"), p(ctx, "product_url")) +
                    unsubscribeNote(ctx),
            }),
    },
    owner_new_order: {
        channels: ["email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        email: (ctx) => {
            const url = p(ctx, "admin_url");
            return shell(ctx, {
                subject: t(ctx, `سفارش جدید ${p(ctx, "order_number")}`, `New order ${p(ctx, "order_number")}`),
                category: t(ctx, "سفارش جدید", "New order"),
                accent: ACCENT.success,
                footerId: ctx.shopName,
                body:
                    paragraph(t(ctx, "یک سفارش جدید در فروشگاه ثبت شد.", "A new order was placed in your shop.")) +
                    orderFacts(ctx, [[t(ctx, "مشتری", "Customer"), p(ctx, "customer")]]) +
                    (url ? button(t(ctx, "مشاهده در پنل مدیریت", "Open in admin"), url, ACCENT.success) : ""),
            });
        },
    },
    /**
     * A guest's first purchase created their account (after verifying their mobile at checkout).
     * Not a security message — the shop can switch it off per channel, and the SMS waits out
     * quiet hours like the order updates it arrives next to.
     */
    account_welcome: {
        channels: ["sms", "email"],
        secret: false,
        alwaysOn: false,
        holdInQuietHours: true,
        smsText: (ctx) => {
            const name = p(ctx, "first_name");
            return t(
                ctx,
                `${ctx.shopName}\n${name ? `${name} عزیز، ` : ""}حساب کاربری شما ساخته شد. سفارش‌ها و نشانی‌هایتان را اینجا ببینید:\n${p(ctx, "account_url")}`,
                `${ctx.shopName}\n${name ? `Hi ${name}, ` : ""}your account is ready. See your orders and addresses here:\n${p(ctx, "account_url")}`,
            );
        },
        email: (ctx) => {
            const name = p(ctx, "first_name");
            const url = p(ctx, "account_url");
            return shell(ctx, {
                subject: t(ctx, `به ${ctx.shopName} خوش آمدید`, `Welcome to ${ctx.shopName}`),
                category: t(ctx, "حساب کاربری", "Your account"),
                accent: ACCENT.brand,
                footerId: ctx.shopName,
                body:
                    paragraph(
                        t(
                            ctx,
                            `${name ? `${escapeHtml(name)} عزیز، ` : ""}با اولین خریدتان در ${escapeHtml(ctx.shopName)} حساب کاربری شما با شمارهٔ موبایلتان ساخته شد.`,
                            `${name ? `Hi ${escapeHtml(name)}, ` : ""}your first order at ${escapeHtml(ctx.shopName)} created an account for you, linked to your mobile number.`,
                        ),
                    ) +
                    paragraph(
                        t(
                            ctx,
                            "از این پس برای ورود فقط کافی است شمارهٔ موبایل خود را وارد کنید و کد پیامک‌شده را بزنید. سفارش‌ها، نشانی‌ها و پیگیری ارسال همه در حساب شماست.",
                            "From now on, sign in with just your mobile number and the code we text you. Your orders, addresses and delivery tracking all live in your account.",
                        ),
                    ) +
                    (url ? button(t(ctx, "مشاهدهٔ حساب کاربری", "Go to my account"), url) : ""),
            });
        },
    },
    /**
     * The document's payable link (`docs/invoices.md` §9.1). A member pressed send, so it ignores the
     * notification toggles, and it is never held by quiet hours: the customer is often still on the
     * phone. The link is a payable credential, so it rides the encrypted secret.
     */
    sales_invoice_sent: {
        channels: ["sms"],
        secret: true,
        alwaysOn: true,
        holdInQuietHours: false,
        smsText: (ctx) => salesInvoiceSentSms(salesInvoiceText(ctx)),
    },
    /**
     * The halfway reminder. Gated by the invoice settings rather than the notification toggles, and
     * not held by quiet hours: the sweep waits them out itself, so a document paid, cancelled or
     * expired overnight is re-checked before anything is queued (§9.3).
     */
    sales_invoice_reminder: {
        channels: ["sms"],
        secret: true,
        alwaysOn: true,
        holdInQuietHours: false,
        smsText: (ctx) => salesInvoiceReminderSms(salesInvoiceText(ctx)),
    },
};
