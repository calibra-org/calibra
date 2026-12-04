import { getTranslations } from "next-intl/server";

import { Pause } from "#/icons";

import { AdminSidebar } from "./admin-sidebar";
import { AdminTopbar } from "./admin-topbar";
import { Dashboard } from "./dashboard";
import { HeroFinalHook } from "./final-hook";
import { OrderPreview } from "./order-preview";
import { NewOrderToast } from "./toast";

/**
 * Whether the `?hero=final` screenshot hook may mount: always in development, and in a production
 * build only when CI's visual run asks for it. A real deploy never ships it.
 */
const HERO_TEST_HOOK = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_HERO_TEST_HOOK === "1";

/**
 * The hero's product shot (PLAN §3.2, craft §3.1–§3.3): the «دانه و دم» admin dashboard, live DOM at
 * the admin's true size inside a 1200×720 bezel, lit by the floor light and the parked shine, its
 * bottom 160px dissolving into the page.
 *
 * The frame is decoration: `aria-hidden` and `inert` (nothing inside is focusable or announced), with
 * a one-sentence Persian summary for screen readers beside it. `data-hero` is the state root the
 * director (P3) drives through `data-step`; with no step the server render is the calm "before"
 * dashboard, which is also the no-JS view. `data-admin-mock` scopes the admin's 13px type.
 *
 * Under the frame: the caption at the start and the pause / replay control at the end (outside the
 * inert frame). Until P3 hydrates it the control renders disabled; under reduced motion or Save-Data
 * (the final state with no director) it hides. Its accessible name starts with the visible label
 * («توقف انیمیشن پنل نمونه», WCAG 2.5.3) and carries the state itself as the label changes (توقف /
 * ادامه / پخش دوباره), so there is no `aria-pressed`: "توقف, pressed" would announce the opposite.
 */
export async function HeroFrame() {
    const t = await getTranslations("hero");
    return (
        <figure className="mt-14 max-lg:mt-12 max-md:mt-8">
            <div className="mk-hero-stage">
                <div className="mk-hero-floor" aria-hidden="true" />
                <div className="mk-hero-dissolve">
                    <div className="mk-hero-frame" data-hero="" data-admin-mock="" aria-hidden="true" inert>
                        <div className="mk-hero-app">
                            <AdminSidebar />
                            <div className="hx-main flex min-h-0 min-w-0 flex-1 flex-col">
                                <AdminTopbar />
                                <Dashboard />
                            </div>
                            <NewOrderToast />
                            <div data-beat="s4" className="hx-scrim absolute inset-0 z-10 bg-overlay max-md:hidden" />
                            <OrderPreview />
                        </div>
                        <span className="mk-hero-shine" />
                    </div>
                </div>
            </div>
            <figcaption className="mk-hero-caption mt-4 flex items-center justify-between gap-4">
                <span className="text-mk-caption text-faint">{t("caption")}</span>
                <button
                    type="button"
                    disabled
                    data-hero-control=""
                    aria-label={`${t("control.pause")} ${t("control.label")}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-mk-caption text-muted-foreground disabled:opacity-60"
                >
                    <Pause className="size-3.5" aria-hidden="true" />
                    {t("control.pause")}
                </button>
            </figcaption>
            <p className="sr-only">{t("srStory")}</p>
            {HERO_TEST_HOOK ? <HeroFinalHook /> : null}
        </figure>
    );
}
