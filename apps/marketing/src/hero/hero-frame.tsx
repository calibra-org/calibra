import { getTranslations } from "next-intl/server";

import { AdminSidebar } from "./admin-sidebar";
import { AdminTopbar } from "./admin-topbar";
import { Dashboard } from "./dashboard";
import { HeroFinalHook } from "./final-hook";
import { HeroControl } from "./hero-control";
import { HeroNav } from "./hero-nav";
import { OrderPreview } from "./order-preview";
import { NewOrderToast } from "./toast";

/**
 * Whether the `?hero=final` screenshot hook may mount: always in development, and in a production
 * build only when CI's visual run asks for it. A real deploy never ships it.
 */
const HERO_TEST_HOOK = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_HERO_TEST_HOOK === "1";

/**
 * The hero's product shot (PLAN §3.2, craft §3.1–§3.3): the «ولتا» admin, live DOM at the admin's
 * true size inside a bezel about 120% of the column wide (up to 1613 × 820), lit by the floor light and the
 * parked shine, its bottom 160px dissolving into the page.
 *
 * The frame is interactive: its sidebar is a real `nav` of buttons that opens every top-level admin
 * page in place (`hero-nav.tsx`; each page but the dashboard is its own lazy chunk). The views are
 * pictures, `aria-hidden` and free of focusable elements, with a one-sentence Persian summary for
 * screen readers beside the frame; the frame is a labelled group, so the nav is announced as the demo
 * admin's. `data-hero` is the state root the director (`director.ts`) drives through `data-step`;
 * with no step the server render is the calm "before" dashboard, which is also the no-JS view.
 * `data-admin-mock` scopes the admin's 13px type.
 *
 * Under the frame: the caption at the start and the pause / resume / replay control at the end
 * (`hero-control.tsx`), which loads the director at idle time. Under reduced motion or Save-Data (the
 * final state with no director) the control hides. Opening a page stops the story; replay brings the
 * dashboard back and plays it again.
 */
export async function HeroFrame() {
    const t = await getTranslations("hero");
    return (
        <figure className="mt-14 max-lg:mt-12 max-md:mt-8">
            <div className="mk-hero-stage">
                <div className="mk-hero-floor" aria-hidden="true" />
                <div className="mk-hero-dissolve">
                    <div className="mk-hero-frame" data-hero="" data-admin-mock="">
                        <div className="mk-hero-app">
                            <AdminSidebar navLabel={t("frameLabel")} />
                            <div className="hx-main flex min-h-0 min-w-0 flex-1 flex-col" aria-hidden="true">
                                <AdminTopbar />
                                <Dashboard />
                                <HeroNav />
                            </div>
                            <div className="contents" aria-hidden="true">
                                <NewOrderToast />
                                <div data-beat="s4" className="hx-scrim absolute inset-0 z-10 bg-overlay max-md:hidden" />
                                <OrderPreview />
                            </div>
                        </div>
                        <span className="mk-hero-shine" />
                    </div>
                </div>
            </div>
            <figcaption className="mk-hero-caption mt-4 flex items-center justify-between gap-4">
                <span className="text-balance text-mk-caption text-faint">{t("caption")}</span>
                <HeroControl
                    labels={{
                        label: t("control.label"),
                        pause: t("control.pause"),
                        resume: t("control.resume"),
                        replay: t("control.replay"),
                    }}
                />
            </figcaption>
            <p className="sr-only">{t("srStory")}</p>
            {HERO_TEST_HOOK ? <HeroFinalHook /> : null}
        </figure>
    );
}
