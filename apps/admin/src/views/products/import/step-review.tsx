"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Spinner } from "#/components/ui/spinner";
import { ArrowStart, Play } from "#/icons";
import { formatNumber } from "#/lib/format";
import { previewImport, startImport } from "#/lib/imports/api";
import type { PreviewResult, ProductImportRow } from "#/lib/imports/types";
import { useShopSlug } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import {
    choiceToFlags,
    type EffectiveOutcome,
    effectiveOutcome,
    IMPORT_MODES,
    type ImportMode,
    previewFor,
    previewKeyFor,
    type ReviewChoice,
    type WarningPolicy,
} from "./import-mode";
import { initialOutcomeTab, type OutcomeTab, OutcomeTabs } from "./preview-pane";
import { WizardFooter } from "./wizard-footer";
import type { ReviewState } from "./wizard-state";

export interface StepReviewProps {
    state: ReviewState;
    onChoiceChange: (choice: ReviewChoice) => void;
    /** Store a server preview computed with the given `update_existing` value. */
    onPreview: (updateExisting: boolean, preview: PreviewResult) => void;
    onBackToMapping: () => void;
    onStart: (importRow: ProductImportRow) => void;
}

/**
 * Step 3 — one decision (the import mode), one secondary policy (rows with warnings), and one
 * summary of what will happen. The server preview depends only on `update_existing`, so both
 * variants are fetched up front (current mode first, the other right after); switching mode is
 * then instant. If the operator is quicker than the prefetch, the last numbers stay on screen,
 * dimmed, with an inline "updating" note in a slot that is always reserved — nothing collapses.
 */
