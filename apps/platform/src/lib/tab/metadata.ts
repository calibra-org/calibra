import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import type messages from "../../../messages/fa.json";

/** A page's name in the browser tab: a key of the `Tab.page` messages. */
export type TabPage = keyof typeof messages.Tab.page;

/**
 * A page's `generateMetadata`: `export const generateMetadata = tabMetadata("billing");`. It names the
 * page; the record's own name comes from the view (`useTabTitle`), since metadata is cached with the
 * route. The root layout's template adds «کنسول». `titles.test.ts` fails when a page has no title.
 */
export function tabMetadata(page: TabPage) {
    return async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => {
        const t = await getTranslations({ locale: (await params).locale, namespace: "Tab.page" });
        return { title: t(page) };
    };
}
