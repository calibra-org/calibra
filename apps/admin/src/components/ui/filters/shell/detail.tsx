"use client";

// oxlint-disable jsx-a11y/no-noninteractive-element-interactions -- the pane coordinates the
// composite-widget focus return (←/Escape hand focus back to the rail); the key handler does not make
// the region a control.

/**
 * The detail pane: a labelled region that configures the active category. It holds the
 * `Filters.Facet` blocks, each of which hides itself when it isn't active. The pane completes the
 * composite-widget contract — ←/Escape hand focus back to the rail — while a text input keeps its
 * own ←/→ cursor movement.
 */
import { directionFor, type Locale } from "@calibra/shared/i18n";
import { useLocale } from "next-intl";
import { type KeyboardEvent, type ReactElement, type ReactNode } from "react";

import { cn } from "#/lib/utils";

import { useShell } from "./shell-context";

/** Whether the target owns its own ←/→ (a text field, or an editable host). */
function ownsArrowKeys(target: EventTarget): boolean {
    if (target instanceof HTMLTextAreaElement) return true;
    if (target instanceof HTMLElement && target.getAttribute("contenteditable") === "true") return true;
    return target instanceof HTMLInputElement && /^(text|search|url|tel|email|password|number)$/.test(target.type);
}

/** The configuration pane for the active category; ←/Escape return focus to the rail. */
export function FiltersDetail({
    children,
    className,
    label,
}: {
    children?: ReactNode;
    className?: string;
    /** Accessible name for the pane region. */
    label: string;
}): ReactElement {
    const { registerDetail, focusRail } = useShell("Detail");
    const rtl = directionFor(useLocale() as Locale) === "rtl";

    /** The "back to the rail" key mirrors with direction, matching the rail's forward key. */
    const backKey = rtl ? "ArrowRight" : "ArrowLeft";

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        /** A rich control that already claimed the key marks it handled — never hijack it. */
        if (event.defaultPrevented) return;
        if (event.key === "Escape") {
            /** Return to the rail without closing the panel; a second Escape at the rail closes it. */
            event.preventDefault();
            event.stopPropagation();
            focusRail();
            return;
        }
        if (event.key === backKey && !ownsArrowKeys(event.target)) {
            event.preventDefault();
            focusRail();
        }
    };

    return (
        <div
            ref={registerDetail}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a `fieldset` brings form-group legend semantics; this pane is a labelled region that contains the controls
            role="group"
            aria-label={label}
            data-slot="filters-detail"
            className={cn("flex min-w-0 flex-1 flex-col", className)}
            onKeyDown={onKeyDown}
        >
            {children}
        </div>
    );
}
