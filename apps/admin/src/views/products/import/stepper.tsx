"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Check } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import type { WizardStep } from "./wizard-state";

export interface StepperProps {
    current: WizardStep;
    farthest: WizardStep;
    onStepClick?: (step: WizardStep) => void;
}

const ORDER: WizardStep[] = ["upload", "mapping", "review", "importing", "done"];

/**
 * Top-of-page step indicator with a geometry that never changes between steps: five equal
 * columns with every label always present from `md` up, and a "step N of 5" line over a
 * five-segment bar below it. Moving to another step only recolours — nothing reflows.
 * Completed steps are clickable for re-entry; the parent decides which back-jumps are allowed.
 */
export function Stepper({ current, farthest, onStepClick }: StepperProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.steps");
    const locale = useLocale() as Locale;
    const currentIdx = ORDER.indexOf(current);
    const farthestIdx = ORDER.indexOf(farthest);

    return (
        <nav aria-label={t("aria")}>
            <div className="flex flex-col gap-2 md:hidden">
                <p className="flex items-baseline gap-2 text-sm">
                    <span className="text-muted-foreground">
                        {t("progress", {
                            current: formatNumber(currentIdx + 1, locale),
                            total: formatNumber(ORDER.length, locale),
                        })}
                    </span>
                    <span className="font-medium">{t(current)}</span>
                </p>
                <div className="grid grid-cols-5 gap-1" aria-hidden>
                    {ORDER.map((step, idx) => (
                        <span
                            key={step}
                            className={cn("h-1 rounded-full transition-colors", idx <= currentIdx ? "bg-primary" : "bg-muted")}
                        />
                    ))}
                </div>
            </div>

            <ol className="hidden grid-cols-5 gap-2 md:grid">
                {ORDER.map((step, idx) => {
                    const status: "complete" | "current" | "upcoming" =
                        idx < currentIdx ? "complete" : idx === currentIdx ? "current" : "upcoming";
                    const clickable = onStepClick !== undefined && idx <= farthestIdx && idx !== currentIdx;
                    return (
                        <li key={step} className="flex min-w-0 flex-col gap-2">
                            <span
                                aria-hidden
                                className={cn(
                                    "h-1 rounded-full transition-colors",
                                    status === "upcoming" ? "bg-muted" : "bg-primary",
                                )}
                            />
                            <button
                                type="button"
                                disabled={!clickable}
                                aria-current={status === "current" ? "step" : undefined}
                                onClick={() => clickable && onStepClick?.(step)}
                                className={cn(
                                    "flex min-w-0 items-center gap-2 rounded-md text-start text-sm outline-none transition-colors",
                                    "focus-visible:ring-[3px] focus-visible:ring-ring/40",
                                    clickable ? "cursor-pointer hover:text-primary" : "cursor-default",
                                    status === "upcoming" ? "text-muted-foreground" : "text-foreground",
                                )}
                            >
                                <span
                                    className={cn(
                                        "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums transition-colors",
                                        status === "current" && "bg-primary text-primary-foreground",
                                        status === "complete" && "bg-primary/15 text-primary",
                                        status === "upcoming" && "bg-muted text-muted-foreground",
                                    )}
                                >
                                    {status === "complete" ? (
                                        <Check className="size-3" aria-hidden />
                                    ) : (
                                        formatNumber(idx + 1, locale)
                                    )}
                                </span>
                                <span className="truncate font-medium">{t(step)}</span>
                            </button>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
