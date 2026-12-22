"use client";

import type { Hint } from "@raayti/composer";
import { ArrowLeft, CircleDashed, Info, Lightbulb, TriangleAlert, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { useLabel } from "../a11y/labels";
import { useOpenTranslations } from "../i18n/context";
import { useEditorUi } from "../panels/editor-ui";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, FOCUS_RING } from "../ui";

import type { HintTone, ShownHint } from "./collect";
import { useDismissHint } from "./use-hints";

/**
 * How hints read. One problem is said once, in the calmest voice that is still true:
 *
 * - `HintSummary`: the single panel-level line at the top of a section's settings, worded as the
 *   next step ("Pick a category to show this section") with a button that takes you to the field.
 *   Neutral for a section the merchant has not touched yet ("Set up this section"), a soft amber
 *   outline once they have.
 * - `FieldHint`: a quiet caption under the field a hint concerns.
 * - `HintList`: friendly rows for advice that belongs to no field (page tips, "works best first").
 * - `HintDot`: the dot on a settings button.
 */
const toneOf = (hint: Hint): HintTone => (hint as Partial<ShownHint>).tone ?? (hint.level === "tip" ? "tip" : "warning");

function useFix(sectionId: string | null) {
    const commands = useSectionCommands();
    const ui = useEditorUi();
    const translate = useOpenTranslations();
    return (hint: Hint) => {
        const action = hint.action;
        if (!action || !sectionId) return;
        if (action.kind === "move_first") commands.moveFirst(sectionId);
        else if (action.kind === "show_on") commands.setHidden(sectionId, action.device, false);
        else if (action.kind === "translate") translate({ sectionId });
        else ui.openSettings({ kind: "section", id: sectionId, focusField: action.field, focusSeq: Date.now() });
    };
}

/** The one panel-level summary: what to do next for this section, and a button that does it. */
export function HintSummary({ sectionId, hint, fieldLabel }: { sectionId: string; hint: ShownHint; fieldLabel: string | null }) {
    const t = useTranslations("composer.editor.hints");
    const label = useLabel();
    const fix = useFix(sectionId);
    const setup = hint.tone === "setup";
    const Icon = setup ? CircleDashed : Info;
    const action = hint.action;
    let button: string | null = null;
    if (action?.kind === "open_field") button = fieldLabel ? t("focusField", { field: fieldLabel }) : t("actions.open_field");
    else if (action) button = t(`actions.${action.kind}`);
    return (
        <div
            data-testid="composer-hint-summary"
            data-hint={hint.id}
            data-tone={hint.tone}
            className={cn(
                "flex items-start gap-2.5 rounded-tile border px-3 py-2.5 motion-popover",
                setup ? "border-border bg-muted/60" : "border-warning/40 bg-warning-soft/40",
            )}
        >
            <Icon
                aria-hidden="true"
                className={cn("mt-0.5 size-4 shrink-0", setup ? "text-muted-foreground" : "text-warning-ink")}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-caption font-bold text-muted-foreground">{t(setup ? "setupTitle" : "attentionTitle")}</p>
                <p className="text-body-sm leading-6 text-foreground">{label(hint.message, hint.params)}</p>
                {button ? (
                    <button
                        type="button"
                        onClick={() => fix(hint)}
                        data-testid="composer-hint-fix"
                        className={cn(
                            "-ms-1 mt-0.5 flex w-fit items-center gap-1 rounded-control px-1 text-body-sm font-bold hover:underline underline-offset-4",
                            /** Violet on the amber box clashes: there the action is plain ink. */
                            setup ? "text-accent-ink" : "text-foreground",
                            FOCUS_RING,
                        )}
                    >
                        {button}
                        <ArrowLeft aria-hidden="true" className="size-3.5 ltr:-scale-x-100" />
                    </button>
                ) : null}
            </div>
        </div>
    );
}

