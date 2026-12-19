"use client";

import { Link2, Share2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { shareHref, type ShareNetwork } from "#/lib/blog/share";
import { cn } from "#/templates/bazaar/lib/cn";
import { Popover } from "#/templates/bazaar/ui/popover";
import { FOCUS_RING, iconButtonClasses, PRESSABLE } from "#/templates/bazaar/ui/styles";
import { useToast } from "#/templates/bazaar/ui/toast";

/** A share network as the server prepared it: its name and its mono mark (a CSS mask). */
export interface ShareTarget {
    network: ShareNetwork;
    label: string;
    /** The mark as a CSS `mask` value, or `undefined` when the registry has none. */
    mask?: string;
}

export interface ShareLabels {
    share: string;
    copyLink: string;
    copied: string;
    failed: string;
}

/** The browser's share sheet and the page address never change while the page is open: nothing to subscribe to. */
const subscribeNothing = () => () => undefined;

/** The page address to share: the canonical one when the server knows the shop's origin, else the address bar's. */
function pageUrl(url: string | null): string {
    return url ?? window.location.href.split("#")[0]!;
}

/** Copies the address and confirms with a toast (or says it could not, on an insecure origin). */
function useCopyLink(url: string | null, labels: Pick<ShareLabels, "copied" | "failed">) {
    const toast = useToast();
    return () => {
        if (!navigator.clipboard) {
            toast({ tone: "error", title: labels.failed });
            return;
        }
        navigator.clipboard.writeText(pageUrl(url)).then(
            () => toast({ tone: "success", title: labels.copied }),
            () => toast({ tone: "error", title: labels.failed }),
        );
    };
}

/** A network's mono mark painted in the text colour. */
function Mark({ mask }: { mask?: string }) {
    return <span aria-hidden="true" className="block size-5 bg-current" style={{ mask, WebkitMask: mask }} />;
}

/**
 * The share button of a post's byline row: the system share sheet on a touch-first device that has one,
 * otherwise a small Base UI popover with copy link and the networks. Copy and marks come in as props,
 * so this island ships no messages and loads nothing from the networks.
 */
/**
 * Whether the share button opens the system share sheet: only on a touch-first device that has one.
 * Desktop Chrome, Edge and Safari have `navigator.share` too, but there the popover (copy link,
 * Telegram, WhatsApp) is what a reader expects.
 */
function prefersSystemShare(): boolean {
    return typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;
}

export function ShareTrigger({
    url,
    title,
    targets,
    labels,
}: {
    url: string | null;
    title: string;
    targets: ShareTarget[];
    labels: ShareLabels;
}) {
    const [open, setOpen] = useState(false);
    const copy = useCopyLink(url, labels);
    const row = cn(
        "flex h-11 w-full items-center gap-3 rounded-control px-3 text-start text-[0.9375rem] text-foreground hover:bg-muted",
        PRESSABLE.row,
        FOCUS_RING,
    );
    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                if (next && prefersSystemShare()) {
                    navigator.share({ title, url: pageUrl(url) }).catch(() => undefined);
                    return;
                }
                setOpen(next);
            }}
            title={labels.share}
            side="bottom"
            align="end"
            className="w-60 p-1.5"
            trigger={
                <button
                    type="button"
                    aria-label={labels.share}
                    title={labels.share}
                    className={iconButtonClasses({ variant: "muted", size: "md" })}
                >
                    <Share2 aria-hidden="true" className="size-[1.125rem]" />
                </button>
            }
        >
            <ul className="flex flex-col">
                <li>
                    <button
                        type="button"
                        className={row}
                        onClick={() => {
                            copy();
                            setOpen(false);
                        }}
                    >
                        <Link2 aria-hidden="true" className="size-5 text-muted-foreground" />
                        {labels.copyLink}
                    </button>
                </li>
                {targets.map((target) => (
                    <li key={target.network}>
                        <a
                            href={shareHref(target.network, pageUrl(url), title)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={row}
                            onClick={() => setOpen(false)}
                        >
                            <span className="text-muted-foreground">
                                <Mark mask={target.mask} />
                            </span>
                            {target.label}
                        </a>
                    </li>
                ))}
            </ul>
        </Popover>
    );
}

/**
 * The end-of-post share row's buttons: copy link, one per network and, where the browser has a
 * system share sheet, that too (rendered only once mounted, at the row's end, so nothing shifts).
 */
export function ShareButtons({
    url,
    title,
    targets,
    labels,
}: {
    url: string | null;
    title: string;
    targets: ShareTarget[];
    labels: ShareLabels & { more: string };
}) {
    const copy = useCopyLink(url, labels);
    const native = useSyncExternalStore(
        subscribeNothing,
        () => typeof navigator.share === "function",
        () => false,
    );
    const shared = useSyncExternalStore(
        subscribeNothing,
        () => pageUrl(url),
        () => url,
    );
    const button = iconButtonClasses({ variant: "muted", size: "md" });
    return (
        <ul className="flex items-center gap-2">
            <li>
                <button type="button" aria-label={labels.copyLink} title={labels.copyLink} className={button} onClick={copy}>
                    <Link2 aria-hidden="true" className="size-5" />
                </button>
            </li>
            {targets.map((target) => (
                <li key={target.network}>
                    <a
                        href={shared ? shareHref(target.network, shared, title) : undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={target.label}
                        title={target.label}
                        className={button}
                    >
                        <Mark mask={target.mask} />
                    </a>
                </li>
            ))}
            {native ? (
                <li>
                    <button
                        type="button"
                        aria-label={labels.more}
                        title={labels.more}
                        className={button}
                        onClick={() => navigator.share({ title, url: pageUrl(url) }).catch(() => undefined)}
                    >
                        <Share2 aria-hidden="true" className="size-5" />
                    </button>
                </li>
            ) : null}
        </ul>
    );
}
