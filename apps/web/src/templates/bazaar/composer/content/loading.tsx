import type { SectionLoading } from "#/composer/runtime/render-zone";

import { addressLines } from "../../lib/content-page";
import { HOME_LOADING } from "../home/loading";

import type { ContentContext, ContentShell } from "./context";
import { ContactDetails } from "./sections";

/** Whether the address names its province by code: the one thing a contact section has to look up. */
function needsRegion(settings: Record<string, unknown>, { shell, locale }: ContentContext): boolean {
    if (settings.show_address === false) return false;
    let asked = false;
    addressLines(shell.page.businessAddress, locale, () => {
        asked = true;
        return null;
    });
    return asked;
}

/**
 * How a content page's sections look while their data is on the way. The page itself (heading, texts,
 * questions, stories, badges) waits for nothing once it is read, so only what loads more has an
 * entry: the product rails and banners share the home's placeholders, and the contact details show
 * at once, the province's name joining its own line when it needs one.
 */
export const CONTENT_LOADING: Readonly<Record<string, SectionLoading<ContentShell>>> = {
    ...HOME_LOADING,
    "bazaar.contact_details": {
        waits: (settings, context) => needsRegion(settings, context as ContentContext),
        Skeleton: ({ section, settings, context }) => (
            <ContactDetails section={section} settings={settings} context={context} regions={[]} />
        ),
    },
};
