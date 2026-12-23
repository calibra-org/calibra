"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { DesignCard } from "#/components/composer/design-card";
import { RecordBanner } from "#/components/record/next-step";
import { RemoveSamplesButton } from "#/components/samples/sample-notice";
import { IconButton } from "#/components/ui/button";
import { X } from "#/icons";
import { type SetupGuide, useSetupGuide } from "#/lib/queries/setup-guide";
import { useCan, useShop } from "#/lib/shop/shop-context";
import type { WelcomeFacts } from "#/lib/signup-handoff";

import { SetupGuideCard, WelcomeLine } from "./setup-guide-card";
import { asksForDesign, type GuideState, guideState } from "./setup-guide-model";

/** What the server render hands the dashboard about a shop's first days. */
export interface DashboardStartProps {
    guide: SetupGuide | null;
    welcome: WelcomeFacts | null;
}

/** The guide as this member sees it, and whether it is on screen. */
export function useDashboardStart({ guide: initial }: Pick<DashboardStartProps, "guide">): {
    guide: SetupGuide | undefined;
    state: GuideState;
} {
    const canManage = useCan("settings.manage");
    const { impersonatedBy } = useShop();
    const viewer = { canManage, impersonating: impersonatedBy !== null };
    const { data: guide } = useSetupGuide({ initial, enabled: canManage && !viewer.impersonating });
    const [wasOpen, setWasOpen] = useState(false);
    const state = guideState(guide, viewer, wasOpen);
    if (state === "open" && !wasOpen) setWasOpen(true);
    return { guide, state };
}

/**
 * The top of the dashboard in a shop's first days: the setup guide, or, once it is put away, only the
 * lines that still matter (a shop held for review, whose number signed in, figures made of sample orders).
 */
export function DashboardStart({
    welcome,
    guide,
    state,
}: {
    welcome: WelcomeFacts | null;
    guide?: SetupGuide;
    state: GuideState;
}) {
    const t = useTranslations("SetupGuide");
    const [closed, setClosed] = useState(false);
    if (guide !== undefined && state === "open") return <SetupGuideCard guide={guide} welcome={welcome} />;
    return (
        <>
            {state === "finished" && !closed ? (
                <RecordBanner
                    tone="success"
                    action={
                        <IconButton
                            type="button"
                            variant="ghost"
                            size="xs"
                            aria-label={t("close")}
                            onClick={() => setClosed(true)}
                        >
                            <X aria-hidden="true" />
                        </IconButton>
                    }
                >
                    {t("finished")}
                </RecordBanner>
            ) : null}
            {guide?.storefront.paused_reason === "signup_review" ? <RecordBanner tone="info">{t("review")}</RecordBanner> : null}
            {welcome === null ? null : (
                <div className="rounded-lg border border-border bg-card px-4 py-2.5">
                    <WelcomeLine welcome={welcome} />
                </div>
            )}
            {(guide?.samples.orders ?? 0) > 0 ? (
                <RecordBanner tone="neutral" action={<RemoveSamplesButton />}>
                    {t("samples.figures")}
                </RecordBanner>
            ) : null}
        </>
    );
}

/** The shop-look card, unless the guide's open steps already ask for the look. */
export function DashboardDesignCard({ guide, state }: { guide?: SetupGuide; state: GuideState }) {
    return asksForDesign(guide, state) ? null : <DesignCard />;
}
