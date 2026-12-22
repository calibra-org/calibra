import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import type messages from "../../../messages/fa.json";

/** A page's name in the browser tab: a key of the `Tab.page` messages. */
export type TabPage = keyof typeof messages.Tab.page;

interface PageProps {
    params: Promise<{ locale: string }>;
}

/** The tab's words for `page`; the layout's template adds whose page it is (the shop, or Raayti). */
export async function tabMetadataFor(locale: string, page: TabPage, extra: Omit<Metadata, "title"> = {}): Promise<Metadata> {
    const t = await getTranslations({ locale: locale as Locale, namespace: "Tab.page" });
    return { ...extra, title: t(page) };
}

/**
 * A page's `generateMetadata`:
 *
 * ```tsx
 * export const generateMetadata = tabMetadata("orders");
 * ```
 *
 * It names the page, never its record: metadata is cached with the route for minutes, so a name or a
 * status here would go stale. The view adds those with `useTabTitle` once its data is there.
 * `titles.test.ts` fails when a page has no title.
 */
export function tabMetadata(page: TabPage, extra?: Omit<Metadata, "title">) {
    return async ({ params }: PageProps): Promise<Metadata> => tabMetadataFor((await params).locale, page, extra);
}
