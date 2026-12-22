"use client";

import { Button } from "#/components/ui/button";
import { Kbd } from "#/components/ui/kbd";

interface DialogActionsProps {
    onCancel: () => void;
    onApply: () => void;
    /** Why Apply cannot be pressed yet; nothing when it can. */
    disabledReason: string | undefined;
    labels: { cancel: string; apply: string; applyKey?: string; cancelKey?: string };
}

/**
 * Bottom-of-dialog action bar: the keyboard hints (↵ applies, Esc closes) at the inline start,
 * Cancel and Apply at the inline end. Apply is enabled once typed text is understood or a range is
 * staged — direct grid clicks commit instantly per the picker's instant-commit contract.
 */
export function DialogActions({ onCancel, onApply, disabledReason, labels }: DialogActionsProps) {
    return (
        <div className="flex items-center justify-between gap-2">
            <p className="hidden items-center gap-3 text-faint text-meta sm:flex">
                {labels.applyKey !== undefined && (
                    <span className="flex items-center gap-1.5">
                        <Kbd keys="Enter" size="sm" />
                        {labels.applyKey}
                    </span>
                )}
                {labels.cancelKey !== undefined && (
                    <span className="flex items-center gap-1.5">
                        <Kbd keys="Esc" size="sm" />
                        {labels.cancelKey}
                    </span>
                )}
            </p>
            <div className="ms-auto flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
                    {labels.cancel}
                </Button>
                <Button variant="primary" type="button" size="sm" onClick={onApply} disabledReason={disabledReason}>
                    {labels.apply}
                </Button>
            </div>
        </div>
    );
}
