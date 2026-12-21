// oxlint-disable-next-line typescript/triple-slash-reference -- ambient `*.logo.svg` declarations must reach the consuming apps' programs, which never include this package's .d.ts files on their own
/// <reference path="./logo-assets.d.ts" />
import alopeyk from "./logos/alopeyk.logo.svg";
import amadast from "./logos/amadast.logo.png";
import android from "./logos/android.logo.svg";
import aparat from "./logos/aparat.logo.svg";
import apple from "./logos/apple.logo.svg";
import bale from "./logos/bale.logo.svg";
import chapar from "./logos/chapar.logo.svg";
import chrome from "./logos/chrome.logo.svg";
import claude from "./logos/claude.logo.svg";
import cursor from "./logos/cursor.logo.svg";
import ecunion from "./logos/ecunion.logo.png";
import edge from "./logos/edge.logo.svg";
import eitaa from "./logos/eitaa.logo.svg";
import enamad from "./logos/enamad.logo.png";
import firefox from "./logos/firefox.logo.svg";
import ghasedak from "./logos/ghasedak.logo.png";
import idpay from "./logos/idpay.logo.svg";
import instagram from "./logos/instagram.logo.svg";
import iranpost from "./logos/iranpost.logo.png";
import kavenegar from "./logos/kavenegar.logo.svg";
import linkedin from "./logos/linkedin.logo.svg";
import linux from "./logos/linux.logo.svg";
import mahex from "./logos/mahex.logo.png";
import miare from "./logos/miare.logo.svg";
import nextpay from "./logos/nextpay.logo.png";
import openai from "./logos/openai.logo.svg";
import opera from "./logos/opera.logo.svg";
import payir from "./logos/payir.logo.svg";
import rubika from "./logos/rubika.logo.svg";
import safari from "./logos/safari.logo.svg";
import samandehi from "./logos/samandehi.logo.png";
import smsir from "./logos/smsir.logo.svg";
import snappbox from "./logos/snappbox.logo.svg";
import telegram from "./logos/telegram.logo.svg";
import tipax from "./logos/tipax.logo.svg";
import vscode from "./logos/vscode.logo.svg";
import whatsapp from "./logos/whatsapp.logo.svg";
import windows from "./logos/windows.logo.svg";
import x from "./logos/x.logo.svg";
import youtube from "./logos/youtube.logo.svg";
import zarinpal from "./logos/zarinpal.logo.svg";
import zibal from "./logos/zibal.logo.svg";

/**
 * THE registry of third-party brand logos (payment gateways, SMS providers, carriers, social
 * networks, trust seals): one entry per provider code, each logo a local asset in `logos/` (see
 * `logos/SOURCES.md`), never hotlinked. Pure data, no UI: the operator panels draw it through
 * `<ProviderLogo>` (`@raayti/panel-kit/provider-logo`, which adds icons for Raayti's own options)
 * and the storefront through its own components (social icons, trust seals). A new provider adds
 * its file, a row in `SOURCES.md` and an entry here.
 */

/** What a provider does. `internal` covers Raayti's own options (COD, the platform account, …). */
/** `ai_app`: an MCP client a member connects to the shop (Claude, ChatGPT, Cursor, …). */
/** `browser` / `os`: the device a member wrote a support ticket from. */
export type ProviderKind =
    | "payment"
    | "sms"
    | "email"
    | "carrier"
    | "internal"
    | "social"
    | "trust_seal"
    | "ai_app"
    | "browser"
    | "os";

/** A provider's brand name in both locales. */
export interface ProviderName {
    fa: string;
    en: string;
}

/**
 * A bundled logo as the bundler hands it over: a URL string (Vite / Vitest) or Next's static image
 * object with its intrinsic size (Turbopack / webpack).
 */
export type LogoAsset = string | { src: string; width?: number; height?: number };

