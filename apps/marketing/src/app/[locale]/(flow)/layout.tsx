import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { SiteChrome } from "#/components/layout/site-chrome";
import { signupOpen } from "#/lib/site";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * The sign-up has no header and no footer: one question per screen, and the only ways off it are its
 * own (`signup-flow.tsx` draws the logo). While signup is closed the route is a 404, which is a page
 * of the site like any other.
 */
export default async function FlowLayout({ children, params }: LayoutProps) {
    setRequestLocale((await params).locale);
    return signupOpen ? children : <SiteChrome>{children}</SiteChrome>;
}
