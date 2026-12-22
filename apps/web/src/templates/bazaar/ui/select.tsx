"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "#/templates/bazaar/lib/cn";

import { SearchSelect } from "./search-select";
import { fieldClasses } from "./styles";

/** From this many options a select gets a search box: more than a phone shows without scrolling. */
const SEARCHABLE_FROM = 9;

export interface SelectOption {
    value: string;
    label: string;
    disabled?: boolean;
}

export interface SelectProps {
    id?: string;
    name?: string;
    value: string | null;
    onValueChange: (value: string | null) => void;
    options: SelectOption[];
    /** Shown while nothing is picked; also the title of the phone sheet. */
    placeholder?: string;
    disabled?: boolean;
    invalid?: boolean;
    /** The id of the field's error or hint. */
    describedBy?: string;
    /** The list has closed, with a pick or without one: where a form validates the field. */
    onClosed?: () => void;
    /** Overrides the automatic search box (on from nine options). */
    searchable?: boolean;
    className?: string;
}

/**
 * The one single-choice select of the template (44px, styled like the other fields); never a native
 * `<select>`. A short list opens as a listbox; a long one (nine options and up) gets a search box,
 * in a popover under the field on desktop and in a tall bottom sheet on phones. Pair it with
 * `<Field>` and pass the field's id as `id`. `null` shows `placeholder`.
 */
export function Select({ searchable, ...props }: SelectProps) {
    return (searchable ?? props.options.length >= SEARCHABLE_FROM) ? <SearchSelect {...props} /> : <ListSelect {...props} />;
}

function ListSelect({
    id,
    name,
    value,
    onValueChange,
    options,
    placeholder,
    disabled,
    invalid,
    describedBy,
    onClosed,
    className,
}: Omit<SelectProps, "searchable">) {
    const selected = options.find((option) => option.value === value);
    return (
        <BaseSelect.Root
            name={name}
            value={value}
            onValueChange={(next) => onValueChange((next as string | null) ?? null)}
            disabled={disabled}
            onOpenChangeComplete={(open) => {
                if (!open) onClosed?.();
            }}
        >
            <BaseSelect.Trigger
                id={id}
                aria-describedby={describedBy}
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
                    <BaseSelect.Popup className="max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-tile border border-divider bg-surface p-1 shadow-popover outline-none motion-popover">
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
