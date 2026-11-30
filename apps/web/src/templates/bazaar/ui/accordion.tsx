"use client";

import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "./styles";

export interface AccordionItem {
    value: string;
    title: ReactNode;
    /** Shown at the end of the row (e.g. the active filter value). */
    meta?: ReactNode;
    content: ReactNode;
}

/**
 * Disclosure rows on Base UI Accordion (button semantics, `aria-expanded`, height animation via
 * `--accordion-panel-height`). Used by the mobile footer link groups and the desktop filter
 * sidebar. `multiple` lets several rows stay open. Row titles are `<h3>`s unless `headingLevel`
 * says otherwise (the footer's groups are top-level `<h2>`s).
 */
export function Accordion({
    items,
    defaultValue,
    multiple = true,
    headingLevel = 3,
    className,
    triggerClassName,
}: {
    items: AccordionItem[];
    headingLevel?: 2 | 3 | 4;
    defaultValue?: string[];
    multiple?: boolean;
    className?: string;
    triggerClassName?: string;
}) {
    const Heading = `h${headingLevel}` as const;
    return (
        <BaseAccordion.Root defaultValue={defaultValue} multiple={multiple} className={cn("divide-y divide-divider", className)}>
            {items.map((item) => (
                <BaseAccordion.Item key={item.value} value={item.value}>
                    <BaseAccordion.Header render={<Heading />}>
                        <BaseAccordion.Trigger
                            className={cn(
                                "group flex min-h-13 w-full items-center gap-2 py-3 text-start text-body font-bold text-foreground",
                                FOCUS_RING,
                                triggerClassName,
                            )}
                        >
                            <span className="min-w-0 flex-1">{item.title}</span>
                            {item.meta ? (
                                <span className="truncate text-body-sm font-medium text-accent-ink">{item.meta}</span>
                            ) : null}
                            <ChevronDown
                                aria-hidden="true"
                                className="size-4 shrink-0 text-muted-foreground transition-transform duration-250 group-data-panel-open:rotate-180"
                            />
                        </BaseAccordion.Trigger>
                    </BaseAccordion.Header>
                    <BaseAccordion.Panel className="h-(--accordion-panel-height) overflow-hidden transition-[height] duration-250 ease-(--ease-out-expo) data-starting-style:h-0 data-ending-style:h-0">
                        <div className="pb-4">{item.content}</div>
                    </BaseAccordion.Panel>
                </BaseAccordion.Item>
            ))}
        </BaseAccordion.Root>
    );
}
