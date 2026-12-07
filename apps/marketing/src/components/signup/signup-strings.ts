import { getTranslations } from "next-intl/server";

import { routes } from "#/lib/routes";
import { SIGNUP_ERROR_CODES, SLUG_REASONS } from "#/lib/signup/flow";

import type { SignupStrings } from "./signup-flow";

/**
 * The signup island's strings, read on the server and handed over as props (there is no
 * `NextIntlClientProvider`). Templates with an argument (`{n}`, `{wait}`, `{masked}`) come raw; the
 * island fills them.
 */
export async function signupStrings(): Promise<SignupStrings> {
    const t = await getTranslations("signup");
    const raw = (key: string) => t.raw(key) as string;
    return {
        stepOf: raw("stepOf"),
        phone: {
            title: t("phone.title"),
            lede: t("phone.lede"),
            label: t("phone.label"),
            placeholder: t("phone.placeholder"),
            hint: t("phone.hint"),
            termsLink: t("phone.termsLink"),
            termsJoin: t("phone.termsJoin"),
            privacyLink: t("phone.privacyLink"),
            termsAfter: t("phone.termsAfter"),
            newTab: t("phone.newTab"),
            honeypot: t("phone.honeypot"),
            submit: t("phone.submit"),
            sending: t("phone.sending"),
        },
        code: {
            title: t("code.title"),
            lede: raw("code.lede"),
            label: t("code.label"),
            edit: t("code.edit"),
            submit: t("code.submit"),
            sending: t("code.sending"),
            resend: t("code.resend"),
            resendIn: raw("code.resendIn"),
            resendReady: t("code.resendReady"),
            expiry: t("code.expiry"),
            expired: t("code.expired"),
            sent: t("code.sent"),
        },
        existing: {
            title: t("existing.title"),
            lede: t("existing.lede"),
            enter: raw("existing.enter"),
            account: t("existing.account"),
            create: t("existing.create"),
        },
        shop: {
            title: t("shop.title"),
            lede: t("shop.lede"),
            nameLabel: t("shop.nameLabel"),
            namePlaceholder: t("shop.namePlaceholder"),
            slugLabel: t("shop.slugLabel"),
            slugPlaceholder: t("shop.slugPlaceholder"),
            slugHint: t("shop.slugHint"),
            preview: raw("shop.preview"),
            checking: t("shop.checking"),
            available: t("shop.available"),
            suggestions: t("shop.suggestions"),
            useSuggestion: raw("shop.useSuggestion"),
            submit: t("shop.submit"),
            sending: t("shop.sending"),
            reasons: Object.fromEntries(
                SLUG_REASONS.map((reason) => [reason, t(`shop.reasons.${reason}`)]),
            ) as SignupStrings["shop"]["reasons"],
        },
        building: {
            title: t("building.title"),
            lede: t("building.lede"),
            cropLabel: t("building.cropLabel"),
            manual: t("building.manual"),
        },
        ready: { title: t("ready.title"), lede: t("ready.lede"), login: t("ready.login") },
        paused: { title: t("paused.title"), lede: t("paused.lede"), cta: t("paused.cta") },
        restart: t("restart"),
        contact: t("contact"),
        wait: { seconds: raw("wait.seconds"), minutes: raw("wait.minutes"), hours: raw("wait.hours"), soon: t("wait.soon") },
        errors: Object.fromEntries(SIGNUP_ERROR_CODES.map((code) => [code, raw(`errors.${code}`)])) as SignupStrings["errors"],
        termsHref: routes.terms.generate(),
        privacyHref: routes.privacy.generate(),
        leadHref: routes.start.generate(),
    };
}