export function StepReview({ state, onChoiceChange, onPreview, onBackToMapping, onStart }: StepReviewProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.review");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const { choice, previews } = state;

    const [startLoading, setStartLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<OutcomeTab>(() => {
        const first = previewFor(previews, choice.mode);
        return first === undefined ? "create" : initialOutcomeTab(first);
    });

    const inflight = useRef(new Map<boolean, AbortController>());

    /**
     * Fetch the preview for one `update_existing` value unless it is cached or already on its way.
     * Requests are deduped per key and aborted when the step unmounts (e.g. back to mapping, where
     * the mapping may change and every cached preview becomes stale).
     */
    const ensurePreview = useCallback(
        (updateExisting: boolean) => {
            const cached = updateExisting ? previews.withUpdates : previews.withoutUpdates;
            if (cached !== undefined || inflight.current.has(updateExisting)) return;
            const controller = new AbortController();
            inflight.current.set(updateExisting, controller);
            previewImport(
                { import_id: state.importRow.id, mapping: state.mapping, update_existing: updateExisting },
                locale,
                shop,
                controller.signal,
            )
                .then((response) => {
                    if (!controller.signal.aborted) onPreview(updateExisting, response.data);
                })
                .catch((err: unknown) => {
                    if (!controller.signal.aborted) setError(err instanceof Error ? err.message : t("previewFailed"));
                })
                .finally(() => {
                    if (inflight.current.get(updateExisting) === controller) inflight.current.delete(updateExisting);
                });
        },
        [locale, onPreview, previews, shop, state.importRow.id, state.mapping, t],
    );

    useEffect(() => {
        const requests = inflight.current;
        return () => {
            for (const controller of requests.values()) controller.abort();
            requests.clear();
        };
    }, []);

    /** Current mode's preview first; once it is in, prefetch the other one. */
    const currentKey = previewKeyFor(choice.mode);
    const currentPreview = previewFor(previews, choice.mode);
    useEffect(() => {
        ensurePreview(currentKey);
        if (currentPreview !== undefined) ensurePreview(!currentKey);
    }, [currentKey, currentPreview, ensurePreview]);

    /** What is on screen: the current choice when its preview is in, otherwise the last complete pair. */
    const [lastShown, setLastShown] = useState<{ preview: PreviewResult; choice: ReviewChoice } | null>(null);
    if (currentPreview !== undefined && (lastShown?.preview !== currentPreview || lastShown.choice !== choice)) {
        setLastShown({ preview: currentPreview, choice });
    }
    const shown = currentPreview !== undefined ? { preview: currentPreview, choice } : lastShown;
    const pending = currentPreview === undefined;
    const outcome = shown === null ? null : effectiveOutcome(shown.preview, shown.choice);
    const importCount = outcome === null ? 0 : outcome.create + outcome.update;

    const setMode = (mode: ImportMode) => {
        setError(null);
        onChoiceChange({ ...choice, mode });
    };
    const setWarningPolicy = (warningRows: WarningPolicy) => onChoiceChange({ ...choice, warningRows });

    const handleStart = useCallback(async () => {
        setError(null);
        setStartLoading(true);
        try {
            const response = await startImport(
                { import_id: state.importRow.id, mapping: state.mapping, ...choiceToFlags(choice) },
                locale,
                shop,
            );
            onStart(response.data);
        } catch (err) {
            setError(err instanceof Error ? err.message : t("startFailed"));
            setStartLoading(false);
        }
    }, [choice, locale, shop, onStart, state.importRow.id, state.mapping, t]);

    const warningCountForPolicy = outcome?.warningRows ?? 0;

    return (
        <div className="flex flex-col gap-4">
            <section aria-labelledby="import-mode-title" className="rounded-lg border bg-card p-4 text-card-foreground sm:p-5">
                <h2 id="import-mode-title" className="font-semibold text-heading">
                    {t("mode.title")}
                </h2>
                <p className="mt-1 text-muted-foreground text-ui">
                    {t.rich("mode.subtitle", { bdi: (chunks) => <bdi>{chunks}</bdi> })}
                </p>

                <RadioGroup
                    aria-labelledby="import-mode-title"
                    value={choice.mode}
                    onValueChange={(value) => setMode(value as ImportMode)}
                    className="mt-4 grid-cols-1 gap-2 md:grid-cols-3"
                >
                    {IMPORT_MODES.map((mode) => (
                        <RadioCard key={mode} value={mode} className="items-start py-3">
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="font-medium text-ui">{t(`mode.${mode}.label`)}</span>
                                <ModeConsequence mode={mode} state={state} />
                            </span>
                        </RadioCard>
                    ))}
                </RadioGroup>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t pt-4">
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <span id="warning-policy-label" className="font-medium text-ui">
                            {t("warningPolicy.label")}
                        </span>
                        <span className="text-muted-foreground text-meta">
                            {warningCountForPolicy === 0
                                ? t("warningPolicy.none")
                                : t("warningPolicy.help", {
                                      count: warningCountForPolicy,
                                      n: formatNumber(warningCountForPolicy, locale),
                                  })}
                        </span>
                    </div>
                    <SegmentedControl
                        aria-labelledby="warning-policy-label"
                        value={choice.warningRows}
                        onValueChange={setWarningPolicy}
                        disabled={warningCountForPolicy === 0}
                        size="md"
                    >
                        <SegmentedControlItem value="import">{t("warningPolicy.import")}</SegmentedControlItem>
                        <SegmentedControlItem value="skip">{t("warningPolicy.skip")}</SegmentedControlItem>
                    </SegmentedControl>
                </div>
            </section>

            <section
                aria-labelledby="import-outcome-title"
                aria-busy={pending}
                className="rounded-lg border bg-card text-card-foreground"
            >
                <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-4 sm:px-5 sm:pt-5">
                    <h2 id="import-outcome-title" className="font-semibold text-heading">
                        {t("outcome.title")}
                    </h2>
                    <span
                        aria-hidden={!pending}
                        className={cn(
                            "flex h-5 items-center gap-1.5 text-muted-foreground text-meta transition-opacity duration-(--duration-regular)",
                            pending ? "opacity-100" : "opacity-0",
                        )}
                    >
                        <Spinner size="sm" />
                        {t("outcome.updating")}
                    </span>
                </header>
                <p className="px-4 pt-1 text-muted-foreground text-ui sm:px-5">{t("outcome.subtitle")}</p>
                {shown !== null && outcome !== null ? (
                    <OutcomeTabs
                        preview={shown.preview}
                        choice={shown.choice}
                        outcome={outcome}
                        tab={tab}
                        onTabChange={setTab}
                        pending={pending}
                    />
                ) : null}
            </section>

            <WizardFooter
                status={footerStatus({ error, pending, startLoading, outcome, state, t, locale })}
                tone={error !== null ? "danger" : "default"}
                back={
                    <Button variant="ghost" onClick={onBackToMapping} disabled={startLoading}>
                        <ArrowStart aria-hidden />
                        {t("backToMapping")}
                    </Button>
                }
                primary={
                    <Button
                        variant="primary"
                        onClick={handleStart}
                        disabled={startLoading || pending}
                        disabledReason={!pending && importCount === 0 ? t("nothingReason") : undefined}
                        className="min-w-40 tabular-nums"
                    >
                        {startLoading ? <Spinner /> : <Play aria-hidden />}
                        {importCount === 0
                            ? t("startNothing")
                            : t("start", { count: importCount, n: formatNumber(importCount, locale) })}
                    </Button>
                }
            />
        </div>
    );
}

/** The action bar's one line: an error or progress note, otherwise exactly what pressing the primary will do. */
function footerStatus(args: {
    error: string | null;
    pending: boolean;
    startLoading: boolean;
    outcome: EffectiveOutcome | null;
    state: ReviewState;
    t: ReturnType<typeof useTranslations<"ProductsImport.review">>;
    locale: Locale;
}): string {
    const { error, pending, startLoading, outcome, state, t, locale } = args;
    if (error !== null) return error;
    if (startLoading) return t("footer.starting");
    if (pending || outcome === null) return t("outcome.updating");
    const mode = state.choice.mode;
    const summary = t(`mode.${mode}.consequence`, consequenceValues(mode, outcome, state, locale));
    if (outcome.fail === 0) return summary;
    return t("footer.withFailures", { summary, count: outcome.fail, n: formatNumber(outcome.fail, locale) });
}

function consequenceValues(mode: ImportMode, outcome: EffectiveOutcome, state: ReviewState, locale: Locale) {
    return {
        create: outcome.create,
        update: outcome.update,
        createN: formatNumber(outcome.create, locale),
        updateN: formatNumber(outcome.update, locale),
        skippedN: formatNumber(
            mode === "updateOnly" ? outcome.skippedByMode : (state.previews.withUpdates?.totals.update ?? 0),
            locale,
        ),
    };
}

/** The plain-language consequence under each mode, with its own counts when its preview is in. */
function ModeConsequence({ mode, state }: { mode: ImportMode; state: ReviewState }): React.JSX.Element {
    const t = useTranslations("ProductsImport.review.mode");
    const locale = useLocale() as Locale;
    const preview = previewFor(state.previews, mode);
    if (preview === undefined || (mode === "createOnly" && state.previews.withUpdates === undefined)) {
        return (
            <span className="flex min-h-10 items-start pt-1.5">
                <span className="h-2.5 w-36 animate-pulse rounded-full bg-muted motion-reduce:animate-none" aria-hidden />
                <span className="sr-only">{t("counting")}</span>
            </span>
        );
    }
    const outcome: EffectiveOutcome = effectiveOutcome(preview, { mode, warningRows: state.choice.warningRows });
    return (
        <span className="min-h-10 text-muted-foreground text-meta leading-5">
            {t(`${mode}.consequence`, consequenceValues(mode, outcome, state, locale))}
        </span>
    );
}
