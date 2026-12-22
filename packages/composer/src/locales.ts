import type { TextLocale } from "./core/types";

/**
 * THE switch for multi-language shops: the languages shoppers can open a shop in, main one first.
 * Persian only for now, by the owner's decision (Dec 2026): no shop is served in English.
 *
 * Everything that offers, links to or checks another language reads this list: the storefront's
 * routing (`/en/…` is a 404), its language switch, hreflang and sitemap, the designer's language
 * toggle and translations view, the publish checks, and the links in messages. The English copy, the
 * per-language storage and the translations view all stay, so adding `"en"` here turns it back on.
 *
 * What a text can STORE is a different question (`TEXT_LOCALES`): stored English is kept, unseen.
 * Dependency-free on purpose (`@raayti/composer/locales`): the storefront's router and the admin load it.
 */
export const SHOP_LOCALES: readonly TextLocale[] = ["fa"];

/** Whether shoppers can choose between languages at all. */
export const SHOP_IS_MULTILINGUAL: boolean = SHOP_LOCALES.length > 1;

/** The language to serve someone who asked for `locale`: theirs when the shop has it, else the main one. */
export function shopLocale(locale: string | null | undefined): TextLocale {
    return SHOP_LOCALES.find((served) => served === locale) ?? SHOP_LOCALES[0]!;
}

/** The storefront path prefix for `locale` (`"/en"`), `""` for the main language or one the shop does not serve. */
export function shopPathPrefix(locale: string | null | undefined): string {
    const served = shopLocale(locale);
    return served === SHOP_LOCALES[0] ? "" : `/${served}`;
}
