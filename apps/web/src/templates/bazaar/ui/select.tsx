"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "#/templates/bazaar/lib/cn";

import { fieldClasses } from "./styles";

export interface SelectOption {
    value: string;
    label: string;
    disabled?: boolean;
}

/**
 * A single-choice select on Base UI Select (listbox semantics, typeahead, keyboard). Styled like the
 * other fields (44px). `null` value shows `placeholder`. Pair it with `<Field>` for a label; pass the
 * field's id as `id` so the label points at the trigger.
 */
export function Select({
    id,
    name,
    value,
    onValueChange,
    options,
    placeholder,
    disabled,
    invalid,
    className,
}: {
    id?: string;
    name?: string;
    value: string | null;
    onValueChange: (value: string | null) => void;
    options: SelectOption[];
    placeholder?: string;
    disabled?: boolean;
    invalid?: boolean;
    className?: string;
}) {
    const selected = options.find((option) => option.value === value);
    return (
        <BaseSelect.Root
            name={name}
            value={value}
            onValueChange={(next) => onValueChange((next as string | null) ?? null)}
            disabled={disabled}
        >
            <BaseSelect.Trigger
                id={id}
                aria-invalid={invalid || undefined}
                className={fieldClasses({
                    invalid,
                    className: cn("flex h-11 items-center justify-between gap-2 text-start", className),
                })}
            >
                <BaseSelect.Value className={cn("truncate", !selected && "text-muted-foreground")}>
                    {() => selected?.label ?? placeholder ?? ""}
                </BaseSelect.Value>
                <BaseSelect.Icon>
                    <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
                </BaseSelect.Icon>
            </BaseSelect.Trigger>
            <BaseSelect.Portal>
                <BaseSelect.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-overlay">
                    <BaseSelect.Popup className="max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-tile border border-divider bg-surface p-1 shadow-popover outline-none transition-opacity duration-150 data-starting-style:opacity-0 data-ending-style:opacity-0">
                        <BaseSelect.List>
                            {options.map((option) => (
                                <BaseSelect.Item
                                    key={option.value}
                                    value={option.value}
                                    disabled={option.disabled}
                                    className="flex h-11 cursor-default items-center gap-2 rounded-control px-3 text-body outline-none select-none data-disabled:opacity-50 data-highlighted:bg-muted"
                                >
                                    <BaseSelect.ItemText className="min-w-0 flex-1 truncate">{option.label}</BaseSelect.ItemText>
                                    <BaseSelect.ItemIndicator>
                                        <Check aria-hidden="true" className="size-4 text-accent-ink" />
                                    </BaseSelect.ItemIndicator>
                                </BaseSelect.Item>
                            ))}
                        </BaseSelect.List>
                    </BaseSelect.Popup>
                </BaseSelect.Positioner>
            </BaseSelect.Portal>
        </BaseSelect.Root>
    );
}