/** A hint under the field it concerns: one quiet caption, never an alert. */
export function FieldHint({ sectionId, hint, id }: { sectionId: string; hint: ShownHint; id?: string }) {
    const t = useTranslations("composer.editor.hints");
    const label = useLabel();
    const dismiss = useDismissHint();
    const Icon = hint.tone === "tip" ? Lightbulb : CircleDashed;
    return (
        <p
            id={id}
            data-testid="composer-field-hint"
            data-hint={hint.id}
            data-tone={hint.tone}
            className={cn(
                "flex items-start gap-1.5 pt-1.5 text-caption leading-5",
                hint.tone === "warning" ? "text-warning-ink" : "text-muted-foreground",
            )}
        >
            <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{label(hint.message, hint.params)}</span>
            {hint.tone === "tip" ? (
                <button
                    type="button"
                    aria-label={t("dismiss")}
                    title={t("dismiss")}
                    onClick={() => dismiss(sectionId, hint)}
                    className="grid size-5 shrink-0 place-items-center rounded-full opacity-70 hover:bg-foreground/10 hover:opacity-100"
                >
                    <X aria-hidden="true" className="size-3" />
                </button>
            ) : null}
        </p>
    );
}

/**
 * Hints that belong to no field as friendly inline rows: a tip (lightbulb) or a warning, the
 * sentence, a one-click fix when the rule has one, and "don't show again". Never blocking.
 */
export function HintList({ sectionId, hints, compact = false }: { sectionId: string | null; hints: Hint[]; compact?: boolean }) {
    const t = useTranslations("composer.editor.hints");
    const label = useLabel();
    const dismiss = useDismissHint();
    const fix = useFix(sectionId);
    if (hints.length === 0) return null;

    return (
        <ul className="flex flex-col gap-1.5" data-testid="composer-hints">
            {hints.map((hint) => {
                const tone = toneOf(hint);
                let Icon = Lightbulb;
                if (tone === "warning") Icon = TriangleAlert;
                else if (tone === "setup") Icon = CircleDashed;
                return (
                    <li
                        key={hint.id}
                        data-hint={hint.id}
                        className={cn(
                            "flex items-start gap-2 rounded-control px-2.5 py-2 text-body-sm motion-popover",
                            tone === "warning" && "bg-warning-soft/60 text-warning-ink",
                            tone === "setup" && "bg-muted text-muted-foreground",
                            tone === "tip" && "bg-accent-soft/60 text-accent-ink",
                        )}
                    >
                        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        <div className="min-w-0 flex-1">
                            <p className="leading-5">{label(hint.message, hint.params)}</p>
                            {hint.action && sectionId && !compact ? (
                                <button
                                    type="button"
                                    onClick={() => fix(hint)}
                                    className="mt-1 text-body-sm font-bold underline-offset-4 hover:underline"
                                >
                                    {t(`actions.${hint.action.kind}`)}
                                </button>
                            ) : null}
                        </div>
                        <button
                            type="button"
                            aria-label={t("dismiss")}
                            title={t("dismiss")}
                            onClick={() => dismiss(sectionId, hint)}
                            className="-me-1 grid size-6 shrink-0 place-items-center rounded-full opacity-70 hover:bg-foreground/10 hover:opacity-100"
                        >
                            <X aria-hidden="true" className="size-3.5" />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}

/** The overall tone of a list of hints: a warning beats a set-up step beats a tip. */
export function hintsTone(hints: readonly Hint[]): HintTone | null {
    if (hints.length === 0) return null;
    const tones = hints.map(toneOf);
    if (tones.includes("warning")) return "warning";
    if (tones.includes("setup")) return "setup";
    return "tip";
}

const DOT_TONE: Record<HintTone, string> = {
    warning: "bg-warning",
    setup: "bg-muted-foreground/60",
    tip: "bg-accent",
};

/** The small dot on the settings button: amber for a warning, grey for a set-up step, accent for a tip. */
export function HintDot({ hints, className }: { hints: Hint[]; className?: string }) {
    const tone = hintsTone(hints);
    if (!tone) return null;
    return (
        <span
            aria-hidden="true"
            className={cn(
                "pointer-events-none absolute end-1 top-1 size-2 rounded-full ring-2 ring-surface",
                DOT_TONE[tone],
                className,
            )}
        />
    );
}
