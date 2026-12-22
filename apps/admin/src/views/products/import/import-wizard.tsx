"use client";

import { useTabJob } from "@raayti/panel-kit/tab";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { useRouter } from "#/lib/i18n/navigation";
import { getImport, uploadImportFile } from "#/lib/imports/api";
import type { ProductImportRow } from "#/lib/imports/types";
import { routes } from "#/lib/routes";
import { useShopSlug } from "#/lib/shop/shop-context";
import { useTabJobOf } from "#/lib/tab/job";

import { resolveInitialMapping } from "./column-mapping";
import { DEFAULT_REVIEW_CHOICE, previewKeyFor, withPreview } from "./import-mode";
import { StepDone } from "./step-done";
import { StepImporting } from "./step-importing";
import { StepMapping } from "./step-mapping";
import { StepReview } from "./step-review";
import { StepUpload } from "./step-upload";
import { Stepper } from "./stepper";
import { WizardFooterHost } from "./wizard-footer";
import { INITIAL_STATE, type MappingState, type ReviewState, stepFromStatus, type WizardState } from "./wizard-state";

const STEP_ORDER: WizardState["step"][] = ["upload", "mapping", "review", "importing", "done"];

/**
 * Top-level wizard. Owns the state machine; transitions between steps; threads i18n + locale.
 *
 * Deep-link resume: when the URL has `?id=<importId>` (set by the persistent background-mode
 * header badge or by visiting the page from the history list), we hydrate the row from the
 * server and jump to the step that matches its current status. The `?id` param is also pushed by
 * the wizard itself once an import row exists, so a refresh keeps the operator in place.
 */
