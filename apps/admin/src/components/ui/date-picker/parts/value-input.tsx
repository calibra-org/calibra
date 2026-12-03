"use client";

import { useId, useState } from "react";

import { Input } from "#/components/ui/input";
import { cn } from "#/lib/utils";

export interface ValueSuggestion {
    /** Canonical words for the reading («۲۰ بهمن ۱۴۰۵»). */
    label: string;
    /** Secondary detail at the inline end (weekday, day count). */
    detail: string | null;
}

interface ValueInputProps {
    value: string;
    onChange: (next: string) => void;
    onSubmit: () => void;
    onCancel: () => void;
    /** Field lost focus. */
    onSettle?: () => void;
    placeholder: string;
    /** Paint the field as invalid (a specific, explained problem — not "still typing"). */
    invalid: boolean;
    /** The live line under the field: what was understood, a hint, or why it cannot be. */
    status: { text: string; tone: "muted" | "faint" | "danger" } | null;
    suggestions?: ValueSuggestion[];
    activeSuggestion?: number;
    onMoveSuggestion?: (delta: 1 | -1) => void;
    /** Pick suggestion `index`; `commit` when chosen with Enter. */
    onPickSuggestion?: (index: number, commit: boolean) => void;
    suggestionsLabel?: string;
    "aria-label"?: string;
}

/**
 * Free-text date field. Shows what it understood on a live line underneath («۲۰ بهمن ۱۴۰۵ —
 * سه‌شنبه»), and when the text can mean more than one thing a small list of readings drops under it:
 * ↑ / ↓ walk the list, Enter applies the highlighted reading (or the understood one), Esc cancels.
 * The text itself is never rewritten while focused; the parent reformats it on blur.
 */
export function ValueInput({
    value,
    onChange,
    onSubmit,
    onCancel,
    onSettle,
    placeholder,
    invalid,
    status,
    suggestions = [],
    activeSuggestion = -1,
    onMoveSuggestion,
    onPickSuggestion,
    suggestionsLabel,
    "aria-label": ariaLabel,
}: ValueInputProps) {
    const statusId = useId();
    const listId = useId();
    const [focused, setFocused] = useState(false);
    const open = focused && suggestions.length > 0;
    const optionId = (index: number) => `${listId}-option-${index}`;

    return (
        <div className="relative flex flex-col gap-1">
            <Input
                type="text"
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a free-text field that owns a popup list is the APG editable combobox; a native select cannot take typed dates
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={open && activeSuggestion >= 0 ? optionId(activeSuggestion) : undefined}
                aria-label={ariaLabel}
                autoComplete="off"
                spellCheck={false}
                value={value}
                placeholder={placeholder}
                onFocus={() => setFocused(true)}
                onBlur={() => {
                    setFocused(false);
                    onSettle?.();
                }}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "ArrowDown" && open) {
                        event.preventDefault();
                        onMoveSuggestion?.(1);
                    } else if (event.key === "ArrowUp" && open) {
                        event.preventDefault();
                        onMoveSuggestion?.(-1);
                    } else if (event.key === "Enter") {
                        event.preventDefault();
                        if (open && activeSuggestion >= 0) onPickSuggestion?.(activeSuggestion, true);
                        else onSubmit();
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        onCancel();
                    }
                }}
                aria-invalid={invalid}
                aria-describedby={status === null ? undefined : statusId}
                className={cn(invalid && "border-danger focus-visible:ring-danger/20")}
            />
            <p
                id={statusId}
                aria-live="polite"
                className={cn(
                    "min-h-4 truncate text-meta",
                    status?.tone === "danger" && "text-danger",
                    status?.tone === "muted" && "text-muted-foreground",
                    status?.tone === "faint" && "text-faint",
                )}
            >
                {status?.text}
            </p>
            {open && (
                <div
                    id={listId}
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a styled two-column reading list under the combobox; a native datalist cannot show the weekday beside each reading
                    role="listbox"
                    aria-label={suggestionsLabel}
                    className="absolute inset-x-0 top-full z-20 mt-1 flex flex-col rounded-lg border border-border bg-popover p-1 shadow-popover"
                >
                    {suggestions.map((suggestion, index) => (
                        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- keyboard picks through the combobox input (↑ ↓ Enter), the APG listbox-popup pattern
                        <div
                            key={`${suggestion.label}-${index}`}
                            id={optionId(index)}
                            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option of the custom listbox above, focus stays in the combobox input
                            role="option"
                            tabIndex={-1}
                            aria-selected={index === activeSuggestion}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => onPickSuggestion?.(index, false)}
                            className={cn(
                                "flex h-7 cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-ui",
                                index === activeSuggestion ? "bg-accent text-accent-foreground" : "hover:bg-accent",
                            )}
                        >
                            <span className="truncate">{suggestion.label}</span>
                            {suggestion.detail !== null && (
                                <span className="shrink-0 text-meta text-muted-foreground">{suggestion.detail}</span>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
