import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { Footer } from "#/components/footer/footer";
import { Header } from "#/components/header/header";
import { LeadDialog } from "#/components/lead/lead-dialog";
import { leadStrings } from "#/components/lead/lead-strings";

import { SkipLink } from "./skip-link";

/**
 * What surrounds a page of the site.
 *
 * Landmarks, in order: the skip link «رفتن به محتوای اصلی», `header` (with `nav[aria-label="اصلی"]`),
 * the page's own `main#main`, `footer`. Every page renders its `<main id="main">`.
 *
 * After the footer, the closed lead dialog (`lead-dialog.tsx`): every page's «شروع رایگان» opens it
 * once the island hydrates, and links to the home page's inline form until then. With
 * `NEXT_PUBLIC_SIGNUP_OPEN=true` the CTAs go to `/signup` and no dialog is mounted. The flag is read
 * straight from `process.env` here, not through `#/lib/site`, so the build folds the branch and the
 * dialog's island leaves every page's first-load JavaScript (PLAN P9 ACCEPTANCE).
 */
export async function SiteChrome({ children }: { children: ReactNode }) {
    const lead = await getTranslations("lead");
    return (
        <>
            <SkipLink />
            <Header />
            {children}
            <Footer />
            {process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true" ? null : (
                <LeadDialog
                    strings={await leadStrings()}
                    title={lead("title")}
                    intro={lead("intro")}
                    closeLabel={lead("close")}
                />
            )}
        </>
    );
}
