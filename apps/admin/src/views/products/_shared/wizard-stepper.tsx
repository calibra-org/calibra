"use client";

import { Check } from "#/icons";
import { cn } from "#/lib/utils";

export interface WizardStepperStep<K extends string> {
    key: K;
    label: string;
}

interface WizardStepperProps<K extends string> {
    steps: readonly WizardStepperStep<K>[];
    current: K;
    /** The farthest step reached; completed steps up to it are clickable for re-entry. */
    farthest: K;
    onStepClick?: (step: K) => void;
    "aria-label": string;
}

/**
 * The one stepper the import and export wizards share (design-system spec §6.2): a 16px dot per
 * step — `bg-primary` once done or current, a hairline ring while upcoming — a `text-ui` label and a
 * 1px connector. The current step is told apart by its label weight and colour, not a filled pill.
 * The geometry never changes between steps (every label stays laid out from `md` up; below it only
 * the current label shows), so moving on only recolours. The parent decides which back-jumps apply.
 */
export function WizardStepper<K extends string>({
    steps,
    current,
    farthest,
    onStepClick,
    "aria-label": ariaLabel,
}: WizardStepperProps<K>) {
    const currentIdx = steps.findIndex((step) => step.key === current);
    const farthestIdx = steps.findIndex((step) => step.key === farthest);

    return (
        <ol aria-label={ariaLabel} className="flex min-w-0 items-center gap-2">
            {steps.map((step, idx) => {
                const status: "complete" | "current" | "upcoming" =
                    idx < currentIdx ? "complete" : idx === currentIdx ? "current" : "upcoming";
                const clickable = onStepClick !== undefined && idx <= farthestIdx && idx !== currentIdx;
                const last = idx === steps.length - 1;
                return (
                    <li key={step.key} className={cn("flex min-w-0 items-center gap-2", !last && "flex-1")}>
                        <button
                            type="button"
                            disabled={!clickable}
                            aria-current={status === "current" ? "step" : undefined}
                            onClick={() => clickable && onStepClick?.(step.key)}
                            className={cn(
                                "flex min-w-0 shrink-0 items-center gap-2 rounded-sm text-start text-ui outline-none transition-colors",
                                "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
                                clickable ? "cursor-pointer hover:text-foreground" : "cursor-default",
                                status === "current" && "font-medium text-foreground",
                                status === "complete" && "text-muted-foreground",
                                status === "upcoming" && "text-faint",
                            )}
                        >
                            <span
                                aria-hidden
                                className={cn(
                                    "grid size-4 shrink-0 place-items-center rounded-full transition-colors",
                                    status === "upcoming" ? "border border-input" : "bg-primary text-primary-foreground",
                                )}
                            >
                                {status === "complete" ? <Check className="size-2.5" strokeWidth={3} /> : null}
                                {status === "current" ? <span className="size-1.5 rounded-full bg-primary-foreground" /> : null}
                            </span>
                            <span className={cn("truncate", status !== "current" && "max-md:sr-only")}>{step.label}</span>
                        </button>
                        {!last && (
                            <span
                                aria-hidden
                                className={cn(
                                    "h-px min-w-3 flex-1 transition-colors",
                                    idx < currentIdx ? "bg-primary/60" : "bg-border",
                                )}
                            />
                        )}
                    </li>
                );
            })}
        </ol>
    );
}
