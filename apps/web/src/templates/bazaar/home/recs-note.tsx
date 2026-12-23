"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "../ui/styles";

import type { RecsControlsCopy } from "./recs-copy";
import { RECS_NOTE_SPACE } from "./recs-note-space";

const loadWhy = () => import("./personal-deals-why").then((m) => m.PersonalDealsWhy);
/** The Why sheet (Base UI drawer) is fetched only when a shopper first opens it. */
const RecsWhy = dynamic(loadWhy, { ssr: false });

/**
 * A personal section's header line (`docs/recommendations-reference.md`): the subtitle that
 * names the source ("Based on your views in this shop") and "Why am I seeing these?". The line is
 * reserved in both variants, hidden in the fallback, so a swap never shifts the page: the line never
 * wraps (a longer personal subtitle is truncated, the Why link keeps its place), so the reserved
 * fallback line and every personal subtitle have the same height. The Why link
 * also shows (without the subtitle) on a device that switched personalization off, so the shopper
 * can turn it back on from the same sheet.
 */
export function RecsNote({
    subtitle,
    personal,
    off,
    copy,
    tone = "plain",
}: {
    subtitle: ReactNode;
    /** The personal variant is on screen. */
    personal: boolean;
    /** The device switched personal recommendations off. */
    off: boolean;
    copy: RecsControlsCopy;
    tone?: "plain" | "deal";
}) {
    const [open, setOpen] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const linkShown = personal || off;
    return (
        <>
            <span
                className={cn(
                    "flex gap-x-2 gap-y-0.5 text-caption leading-4",
                    RECS_NOTE_SPACE[tone],
                    tone === "deal"
                        ? "flex-col items-center text-deal-foreground"
                        : "flex-nowrap items-center text-muted-foreground",
                    !linkShown && "invisible",
                )}
                aria-hidden={linkShown ? undefined : true}
            >
                <span
                    className={cn("max-w-full min-w-0 truncate", !personal && "invisible")}
                    aria-hidden={personal ? undefined : true}
                >
                    {subtitle}
                </span>
                <button
                    type="button"
                    tabIndex={linkShown ? undefined : -1}
                    onClick={() => {
                        setLoaded(true);
                        setOpen(true);
                    }}
                    className={cn(
                        "shrink-0 rounded-[0.2rem] whitespace-nowrap underline decoration-dotted underline-offset-2",
                        FOCUS_RING,
                    )}
                >
                    {copy.why}
                </button>
            </span>
            {loaded ? <RecsWhy open={open} onOpenChange={setOpen} copy={copy} /> : null}
        </>
    );
}
