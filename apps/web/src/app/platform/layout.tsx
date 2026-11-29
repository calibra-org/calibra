import type { Metadata } from "next";
import type { ReactNode } from "react";

import { fontVariables } from "#/lib/fonts";

import "../../styles/globals.css";

export const metadata: Metadata = {
    title: "Calibra",
    robots: { index: false, follow: false },
};

/**
 * Shell for hosts that resolve to no active shop. There is no tenant (so no branding) and no locale
 * route here, so the pages speak Persian first with an English line beneath.
 */
export default function PlatformLayout({ children }: { children: ReactNode }) {
    return (
        <html lang="fa" dir="rtl" data-theme="system" className={fontVariables}>
            <body className="grid min-h-dvh place-items-center bg-background p-6 font-sans antialiased">{children}</body>
        </html>
    );
}