/**
 * How a logo is drawn: `color` (the brand's own artwork, shown as an image) or `mono` (a
 * single-colour glyph on a transparent ground, meant to be painted in the surrounding text colour,
 * e.g. through a CSS mask).
 */
export type LogoStyle = "color" | "mono";

export interface ProviderBrand {
    kind: ProviderKind;
    name: ProviderName;
    /** The bundled logo; absent for Raayti's own options (they show an icon instead). */
    logo?: LogoAsset;
    style?: LogoStyle;
}

/** The logo's URL whatever the bundler produced. */
export function logoUrl(asset: LogoAsset): string {
    return typeof asset === "string" ? asset : asset.src;
}

const mono = (kind: ProviderKind, fa: string, en: string, logo: LogoAsset): ProviderBrand => ({
    kind,
    name: { fa, en },
    logo,
    style: "mono",
});

/**
 * Every provider, keyed by the machine code the API uses (`gateway.code`, the SMS driver id, a
 * message delivery's `provider`, a shipping method's `carrier_code`, a social network, a seal
 * provider).
 */
export const providerBrands: Readonly<Record<string, ProviderBrand>> = {
    zarinpal: { kind: "payment", name: { fa: "زرین‌پال", en: "ZarinPal" }, logo: zarinpal },
    zibal: { kind: "payment", name: { fa: "زیبال", en: "Zibal" }, logo: zibal },
    idpay: { kind: "payment", name: { fa: "آیدی‌پی", en: "IDPay" }, logo: idpay },
    nextpay: { kind: "payment", name: { fa: "نکست‌پی", en: "NextPay" }, logo: nextpay },
    payir: { kind: "payment", name: { fa: "پی‌دات‌آی‌آر", en: "Pay.ir" }, logo: payir },
    kavenegar: { kind: "sms", name: { fa: "کاوه‌نگار", en: "Kavenegar" }, logo: kavenegar },
    smsir: { kind: "sms", name: { fa: "SMS.ir", en: "SMS.ir" }, logo: smsir },
    ghasedak: { kind: "sms", name: { fa: "قاصدک", en: "Ghasedak" }, logo: ghasedak },
    tipax: { kind: "carrier", name: { fa: "تیپاکس", en: "Tipax" }, logo: tipax },
    post_pishtaz: { kind: "carrier", name: { fa: "پست پیشتاز", en: "Iran Post — Pishtaz" }, logo: iranpost },
    post_sefareshi: { kind: "carrier", name: { fa: "پست سفارشی", en: "Iran Post — Sefareshi" }, logo: iranpost },
    chapar: { kind: "carrier", name: { fa: "چاپار", en: "Chapar" }, logo: chapar },
    amadast: { kind: "carrier", name: { fa: "آمادست", en: "Amadast" }, logo: amadast },
    mahex: { kind: "carrier", name: { fa: "ماهکس", en: "Mahex" }, logo: mahex },
    alopeyk: { kind: "carrier", name: { fa: "الوپیک", en: "Alopeyk" }, logo: alopeyk },
    snappbox: { kind: "carrier", name: { fa: "اسنپ‌باکس", en: "Snapp Box" }, logo: snappbox },
    miare: { kind: "carrier", name: { fa: "میاره", en: "Miare" }, logo: miare },
    own_courier: { kind: "internal", name: { fa: "پیک فروشگاه", en: "Shop courier" } },
    pickup: { kind: "internal", name: { fa: "تحویل حضوری", en: "In-store pickup" } },
    cod: { kind: "internal", name: { fa: "پرداخت در محل", en: "Cash on delivery" } },
    bank_transfer: { kind: "internal", name: { fa: "انتقال بانکی", en: "Bank transfer" } },
    mock: { kind: "internal", name: { fa: "آزمایشی", en: "Test (mock)" } },
    platform: { kind: "internal", name: { fa: "پلتفرم", en: "Platform" } },
    log: { kind: "internal", name: { fa: "لاگ", en: "Log" } },
    smtp: { kind: "email", name: { fa: "SMTP", en: "SMTP" } },
    instagram: mono("social", "اینستاگرام", "Instagram", instagram),
    telegram: mono("social", "تلگرام", "Telegram", telegram),
    whatsapp: mono("social", "واتس‌اپ", "WhatsApp", whatsapp),
    aparat: mono("social", "آپارات", "Aparat", aparat),
    youtube: mono("social", "یوتیوب", "YouTube", youtube),
    linkedin: mono("social", "لینکدین", "LinkedIn", linkedin),
    x: mono("social", "ایکس", "X", x),
    bale: mono("social", "بله", "Bale", bale),
    eitaa: mono("social", "ایتا", "Eitaa", eitaa),
    rubika: mono("social", "روبیکا", "Rubika", rubika),
    claude: { kind: "ai_app", name: { fa: "Claude", en: "Claude" }, logo: claude },
    claude_code: { kind: "ai_app", name: { fa: "Claude Code", en: "Claude Code" }, logo: claude },
    chatgpt: mono("ai_app", "ChatGPT", "ChatGPT", openai),
    codex: mono("ai_app", "Codex", "Codex", openai),
    cursor: mono("ai_app", "Cursor", "Cursor", cursor),
    vscode: { kind: "ai_app", name: { fa: "VS Code", en: "VS Code" }, logo: vscode },
    chrome: { kind: "browser", name: { fa: "کروم", en: "Chrome" }, logo: chrome },
    safari: { kind: "browser", name: { fa: "سافاری", en: "Safari" }, logo: safari },
    firefox: { kind: "browser", name: { fa: "فایرفاکس", en: "Firefox" }, logo: firefox },
    edge: { kind: "browser", name: { fa: "اج", en: "Edge" }, logo: edge },
    opera: { kind: "browser", name: { fa: "اپرا", en: "Opera" }, logo: opera },
    samsung_internet: { kind: "browser", name: { fa: "سامسونگ اینترنت", en: "Samsung Internet" } },
    yandex: { kind: "browser", name: { fa: "یاندکس", en: "Yandex Browser" } },
    windows: { kind: "os", name: { fa: "ویندوز", en: "Windows" }, logo: windows },
    macos: mono("os", "مک", "macOS", apple),
    ios: mono("os", "iOS", "iOS", apple),
    android: { kind: "os", name: { fa: "اندروید", en: "Android" }, logo: android },
    linux: mono("os", "لینوکس", "Linux", linux),
    chromeos: { kind: "os", name: { fa: "کروم‌اواس", en: "ChromeOS" }, logo: chrome },
    enamad: { kind: "trust_seal", name: { fa: "نماد اعتماد الکترونیکی", en: "eNamad" }, logo: enamad },
    samandehi: { kind: "trust_seal", name: { fa: "نشان ملی ثبت رسانه‌های دیجیتال", en: "Samandehi" }, logo: samandehi },
    ecunion: {
        kind: "trust_seal",
        name: { fa: "اتحادیه کشوری کسب‌وکارهای مجازی", en: "Ecunion (virtual businesses union)" },
        logo: ecunion,
    },
};

/** The provider's registry entry (codes match case-insensitively), or `undefined`. */
export function providerBrand(code: string | null | undefined): ProviderBrand | undefined {
    if (!code) return undefined;
    const key = code.toLowerCase();
    return Object.hasOwn(providerBrands, key) ? providerBrands[key] : undefined;
}

/** The provider's brand name in `locale`, or `null` for a code the registry does not know. */
export function providerName(code: string | null | undefined, locale: string): string | null {
    const entry = providerBrand(code);
    if (entry === undefined) return null;
    return locale === "fa" ? entry.name.fa : entry.name.en;
}

/** First visible character, upper-cased (Latin) — `"?"` when there is nothing to show. */
export function monogramLetter(text: string | null | undefined): string {
    const first = Array.from((text ?? "").trim())[0];
    return first === undefined ? "?" : first.toLocaleUpperCase("en");
}
