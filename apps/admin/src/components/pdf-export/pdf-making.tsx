"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, useEffect, useState } from "react";

import { FileText } from "#/icons";
import { cn } from "#/lib/utils";

import type { PdfLayout } from "./layout-thumb";

/** After these the line under the title says the wait is normal, then that it is longer than usual. */
const HINT_AFTER_MS = [3_500, 10_000] as const;

/** One stroke of the page being drawn: `step` is its place in the order it is written. */
function Ink({ step, className }: { step: number; className: string }) {
    return <span className={cn("pdf-ink block rounded-xs", className)} style={{ "--ink-step": step } as CSSProperties} />;
}

const ROWS = [0, 1, 2, 3, 4];

/** The modern invoice: a coloured band, the shop and the number, two address cards, rows, the total. */
function ModernInk() {
    return (
        <>
            <Ink step={0} className="h-[1.2%] w-full bg-primary" />
            <span className="flex flex-1 flex-col gap-[4%] px-[7%] py-[5%]">
                <span className="flex items-center justify-between">
                    <Ink step={1} className="h-4 w-1/4 bg-border-strong" />
                    <Ink step={2} className="h-6 w-1/5 rounded-full bg-accent-subtle-border" />
                </span>
                <span className="grid grid-cols-2 gap-[4%]">
                    <Ink step={3} className="h-20 rounded-md bg-accent-subtle" />
                    <Ink step={4} className="h-20 rounded-md bg-accent-subtle" />
                </span>
                <InkRows from={5} />
                <span className="flex justify-end">
                    <Ink step={11} className="h-9 w-2/5 rounded-md bg-accent-subtle-border" />
                </span>
            </span>
        </>
    );
}

/** The ruled official form, landscape: a title, a party band, a grid of rows. */
function OfficialInk() {
    return (
        <span className="flex flex-1 flex-col gap-[4%] p-[5%]">
            <Ink step={0} className="mx-auto h-4 w-1/3 bg-border-strong" />
            <Ink step={1} className="h-14 border border-border-strong" />
            <Ink step={2} className="h-14 border border-border-strong" />
            <InkRows from={3} />
        </span>
    );
}

/** The picking list: the order and its bar code, then boxes to tick. */
function PackingSlipInk() {
    return (
        <span className="flex flex-1 flex-col gap-[4%] p-[7%]">
            <span className="flex items-center justify-between">
                <Ink step={0} className="h-5 w-1/4 bg-border-strong" />
                <Ink step={1} className="h-9 w-1/4 bg-border" />
            </span>
            <Ink step={2} className="h-16 border border-border-strong" />
            <InkRows from={3} />
        </span>
    );
}

function InkRows({ from }: { from: number }) {
    return (
        <span className="flex flex-col">
            {ROWS.map((row) => (
                <span key={row} className="flex items-center gap-[4%] border-border-subtle border-b py-3.5">
                    <Ink step={from + row} className="size-7 shrink-0 rounded-sm bg-muted" />
                    <Ink step={from + row} className={cn("h-2.5 bg-border", row % 2 === 0 ? "w-2/5" : "w-1/3")} />
                    <Ink step={from + row + 1} className="ms-auto h-2.5 w-1/6 bg-border" />
                </span>
            ))}
        </span>
    );
}

const INK: Record<PdfLayout, () => React.ReactNode> = {
    modern: ModernInk,
    official: OfficialInk,
    packing_slip: PackingSlipInk,
};

/**
 * What an export sheet shows while its PDF is made: the chosen layout being written on a blank page,
 * line by line, with a status card over it that says so. `done` fades it away over the finished file.
 */
export function PdfMaking({ layout, done }: { layout: PdfLayout; done: boolean }) {
    const t = useTranslations("PdfExport.making");
    const [hint, setHint] = useState<"soon" | "normal" | "long">("soon");
    useEffect(() => {
        if (done) return;
        const timers = [
            window.setTimeout(() => setHint("normal"), HINT_AFTER_MS[0]),
            window.setTimeout(() => setHint("long"), HINT_AFTER_MS[1]),
        ];
        return () => timers.forEach((timer) => window.clearTimeout(timer));
    }, [done]);
    const Page = INK[layout];
    return (
        <div
            data-testid="pdf-making"
            aria-hidden={done || undefined}
            className={cn(
                "absolute inset-0 z-10 flex justify-center overflow-hidden bg-inset p-4 transition-opacity duration-(--duration-regular) ease-out motion-reduce:transition-none",
                done && "pointer-events-none opacity-0",
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    "flex w-full flex-col self-start overflow-hidden rounded-xs bg-card shadow-sm ring-1 ring-border",
                    layout === "official" ? "aspect-[297/210]" : "aspect-[210/297]",
                )}
            >
                <Page />
            </span>
            <div
                role="status"
                className="absolute inset-x-4 top-1/2 mx-auto flex w-fit max-w-full -translate-y-1/2 items-center gap-3 overflow-hidden rounded-lg border border-border bg-popover py-3 ps-3 pe-5 shadow-lg"
            >
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-subtle text-primary">
                    <FileText aria-hidden="true" className="pdf-making-icon size-5" />
                </span>
                <span className="flex min-w-52 flex-col gap-0.5">
                    <span className="font-medium text-foreground text-ui">{t("title")}</span>
                    <span className="text-meta text-muted-foreground">{t(hint)}</span>
                </span>
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-accent-subtle">
                    <span className="grid-refetch-bar block h-full w-1/3 bg-primary" />
                </span>
            </div>
        </div>
    );
}
