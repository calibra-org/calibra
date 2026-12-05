import { getTranslations } from "next-intl/server";

import { support } from "#/content/support";
import { routes } from "#/lib/routes";

import type { LeadStrings } from "./lead-form";

/**
 * The lead form's strings, read on the server and handed to the island as props (there is no
 * `NextIntlClientProvider`). The Bale nudge is included only when the owner has published a Bale
 * handle (PLAN §3.1 «lead»).
 */
export async function leadStrings(): Promise<LeadStrings> {
    const t = await getTranslations("lead");
    return {
        phone: t("phone"),
        phonePlaceholder: t("phonePlaceholder"),
        shop: t("shop"),
        shopPlaceholder: t("shopPlaceholder"),
        optional: t("optional"),
        consent: t("consent"),
        privacy: t("privacy"),
        privacyHref: routes.privacy.generate(),
        submit: t("submit"),
        sending: t("sending"),
        honeypot: t("honeypot"),
        successTitle: t("successTitle"),
        success: t.raw("success") as string,
        successNoNumber: t("successNoNumber"),
        successBale: support.bale ? t("successBale") : undefined,
        again: t("again"),
        againHref: routes.start.generate(),
        invalid: t("invalid"),
        unavailable: t("unavailable"),
    };
}
