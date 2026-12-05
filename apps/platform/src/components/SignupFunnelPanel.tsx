"use client";

import { useLocale, useTranslations } from "next-intl";

import { Panel } from "#/components/Panel";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { OverviewSignup } from "#/lib/types";

const STEPS = ["otp_sent", "verified", "created", "first_login", "first_product"] as const;

const MODE_TONE: Record<OverviewSignup["mode"], PillTone> = { closed: "neutral", review: "warning", open: "success" };

/** Share of the first step, rounded; `null` when nobody started. */
function share(value: number, base: number): number | null {
    return base > 0 ? Math.round((value / base) * 100) : null;
}

/**
 * Self-serve signup on the console home (PLAN 8.7, design 05 §5): the mode the api runs with, new
 * self-serve shops in 24 h / 7 d, the review queue (linked to the fleet's review tab) and the funnel
 * over the window: phones sent a code → verified → shops created → owner signed in → first product.
 * Each step's bar is its share of the first step, so the drop-off reads at a glance.
 */
export function SignupFunnelPanel({ signup }: { signup: OverviewSignup }) {
    const t = useTranslations("Signup");
    const locale = useLocale();
    const base = signup.funnel.otp_sent;

    return (
        <Panel
            title={t("overviewTitle")}
            description={t("funnelWindow", { n: formatNumber(signup.funnel.window_days, locale) })}
            action={<StatusPill tone={MODE_TONE[signup.mode]}>{t(`mode_${signup.mode}`)}</StatusPill>}
        >
            <div className="flex flex-col gap-5">
                <dl className="grid grid-cols-3 gap-3">
                    <div className="flex flex-col gap-0.5">
                        <dt className="text-muted-foreground text-xs">{t("new24h")}</dt>
                        <dd className="font-semibold text-lg tabular-nums">{formatNumber(signup.new_24h, locale)}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <dt className="text-muted-foreground text-xs">{t("new7d")}</dt>
                        <dd className="font-semibold text-lg tabular-nums">{formatNumber(signup.new_7d, locale)}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <dt className="text-muted-foreground text-xs">{t("awaitingReview")}</dt>
                        <dd className="font-semibold text-lg tabular-nums">
                            {signup.awaiting_review > 0 ? (
                                <Link
                                    href={routes.tenants.list.generate(undefined, { tab: "review" })}
                                    className="text-link underline-offset-4 hover:underline"
                                >
                                    {formatNumber(signup.awaiting_review, locale)}
                                </Link>
                            ) : (
                                formatNumber(0, locale)
                            )}
                        </dd>
                    </div>
                </dl>

                <ol className="flex flex-col gap-2.5" aria-label={t("funnelTitle")}>
                    {STEPS.map((step) => {
                        const value = signup.funnel[step];
                        const pct = share(value, base);
                        return (
                            <li key={step} className="grid grid-cols-[minmax(7rem,10rem)_1fr_auto] items-center gap-3 text-sm">
                                <span className="truncate text-muted-foreground">{t(`step_${step}`)}</span>
                                <span className="h-2 overflow-hidden rounded-full bg-inset" aria-hidden="true">
                                    <span
                                        className="block h-full rounded-full bg-primary"
                                        style={{ inlineSize: `${pct ?? 0}%` }}
                                    />
                                </span>
                                <span className="min-w-16 text-end tabular-nums">
                                    {formatNumber(value, locale)}
                                    {pct !== null && step !== "otp_sent" ? (
                                        <span className="ms-1.5 text-muted-foreground text-xs">
                                            {t("pct", { n: formatNumber(pct, locale) })}
                                        </span>
                                    ) : null}
                                </span>
                            </li>
                        );
                    })}
                </ol>
            </div>
        </Panel>
    );
}
