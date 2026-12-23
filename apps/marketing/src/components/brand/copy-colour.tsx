"use client";

import { useEffect, useState } from "react";

import { Check } from "#/icons";

interface CopyColourProps {
    hex: string;
    /** The Persian name, under the swatch. */
    label: string;
    copyLabel: string;
    copiedLabel: string;
}

/** A palette swatch: pressing it copies the hex. Its name is its own text after a hidden «کپی کد رنگ». The strings come as props, so no catalog ships. */
export function CopyColour({ hex, label, copyLabel, copiedLabel }: CopyColourProps) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), 1600);
        return () => clearTimeout(timer);
    }, [copied]);
    const copy = () =>
        navigator.clipboard?.writeText(hex).then(
            () => setCopied(true),
            () => undefined,
        );
    return (
        <button type="button" onClick={copy} className="group flex w-full flex-col rounded-md text-start mk-focus-ring">
            <span
                aria-hidden
                className="grid h-13 w-full place-items-center rounded-md border border-border"
                style={{ backgroundColor: hex }}
            >
                {copied ? <Check className="size-5 rounded-full bg-card p-0.5 text-foreground" /> : null}
            </span>
            <span className="sr-only">{copyLabel}</span>
            <span className="mt-2 text-mk-caption text-foreground-heading">{label}</span>
            <bdi lang="en" dir="ltr" className="self-start text-mk-caption text-muted-foreground select-text">
                {hex}
            </bdi>
            <span role="status" className="sr-only">
                {copied ? copiedLabel : ""}
            </span>
        </button>
    );
}
