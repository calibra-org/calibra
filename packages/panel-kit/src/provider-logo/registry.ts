// oxlint-disable-next-line typescript/triple-slash-reference -- ambient `*.logo.svg` declarations must reach the consuming apps' programs, which never include this package's .d.ts files on their own
/// <reference path="./logo-assets.d.ts" />
import type { LucideIcon } from "lucide-react";

import { FileText, FlaskConical, HandCoins, Landmark, Mail, Server, Store, Truck } from "../icons";

import alopeyk from "./logos/alopeyk.logo.svg";
import amadast from "./logos/amadast.logo.png";
import chapar from "./logos/chapar.logo.svg";
import ghasedak from "./logos/ghasedak.logo.png";
import idpay from "./logos/idpay.logo.svg";
import iranpost from "./logos/iranpost.logo.png";
import kavenegar from "./logos/kavenegar.logo.svg";
import mahex from "./logos/mahex.logo.png";
import miare from "./logos/miare.logo.svg";
import nextpay from "./logos/nextpay.logo.png";
import payir from "./logos/payir.logo.svg";
import smsir from "./logos/smsir.logo.svg";
import snappbox from "./logos/snappbox.logo.svg";
import tipax from "./logos/tipax.logo.svg";
import zarinpal from "./logos/zarinpal.logo.svg";
import zibal from "./logos/zibal.logo.svg";

/** What a provider does for the shop. `internal` covers Calibra's own options (COD, the platform account, …). */
export type ProviderKind = "payment" | "sms" | "email" | "carrier" | "internal";

/** A provider's brand name in both panel locales. */
export interface ProviderName {
    fa: string;
    en: string;
}

/** A third-party provider: its official logo, bundled as a local asset (see `logos/SOURCES.md`). */
export interface ProviderLogoImage {
    kind: ProviderKind;
    name: ProviderName;
    src: string;
}

/** One of Calibra's own options, which has no brand logo and shows an icon from the registry instead. */
export interface ProviderLogoIcon {
    kind: ProviderKind;
    name: ProviderName;
    icon: LucideIcon;
}

export type ProviderLogoEntry = ProviderLogoImage | ProviderLogoIcon;

function assetUrl(asset: string | { src: string }): string {
    return typeof asset === "string" ? asset : asset.src;
}

/**
 * Every provider a panel can name, keyed by the machine code the API uses (`gateway.code`, the SMS
 * driver id, a message delivery's `provider`, a shipping method's `carrier_code`). A new integration adds its logo file to `logos/`, a
 * row in `logos/SOURCES.md`, and an entry here.
 */
export const providerLogos: Readonly<Record<string, ProviderLogoEntry>> = {
    zarinpal: { kind: "payment", name: { fa: "زرین‌پال", en: "ZarinPal" }, src: assetUrl(zarinpal) },
    zibal: { kind: "payment", name: { fa: "زیبال", en: "Zibal" }, src: assetUrl(zibal) },
    idpay: { kind: "payment", name: { fa: "آیدی‌پی", en: "IDPay" }, src: assetUrl(idpay) },
    nextpay: { kind: "payment", name: { fa: "نکست‌پی", en: "NextPay" }, src: assetUrl(nextpay) },
    payir: { kind: "payment", name: { fa: "پی‌دات‌آی‌آر", en: "Pay.ir" }, src: assetUrl(payir) },
    kavenegar: { kind: "sms", name: { fa: "کاوه‌نگار", en: "Kavenegar" }, src: assetUrl(kavenegar) },
    smsir: { kind: "sms", name: { fa: "SMS.ir", en: "SMS.ir" }, src: assetUrl(smsir) },
    ghasedak: { kind: "sms", name: { fa: "قاصدک", en: "Ghasedak" }, src: assetUrl(ghasedak) },
    tipax: { kind: "carrier", name: { fa: "تیپاکس", en: "Tipax" }, src: assetUrl(tipax) },
    post_pishtaz: { kind: "carrier", name: { fa: "پست پیشتاز", en: "Iran Post — Pishtaz" }, src: assetUrl(iranpost) },
    post_sefareshi: { kind: "carrier", name: { fa: "پست سفارشی", en: "Iran Post — Sefareshi" }, src: assetUrl(iranpost) },
    chapar: { kind: "carrier", name: { fa: "چاپار", en: "Chapar" }, src: assetUrl(chapar) },
    amadast: { kind: "carrier", name: { fa: "آمادست", en: "Amadast" }, src: assetUrl(amadast) },
    mahex: { kind: "carrier", name: { fa: "ماهکس", en: "Mahex" }, src: assetUrl(mahex) },
    alopeyk: { kind: "carrier", name: { fa: "الوپیک", en: "Alopeyk" }, src: assetUrl(alopeyk) },
    snappbox: { kind: "carrier", name: { fa: "اسنپ‌باکس", en: "Snapp Box" }, src: assetUrl(snappbox) },
    miare: { kind: "carrier", name: { fa: "میاره", en: "Miare" }, src: assetUrl(miare) },
    own_courier: { kind: "internal", name: { fa: "پیک فروشگاه", en: "Shop courier" }, icon: Truck },
    pickup: { kind: "internal", name: { fa: "تحویل حضوری", en: "In-store pickup" }, icon: Store },
    cod: { kind: "internal", name: { fa: "پرداخت در محل", en: "Cash on delivery" }, icon: HandCoins },
    bank_transfer: { kind: "internal", name: { fa: "انتقال بانکی", en: "Bank transfer" }, icon: Landmark },
    mock: { kind: "internal", name: { fa: "آزمایشی", en: "Test (mock)" }, icon: FlaskConical },
    platform: { kind: "internal", name: { fa: "پلتفرم", en: "Platform" }, icon: Server },
    log: { kind: "internal", name: { fa: "لاگ", en: "Log" }, icon: FileText },
    smtp: { kind: "email", name: { fa: "SMTP", en: "SMTP" }, icon: Mail },
};

/** What `<ProviderLogo>` paints for a code: the brand logo, an internal icon, or a monogram tile. */
export type ResolvedProviderLogo =
    | { type: "image"; src: string; name: ProviderName }
    | { type: "icon"; icon: LucideIcon; name: ProviderName }
    | { type: "monogram"; letter: string };

/** First visible character, upper-cased (Latin) — `"?"` when there is nothing to show. */
export function monogramLetter(text: string | null | undefined): string {
    const first = Array.from((text ?? "").trim())[0];
    return first === undefined ? "?" : first.toLocaleUpperCase("en");
}

/**
 * Resolves a provider code to what its tile shows. Unknown codes fall back to a monogram of
 * `fallbackName` (the label the screen already shows) or the code itself.
 */
export function resolveProviderLogo(code: string | null | undefined, fallbackName?: string): ResolvedProviderLogo {
    const entry = code ? providerLogos[code.toLowerCase()] : undefined;
    if (entry === undefined) return { type: "monogram", letter: monogramLetter(fallbackName || code) };
    if ("src" in entry) return { type: "image", src: entry.src, name: entry.name };
    return { type: "icon", icon: entry.icon, name: entry.name };
}

/** The provider's brand name in `locale`, or `null` for a code the registry does not know. */
export function providerName(code: string | null | undefined, locale: string): string | null {
    const entry = code ? providerLogos[code.toLowerCase()] : undefined;
    if (entry === undefined) return null;
    return locale === "fa" ? entry.name.fa : entry.name.en;
}
