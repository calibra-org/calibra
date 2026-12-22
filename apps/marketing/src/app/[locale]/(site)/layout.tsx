import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { SiteChrome } from "#/components/layout/site-chrome";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/** Every page of the site but the sign-up: header, footer and, while signup is closed, the lead dialog. */
export default async function SiteLayout({ children, params }: LayoutProps) {
    setRequestLocale((await params).locale);
    return <SiteChrome>{children}</SiteChrome>;
}
