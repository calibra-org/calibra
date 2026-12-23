import { getTranslations } from "next-intl/server";

import { routes } from "#/lib/routes";
import { SIGNUP_ERROR_CODES, SLUG_REASONS } from "#/lib/signup/flow";

import type { SignupStrings } from "./signup-types";

/**
 * The signup island's strings, read on the server and handed over as props (there is no
 * `NextIntlClientProvider`). Templates with an argument (`{n}`, `{wait}`, `{masked}`, `{name}`, `{slug}`) come raw; the
 * island fills them.
 */
export async function signupStrings(): Promise<SignupStrings> {
    const t = await getTranslations("signup");
    const raw = (key: string) => t.raw(key) as string;
    return {
        phone: {
            title: t("phone.title"),
            lede: t("phone.lede"),
            label: t("phone.label"),
            placeholder: t("phone.placeholder"),
            hint: t("phone.hint"),
            termsBefore: t("phone.termsBefore"),
            termsLink: t("phone.termsLink"),
            termsJoin: t("phone.termsJoin"),
            privacyLink: t("phone.privacyLink"),
            termsAfter: t("phone.termsAfter"),
            newTab: t("phone.newTab"),
            honeypot: t("phone.honeypot"),
            submit: t("phone.submit"),
            sending: t("phone.sending"),
            haveShop: t("phone.haveShop"),
            signIn: t("phone.signIn"),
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
            expired: t("code.expired"),
            sent: t("code.sent"),
        },
        existing: {
            title: t("existing.title"),
            lede: t("existing.lede"),
            enter: t("existing.enter"),
            entering: t("existing.entering"),
            account: t("existing.account"),
            create: t("existing.create"),
            other: t("existing.other"),
        },
        kind: {
            title: t("kind.title"),
            lede: t("kind.lede"),
            group: t("kind.group"),
            next: t("kind.next"),
            first: t("kind.first"),
            skip: t("kind.skip"),
        },
        shop: {
            title: t("shop.title"),
            lede: t("shop.lede"),
            kindChosen: t("shop.kindChosen"),
            kindSkipped: t("shop.kindSkipped"),
            changeKind: t("shop.changeKind"),
            chooseKind: t("shop.chooseKind"),
            nameLabel: t("shop.nameLabel"),
            namePlaceholder: t("shop.namePlaceholder"),
            slugLabel: t("shop.slugLabel"),
            slugPlaceholder: t("shop.slugPlaceholder"),
            slugHint: t("shop.slugHint"),
            domain: {
                open: t("shop.domain.open"),
                title: t("shop.domain.title"),
                lede: t("shop.domain.lede"),
                example: t("shop.domain.example"),
                ask: { title: t("shop.domain.steps.ask.title"), body: t("shop.domain.steps.ask.body") },
                record: { title: raw("shop.domain.steps.record.title"), body: t("shop.domain.steps.record.body") },
                secure: { title: t("shop.domain.steps.secure.title"), body: raw("shop.domain.steps.secure.body") },
                close: t("shop.domain.close"),
            },
            checking: t("shop.checking"),
            available: t("shop.available"),
            adjusted: t("shop.adjusted"),
            suggestions: t("shop.suggestions"),
            useSuggestion: raw("shop.useSuggestion"),
            samples: t("shop.samples"),
            samplesHint: t("shop.samplesHint"),
            submit: t("shop.submit"),
            sending: t("shop.sending"),
            reasons: Object.fromEntries(
                SLUG_REASONS.map((reason) => [reason, t(`shop.reasons.${reason}`)]),
            ) as SignupStrings["shop"]["reasons"],
        },
        building: {
            title: t("building.title"),
            lede: t("building.lede"),
            ledeSamples: t("building.ledeSamples"),
            manual: t("building.manual"),
        },
        entering: {
            title: t("entering.title"),
            lede: raw("entering.lede"),
        },
        ready: {
            title: t("ready.title"),
            lede: t("ready.lede"),
            login: t("ready.login"),
        },
        paused: {
            title: t("paused.title"),
            lede: t("paused.lede"),
            cta: t("paused.cta"),
        },
        preview: {
            label: t("preview.label"),
            name: t("preview.name"),
        },
        wait: { seconds: raw("wait.seconds"), minutes: raw("wait.minutes"), hours: raw("wait.hours"), soon: t("wait.soon") },
        errors: Object.fromEntries(SIGNUP_ERROR_CODES.map((code) => [code, raw(`errors.${code}`)])) as SignupStrings["errors"],
        termsHref: routes.terms.generate(),
        privacyHref: routes.privacy.generate(),
    };
}
