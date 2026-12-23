import type { ReactNode } from "react";

import { Footer } from "#/components/footer/footer";
import { Header } from "#/components/header/header";

import { SkipLink } from "./skip-link";

/**
 * What surrounds a page of the site.
 *
 * Landmarks, in order: the skip link «رفتن به محتوای اصلی», `header` (with `nav[aria-label="اصلی"]`),
 * the page's own `main#main`, `footer`. Every page renders its `<main id="main">`.
 */
export function SiteChrome({ children }: { children: ReactNode }) {
    return (
        <>
            <SkipLink />
            <Header />
            {children}
            <Footer />
        </>
    );
}
