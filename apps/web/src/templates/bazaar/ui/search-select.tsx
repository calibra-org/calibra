"use client";

import { ChevronDown } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import type { SelectProps } from "./select";
import { fieldClasses } from "./styles";

const loadPanel = () => import("./search-select-panel");
const Panel = lazy(loadPanel);

/** Fetches the list's code ahead of the tap; a failed fetch is retried by the tap itself. */
const warmPanel = () => void loadPanel().catch(() => undefined);

/**
 * The long-list form of `Select`: a field-like button that opens a searchable list. The list's code
 * is its own chunk, fetched once the page is idle, so a form's first load carries only the button.
 * `Select` switches to it by the number of options; a field whose list is always long (province,
 * city) uses it directly and leaves the short-list code out of the page.
 */
export function SearchSelect({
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
    const trigger = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    /** The panel stays mounted after its first opening, so it can animate out. */
    const [wanted, setWanted] = useState(false);
    /** A press on the button of an open list closes it (an outside press); its click must not reopen it. */
    const pressedWhileOpen = useRef(false);
    const selected = options.find((option) => option.value === value) ?? null;

    useEffect(() => {
        if (!("requestIdleCallback" in window)) return;
        const idle = window.requestIdleCallback(warmPanel, { timeout: 1500 });
        return () => window.cancelIdleCallback(idle);
    }, []);

    return (
        <>
            {name ? <input type="hidden" name={name} value={value ?? ""} /> : null}
            <button
                ref={trigger}
                type="button"
                id={id}
                disabled={disabled}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-describedby={describedBy}
                onPointerEnter={warmPanel}
                onPointerDown={() => {
                    pressedWhileOpen.current = open;
                }}
                onClick={() => {
                    const wasOpen = pressedWhileOpen.current;
                    pressedWhileOpen.current = false;
                    if (wasOpen) return;
                    setWanted(true);
                    setOpen(true);
                }}
                className={fieldClasses({
                    invalid,
                    className: cn("flex h-11 items-center justify-between gap-2 text-start", className),
                })}
            >
                <span className={cn("min-w-0 flex-1 truncate", !selected && "text-muted-foreground")}>
                    {selected?.label ?? placeholder ?? ""}
                </span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
            {wanted ? (
                <Suspense fallback={null}>
                    <Panel
                        anchor={trigger}
                        open={open}
                        onOpenChange={setOpen}
                        onClosed={onClosed}
                        options={options}
                        selected={selected}
                        onPick={onValueChange}
                        title={placeholder ?? ""}
                    />
                </Suspense>
            ) : null}
        </>
    );
}
