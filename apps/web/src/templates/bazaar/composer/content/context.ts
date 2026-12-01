import type { LocalizedText } from "@calibra/composer";

import type { PageContext, SectionRenderer } from "#/composer/runtime/types";

import type { BusinessAddressValue, SiteContact } from "../../lib/content-page";
import type { HomeShell } from "../home/context";

/**
 * A content page's shared payload for its sections: the shell every home section reads (brand,
 * category tree; reused sections render unchanged) plus the page itself: its title (a heading's
 * fallback), when it was published ("last updated"), the language its content is shown in, and the
 * contact details the `contact_details` section lays out (the footer's blocks + General settings).
 */
export interface ContentShell extends HomeShell {
    page: {
        title: LocalizedText;
        publishedAt: string | null;
        /** `fa` on an English URL of a page that has no English. */
        contentLocale: "fa" | "en";
        businessAddress: BusinessAddressValue | null;
        site: SiteContact;
    };
}

export type ContentContext = PageContext<ContentShell>;

export type ContentRenderer<Data = unknown> = SectionRenderer<Record<string, unknown>, ContentShell, Data>;
