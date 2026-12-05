import { getTranslations } from "next-intl/server";

import { StartLink } from "#/components/cta/start-link";
import { Container } from "#/components/layout/container";
import { LeadForm } from "#/components/lead/lead-form";
import { leadStrings } from "#/components/lead/lead-strings";
import { AdminSidebar } from "#/hero/admin-sidebar";
import { AdminTopbar } from "#/hero/admin-topbar";
import { EmptyDashboard } from "#/hero/empty-dashboard";
import { anchors } from "#/lib/anchors";
import { signupOpen } from "#/lib/site";

/**
 * The closing band (PLAN §3.1 row 13, Demo §12: "your dashboard, empty"): the page's only centred
 * heading, «نوبت فروشگاه شماست.», at display-1, the phase line, then the hero's admin again, cropped
 * to 960×410 and on day one: the brand cell reads «فروشگاه شما», every KPI is «۰», and
 * «سفارش‌های اخیر» waits with «اولین سفارشتان همین‌جا ثبت می‌شود». The ring closes on the screen the
 * visitor will get. Under it, the lead form at `#start` (phase 1), the target of every «شروع رایگان»
 * without JavaScript; from P9 the «شروع رایگان» button instead.
 *
 * The crop is the hero's components (`variant="empty"`), static, `inert` and hidden from assistive
 * technology like every mock; its frame and fades are `.mk-final-*` in `styles/page-end.css`. 1024 and up it
 * sits centred; below that it takes the column's width with two KPI tiles, and under 768 restyles
 * to the phone frame, never `scale()`.
 *
 * Rhythm (§3.3a): `margin-block` 224 / 160 / 96; H2 → sub 20, sub → crop 56 (the crop's
 * `mt-6` plus its 32px block-start padding; 40 = 16 + 24 under 768), crop → form 32.
 */
export async function FinalCta() {
    const t = await getTranslations("final");
    return (
        <section aria-labelledby="final-title" className="mk-deferred my-56 max-lg:my-40 max-md:my-24 [--mk-cis:1100px]">
            <Container className="flex flex-col items-center text-center">
                <h2 id="final-title" className="max-w-[16em] font-display text-mk-display-1 text-foreground-heading">
                    {t("title")}
                </h2>
                <p className="mt-5 max-w-[36rem] text-balance text-mk-lede text-muted-foreground">
                    {signupOpen ? t("subTrial") : t("subLead")}
                </p>

                <div className="mk-final-crop mt-6 max-md:mt-4" aria-hidden="true" inert data-admin-mock="">
                    <div className="mk-final-frame">
                        <div className="mk-final-app">
                            <AdminSidebar variant="empty" shopName={t("shopName")} />
                            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                                <AdminTopbar variant="empty" shopName={t("shopName")} />
                                <EmptyDashboard
                                    emptyOrders={t("emptyOrders")}
                                    feet={{
                                        orders: t("kpiFoot.orders"),
                                        revenue: t("kpiFoot.revenue"),
                                        shipment: t("kpiFoot.shipment"),
                                        customers: t("kpiFoot.customers"),
                                    }}
                                />
                            </div>
                        </div>
                    </div>
                </div>
                <p className="sr-only">{t("cropLabel")}</p>

                {process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true" ? (
                    <div className="mt-8">
                        <StartLink from="final" />
                    </div>
                ) : (
                    <div
                        id={anchors.start}
                        className="mt-8 w-full max-w-[40rem] scroll-mt-[calc(var(--mk-header-h)+48px)] rounded-xl border border-border bg-card p-8 text-start max-md:p-5"
                    >
                        <LeadForm strings={await leadStrings()} from="final" idPrefix="lead" wide />
                    </div>
                )}
            </Container>
        </section>
    );
}
