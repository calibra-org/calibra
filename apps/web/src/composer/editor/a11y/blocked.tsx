"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { useTranslations } from "next-intl";
import type { ReactElement } from "react";

import { useEditor } from "../state/context";

/** Why nothing can be changed right now, worded as what to do about it; null when editing is possible. */
export function useReadOnlyReason(): string | null {
    const t = useTranslations("composer.editor.blocked");
    const gone = useEditor((s) => Boolean(s.pageTarget?.gone));
    const held = useEditor((s) => s.lock.held && !s.lock.lost);
    const mine = useEditor((s) => s.lock.holder?.mine ?? null);
    if (gone) return t("pageGone");
    if (held) return null;
    if (mine === null) return t("preparing");
    return mine ? t("elsewhere") : t("someoneElse");
}

/**
 * Classes for a control blocked with `aria-disabled` rather than `disabled`: it looks and acts dead
 * (no hover, no press) but still receives the pointer and focus, so {@link Blocked} can say why.
 */
export const BLOCKED =
    "aria-disabled:pointer-events-auto aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";

/**
 * The tooltip of a control that may be blocked: the reason while there is one, otherwise `label`
 * (or nothing). The control itself sets `aria-disabled` and ignores its click; a native `disabled`
 * button gets no pointer events, so it could never explain itself.
 */
export function Blocked({
    reason,
    label,
    side = "bottom",
    children,
}: {
    reason: string | null;
    label?: string;
    side?: "top" | "bottom" | "inline-start" | "inline-end";
    children: ReactElement;
}) {
    const content = reason ?? label;
    return (
        <BaseTooltip.Root disabled={!content}>
            <BaseTooltip.Trigger render={children} delay={reason ? 80 : 250} closeOnClick={!reason} />
            <BaseTooltip.Portal>
                <BaseTooltip.Positioner side={side} sideOffset={6} collisionPadding={8} className="z-toast">
                    <BaseTooltip.Popup className="max-w-64 rounded-control bg-toast px-2.5 py-1.5 text-caption text-toast-foreground shadow-popover motion-popover">
                        {content}
                    </BaseTooltip.Popup>
                </BaseTooltip.Positioner>
            </BaseTooltip.Portal>
        </BaseTooltip.Root>
    );
}