export function ImportWizard(): React.JSX.Element {
    const t = useTranslations("ProductsImport");
    const locale = useLocale();
    const shop = useShopSlug();
    const router = useRouter();

    const [state, setState] = useState<WizardState>(INITIAL_STATE);
    const [farthest, setFarthest] = useState<WizardState["step"]>("upload");
    const [isUploading, setIsUploading] = useState(false);
    const [uploadPercent, setUploadPercent] = useState(0);
    const [uploadError, setUploadError] = useState<string | null>(null);

    const jumpToStatusStep = useCallback((row: ProductImportRow) => {
        const next = stepFromStatus(row);
        if (next === "mapping") {
            const headers = Object.keys(row.mapping ?? {});
            const initial = resolveInitialMapping({ headers, serverMapping: row.mapping ?? {}, hasPreset: true });
            setState({
                step: "mapping",
                importRow: row,
                headers,
                samples: {},
                presetMatch: null,
                ...initial,
                choice: DEFAULT_REVIEW_CHOICE,
            });
        } else if (next === "importing") {
            setState({ step: "importing", importRow: row });
        } else if (next === "done") {
            setState({ step: "done", importRow: row });
        } else {
            setState(INITIAL_STATE);
        }
    }, []);

    /**
     * Hydrate the URL `?id=` param on mount. Skips hydration when an in-memory state already has
     * a higher step than "upload" (e.g. operator navigated through a soft transition).
     */
    useEffect(() => {
        if (typeof window === "undefined") return;
        if (state.step !== "upload") return;
        const params = new URLSearchParams(window.location.search);
        const id = params.get("id");
        if (id === null || Number.isNaN(Number(id))) return;
        let cancelled = false;
        (async () => {
            try {
                const { data: row } = await getImport(Number(id), locale);
                if (cancelled) return;
                jumpToStatusStep(row);
            } catch {
                /** Soft fail: stale id, just stay on Step 1. */
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [locale, state.step, jumpToStatusStep]);

    /** Track the farthest step the user has reached so they can re-enter mapping/review after preview. */
    useEffect(() => {
        if (STEP_ORDER.indexOf(state.step) > STEP_ORDER.indexOf(farthest)) {
            setFarthest(state.step);
        }
    }, [farthest, state.step]);

    const writeQueryId = useCallback((id: number | null) => {
        if (typeof window === "undefined") return;
        const url = new URL(window.location.href);
        if (id === null) {
            url.searchParams.delete("id");
        } else {
            url.searchParams.set("id", String(id));
        }
        window.history.replaceState({}, "", url.toString());
    }, []);

    const handleUpload = useCallback(
        async (file: File, options: { delimiter: string; encoding: string }) => {
            setUploadError(null);
            setIsUploading(true);
            setUploadPercent(0);
            try {
                const response = await uploadImportFile({
                    shop,
                    file,
                    locale,
                    delimiter: options.delimiter as never,
                    encoding: options.encoding as never,
                    onProgress: setUploadPercent,
                });
                setIsUploading(false);
                writeQueryId(response.data.id);
                const initial = resolveInitialMapping({
                    headers: response.headers,
                    serverMapping: response.data.mapping,
                    hasPreset: response.preset_match !== null,
                });
                setState({
                    step: "mapping",
                    importRow: response.data,
                    headers: response.headers,
                    samples: response.samples,
                    presetMatch: response.preset_match,
                    ...initial,
                    choice: DEFAULT_REVIEW_CHOICE,
                });
            } catch (err) {
                setIsUploading(false);
                setUploadError(err instanceof Error ? err.message : t("step1.uploadFailed"));
            }
        },
        [locale, shop, t, writeQueryId],
    );

    const handleBackToList = useCallback(() => {
        router.push(routes.products.list.generate() as never);
    }, [router]);

    /**
     * Step-indicator click → back-navigation. Forward is only allowed when there's enough state
     * to render the target step; we just no-op those clicks rather than trying to fabricate state.
     */
    const handleStepClick = useCallback(
        (target: WizardState["step"]) => {
            if (target === state.step) return;
            if (target === "upload") {
                setState(INITIAL_STATE);
                setFarthest("upload");
                writeQueryId(null);
                return;
            }
            if (target === "mapping" && (state.step === "review" || state.step === "mapping")) {
                if (state.step === "review") setState(reviewToMapping(state));
            }
        },
        [state, writeQueryId],
    );

    const resetToUpload = useCallback(() => {
        setState(INITIAL_STATE);
        setFarthest("upload");
        writeQueryId(null);
    }, [writeQueryId]);

    const mappingNode = useMemo(() => {
        if (state.step !== "mapping") return null;
        return (
            <StepMapping
                state={state}
                onChange={(next: Partial<MappingState>) =>
                    setState((prev) => (prev.step === "mapping" ? { ...prev, ...next } : prev))
                }
                onBack={resetToUpload}
                onReview={(preview) => {
                    setState({
                        step: "review",
                        importRow: state.importRow,
                        headers: state.headers,
                        samples: state.samples,
                        presetMatch: state.presetMatch,
                        mapping: state.mapping,
                        origins: state.origins,
                        choice: state.choice,
                        previews: withPreview({}, previewKeyFor(state.choice.mode), preview),
                    });
                }}
            />
        );
    }, [resetToUpload, state]);

    const reviewNode = useMemo(() => {
        if (state.step !== "review") return null;
        return (
            <StepReview
                state={state}
                onChoiceChange={(choice) => setState((prev) => (prev.step === "review" ? { ...prev, choice } : prev))}
                onPreview={(updateExisting, preview) =>
                    setState((prev) =>
                        prev.step === "review"
                            ? { ...prev, previews: withPreview(prev.previews, updateExisting, preview) }
                            : prev,
                    )
                }
                onBackToMapping={() => setState(reviewToMapping(state))}
                onStart={(row) => {
                    writeQueryId(row.id);
                    setState({ step: "importing", importRow: row });
                }}
            />
        );
    }, [state, writeQueryId]);

    const [percent, setPercent] = useState(0);
    const ended = state.step === "done" ? state.importRow.status : null;
    useTabJob(useTabJobOf({ running: state.step === "importing", percent, status: ended, done: "done" }));

    const importingNode = useMemo(() => {
        if (state.step !== "importing") return null;
        return (
            <StepImporting
                importRow={state.importRow}
                onProgress={setPercent}
                onFinished={(row) => setState({ step: "done", importRow: row })}
                onBackToList={handleBackToList}
            />
        );
    }, [handleBackToList, state]);

    const doneNode = useMemo(() => {
        if (state.step !== "done") return null;
        return <StepDone importRow={state.importRow} onAnother={resetToUpload} onBackToList={handleBackToList} />;
    }, [handleBackToList, resetToUpload, state]);

    return (
        <section className="flex min-h-full flex-col gap-4">
            <div className="flex flex-col gap-4">
                <PageHeader
                    title={t("title")}
                    subtitle={t("subtitle")}
                    back={{ href: routes.products.list.generate(), label: t("backToProducts") }}
                />
                <Stepper current={state.step} farthest={farthest} onStepClick={handleStepClick} />
            </div>

            <WizardFooterHost open={state.step === "mapping" || state.step === "review"} ariaLabel={t("footerAria")}>
                {state.step === "upload" ? (
                    <StepUpload
                        onFileSelected={handleUpload}
                        isUploading={isUploading}
                        uploadPercent={uploadPercent}
                        error={uploadError}
                    />
                ) : null}
                {mappingNode}
                {reviewNode}
                {importingNode}
                {doneNode}
            </WizardFooterHost>
        </section>
    );
}

/** Leave review for mapping, keeping the operator's choice so a round trip doesn't reset it. */
function reviewToMapping(state: ReviewState): MappingState {
    return {
        step: "mapping",
        importRow: state.importRow,
        headers: state.headers,
        samples: state.samples,
        presetMatch: state.presetMatch,
        mapping: state.mapping,
        origins: state.origins,
        choice: state.choice,
    };
}
