"use client";

import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

export interface AccordionItem {
    value: string;
    title: ReactNode;
    /** Shown under the title in the accent ink (e.g. the applied filter value). */
    meta?: ReactNode;
    content: ReactNode;
}

/**
 * Disclosure rows on Base UI Accordion (button semantics, `aria-expanded`, height animation via
 * `--accordion-panel-height`). Used by the mobile footer link groups and the desktop filter
 * sidebar. `multiple` lets several rows stay open. Row titles are `<h3>`s unless `headingLevel`
 * says otherwise (the footer's groups are top-level `<h2>`s).
 *
 * The trigger and the panel bleed 0.5rem into the container's inline padding (the content stays
 * aligned with the row): the trigger's rounded inset focus ring and the content's own focus rings
 * (inputs, slider thumbs, radios) then never meet the panel's `overflow: hidden` — the panel has to
 * clip for the height animation, so it gets a gutter rather than dropping the clip. Containers
 * need at least 0.5rem of inline padding.
 *
 * Open rows are uncontrolled by default (`defaultValue`, read once on mount: later changes are
 * ignored, which is what Base UI expects) or controlled with `value` + `onValueChange` when the
 * caller owns them (the filter sidebar opens a section whose filter becomes active).
 */
export function Accordion({
    items,
    defaultValue,
    value,
    onValueChange,
    multiple = true,
    headingLevel = 3,
    className,
    triggerClassName,
}: {
    items: AccordionItem[];
    headingLevel?: 2 | 3 | 4;
    /** Rows open on mount (uncontrolled). */
    defaultValue?: string[];
    /** Open rows (controlled; pair with `onValueChange`). */
    value?: string[];
    onValueChange?: (value: string[]) => void;
    multiple?: boolean;
    className?: string;
    triggerClassName?: string;
}) {
    const Heading = `h${headingLevel}` as const;
    /** Pinned to its first value, so a caller recomputing the default each render can never trip Base UI. */
    const [initialValue] = useState(defaultValue);
    return (
        <BaseAccordion.Root
            value={value}
            defaultValue={value === undefined ? initialValue : undefined}
            onValueChange={(next) => onValueChange?.(next as string[])}
            multiple={multiple}
            className={cn("divide-y divide-divider", className)}
        >
            {items.map((item) => (
                <BaseAccordion.Item key={item.value} value={item.value}>
                    <BaseAccordion.Header render={<Heading />}>
                        <BaseAccordion.Trigger
                            className={cn(
                                "group -mx-2 flex min-h-13 w-[calc(100%+1rem)] items-center gap-2 rounded-control px-2 py-3 text-start text-body font-bold text-foreground outline-none",
                                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                                triggerClassName,
                            )}
                        >
                            <span className="min-w-0 flex-1">
                                <span className="block">{item.title}</span>
                                {item.meta ? (
                                    <span className="block truncate text-body-sm font-medium text-accent-ink">{item.meta}</span>
                                ) : null}
                            </span>
                            <ChevronDown
                                aria-hidden="true"
                                className="size-4 shrink-0 text-muted-foreground transition-[rotate,color] duration-250 ease-(--ease-out-expo) group-hover:text-foreground group-data-panel-open:rotate-180"
                            />
                        </BaseAccordion.Trigger>
                    </BaseAccordion.Header>
                    <BaseAccordion.Panel className="-mx-2 h-(--accordion-panel-height) overflow-hidden px-2 transition-[height,opacity] duration-250 ease-(--ease-out-expo) data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0">
                        <div className="pt-0.5 pb-4">{item.content}</div>
                    </BaseAccordion.Panel>
                </BaseAccordion.Item>
            ))}
        </BaseAccordion.Root>
    );
}
