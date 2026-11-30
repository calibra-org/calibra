"use client";

import type { Hint } from "@calibra/composer";
import { Lightbulb, TriangleAlert, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { useLabel } from "../a11y/labels";
import { useEditorUi } from "../panels/editor-ui";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn } from "../ui";

import { useDismissHint } from "./use-hints";

/**
 * Hints as friendly inline rows: a tip (lightbulb) or a warning (amber triangle), the sentence, a
 * one-click fix when the rule has one, and "don't show again". Never blocking.
 */
export function HintList({ sectionId, hints, compact = false }: { sectionId: string | null; hints: Hint[]; compact?: boolean }) {
    const t = useTranslations("composer.editor.hints");
    const label = useLabel();
    const dismiss = useDismissHint();
    const commands = useSectionCommands();
    const ui = useEditorUi();
    if (hints.length === 0) return null;

    const fix = (hint: Hint) => {
        const action = hint.action;
        if (!action || !sectionId) return;
        if (action.kind === "move_first") commands.moveFirst(sectionId);
        else if (action.kind === "show_on") commands.setHidden(sectionId, action.device, false);
        else ui.openSettings({ kind: "section", id: sectionId, focusField: action.field });
    };

    return (
        <ul className="flex flex-col gap-1.5" data-testid="composer-hints">
            {hints.map((hint) => {
                const warning = hint.level === "warning";
                const Icon = warning ? TriangleAlert : Lightbulb;
                return (
                    <li
                        key={hint.id}
                        data-hint={hint.id}
                        className={cn(
                            "flex items-start gap-2 rounded-control px-2.5 py-2 text-body-sm motion-popover",
                            warning ? "bg-warning-soft text-warning-ink" : "bg-accent-soft/60 text-accent-ink",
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

/** The small dot on the settings button: amber for a warning, accent for a tip. */
export function HintDot({ hints, className }: { hints: Hint[]; className?: string }) {
    if (hints.length === 0) return null;
    const warning = hints.some((hint) => hint.level === "warning");
    return (
        <span
            aria-hidden="true"
            className={cn(
                "pointer-events-none absolute end-1 top-1 size-2 rounded-full ring-2 ring-surface",
                warning ? "bg-warning" : "bg-accent",
                className,
            )}
        />
    );
}
