import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * The sign-up has no header and no footer: one question per screen, and the only ways off it are its
 * own (`signup-flow.tsx` draws the logo).
 */
export default async function FlowLayout({ children, params }: LayoutProps) {
    setRequestLocale((await params).locale);
    return children;
}
