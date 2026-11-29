import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
    title: "Storefront",
    robots: { index: false, follow: false },
};

/** Placeholder root layout — the storefront is intentionally empty until it is rebuilt. */
export default function RootLayout({ children }: { children: ReactNode }) {
    return (
        <html lang="fa" dir="rtl">
            <body className="antialiased">{children}</body>
        </html>
    );
}
