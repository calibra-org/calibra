import type { Locale } from "@raayti/shared/i18n";
import { absoluteTitle, titleTemplate } from "@raayti/shared/tab";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { getImpersonation, getSession, requireMembership } from "#/lib/auth";
import { tokenForShop } from "#/lib/session-cookies";

const UNAVAILABLE = { suspended: "shopSuspended", archived: "shopArchived", maintenance: "shopMaintenance" } as const;

/** How long a shop's name is remembered for its tabs, and for how many sign-ins at once. */
const NAME_TTL_MS = 60_000;
const NAMES_MAX = 2_000;

/**
 * Next resolves this layout's metadata on every navigation inside the shop, though the layout itself
 * renders once, so without a memory each click would read the membership again only to name the tab.
 * Keyed by the caller's own token as well as the shop: a shop's name is never told to someone the
 * API has not just let in.
 */
const names = new Map<string, { name: string; until: number }>();

async function shopName(locale: string, shop: string): Promise<{ name: string } | { unavailable: keyof typeof UNAVAILABLE }> {
    const bearer = tokenForShop(await getSession(), await getImpersonation(), shop);
    const key = bearer === null ? null : `${shop}:${bearer.token}`;
    const known = key === null ? undefined : names.get(key);
    if (known !== undefined && known.until > Date.now()) return known;

    const access = await requireMembership(locale, shop);
    if (access.kind === "unavailable") return { unavailable: access.reason };
    const { name } = access.membership.shop;
    if (key !== null) {
        names.delete(key);
        if (names.size >= NAMES_MAX) names.delete(names.keys().next().value ?? "");
        names.set(key, { name, until: Date.now() + NAME_TTL_MS });
    }
    return { name };
}

function isNotFound(error: unknown): boolean {
    const digest = (error as { digest?: unknown } | null)?.digest;
    return typeof digest === "string" && digest.startsWith("NEXT_HTTP_ERROR_FALLBACK;404");
}

/**
 * The tab of every page in a shop: the page, then the shop's name, so two shops open side by side
 * are told apart. In a support session the name says so. A shop that is closed, or that is not this
 * person's, has a title without a page (a template with no `%s`), because the page is not shown.
 */
export async function shopTabMetadata(locale: Locale, shop: string): Promise<Metadata> {
    const t = await getTranslations({ locale, namespace: "Tab" });
    const only = (title: string): Metadata => {
        const whole = absoluteTitle(locale, title, t("brand"));
        return { title: { default: whole, template: whole } };
    };
    try {
        const found = await shopName(locale, shop);
        if ("unavailable" in found) return only(t(`page.${UNAVAILABLE[found.unavailable]}`));
        const impersonation = await getImpersonation();
        const supported = tokenForShop(await getSession(), impersonation, shop)?.impersonating === true;
        const owner = supported ? t("supportOwner", { shop: found.name }) : found.name;
        return { title: { default: owner, template: titleTemplate(owner, locale) } };
    } catch (error) {
        /** The layout itself answers (a redirect to sign-in, the error page); only a refusal has its own words. */
        return isNotFound(error) ? only(t("page.shopNotFound")) : {};
    }
}
