import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { LogoSlot } from "#/components/brand/logo-slot";
import { titleLines } from "#/components/hero/hero";
import { AdminSidebar } from "#/hero/admin-sidebar";
import { AdminTopbar } from "#/hero/admin-topbar";
import { Dashboard } from "#/hero/dashboard";
import { type MarketingLocale, routing } from "#/lib/i18n/routing";

/** Never indexed, and never built into production (the page 404s there). */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "meta" });
    return { title: t("ogPreviewTitle"), robots: { index: false, follow: false } };
}

/**
 * The hero frame's natural size and the zoom it is drawn at on the card (`zoom`, not `scale()`: the
 * admin lays out at the smaller size, so its 13px Persian shapes and hints crisply). Inline styles, not
 * utilities: this page never ships, and a utility written only here would still land in the
 * production stylesheet.
 */
const FRAME = { width: 1440, height: 720, scale: 0.8 } as const;

/**
 * The card's geometry. WhatsApp's compact preview and Instagram DM's thumbnail crop the centre
 * 630×630 square (x 285–915), so the logo and the whole H1 sit inside it: the text block starts
 * 300px in from the right edge and the H1 is small enough that its longer line ends before x 285.
 * The frame starts 72px in and is wider than the card at 80%, so the dashboard runs off the left
 * and bottom edges; `fade` dissolves its last rows into the canvas so the edge never lands on a
 * half-cut table header.
 */
const CARD = { textInset: 300, titleSize: 52, frameInset: 72, frameTop: 316, fade: 110 } as const;

/**
 * The share card's layout (PLAN P6.4), 1200×630, for `scripts/render-og.mjs` to screenshot as
 * `public/og/home.png`. A real browser lays it out, so Persian shapes and orders correctly (Satori
 * cannot, analysis 09 §6.3).
 *
 * The owner's R4 background is not delivered (PLAN §6 #4), so the card is DOM only: the page canvas
 * with the hero's floor light, the logo slot and the H1 in Estedad at the start (right), and the
 * hero's «دانه و دم» dashboard at 80% rising from the bottom edge and running off the left one, its
 * sidebar, top bar and KPI row in view and its lower rows fading out. When R4 lands it goes under the floor light as the card's background image.
 *
 * Development only: `notFound()` in a production build, so the route exists only on `next dev`.
 * It sits above the site header (`fixed`, the modal layer) rather than leaving the layout, so the
 * route table and the layout stay as they are.
 */
export default async function OgPreviewPage({ params }: { params: Promise<{ locale: MarketingLocale }> }) {
    if (process.env.NODE_ENV === "production") notFound();
    const { locale } = await params;
    setRequestLocale(locale);
    const hero = await getTranslations("hero");
    const lines = titleLines(hero("title"));

    return (
        <main id="main">
            <div
                data-og-card=""
                className="overflow-hidden bg-background"
                style={{ position: "fixed", top: 0, insetInlineStart: 0, zIndex: "var(--z-modal)", width: 1200, height: 630 }}
            >
                <div
                    aria-hidden="true"
                    className="absolute"
                    style={{ left: -260, top: -330, width: 900, height: 620, background: "var(--mk-hero-floor)" }}
                />
                <div
                    aria-hidden="true"
                    className="absolute inset-0"
                    style={{ background: "radial-gradient(36% 50% at 92% 8%, hsl(var(--gray-4) / 0.7), transparent 70%)" }}
                />
                <div
                    aria-hidden="true"
                    className="absolute"
                    style={{ insetInline: "-10% 30%", top: 160, bottom: -260, background: "var(--mk-hero-floor)" }}
                />
                <div className="absolute flex flex-col items-start" style={{ insetInlineStart: CARD.textInset, top: 52 }}>
                    <div style={{ zoom: 1.5 }}>
                        <LogoSlot />
                    </div>
                    <h1
                        className="grid font-display font-semibold text-foreground-heading"
                        style={{ marginTop: 36, fontSize: CARD.titleSize, lineHeight: 1.28 }}
                    >
                        {lines.map((line) => (
                            <span key={line}>{line}</span>
                        ))}
                    </h1>
                </div>
                <div
                    aria-hidden="true"
                    className="absolute"
                    style={{
                        insetInlineStart: CARD.frameInset,
                        top: CARD.frameTop,
                        maskImage: `linear-gradient(to bottom, #000 ${630 - CARD.frameTop - CARD.fade}px, transparent ${630 - CARD.frameTop}px)`,
                    }}
                >
                    <div style={{ width: FRAME.width, height: FRAME.height, zoom: FRAME.scale }}>
                        <div className="mk-hero-frame" data-hero="" data-admin-mock="" inert>
                            <div className="mk-hero-app">
                                <AdminSidebar />
                                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                                    <AdminTopbar />
                                    <Dashboard />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    );
}
