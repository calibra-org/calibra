"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import { type LocalizedRich, type RichTextField, type SectionInstance, type TemplateManifest } from "@calibra/composer";
import { coerceLink, type LinkTarget, type LinkValue } from "@calibra/links";
import { Unlink } from "lucide-react";
import { useTranslations } from "next-intl";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";

import { useReasonText, useSectionName } from "../a11y/labels";
import { rememberTargets } from "../fields/link-picker/use-link-data";
import { withLocaleDoc } from "../frame-agent/rich/model";
import type { FrameBox, RichRule } from "../protocol";
import { useEditorStore } from "../state/context";
import { cn, FOCUS_RING, Skeleton, useToast } from "../ui";

/**
 * The shell's half of writing formatted text in place (the frame's writer is `frame-agent/rich`):
 * tells the frame which texts the merchant may write (and their caps), turns each structured
 * document the frame sends into one undoable setting change (checked by the package like every
 * other edit; a refusal is a toast and the saved text goes back on the canvas), routes the
 * writer's undo / redo to the editor's history, and opens the shop link picker over the writer's
 * selection (the picker needs the editor's API, which lives here).
 */
const LinkPickerPanel = lazy(() => import("../fields/link-picker/picker-panel"));

interface Located {
    zone: string;
    index: number;
    section: SectionInstance;
}

interface Props {
    frame: HTMLIFrameElement | null;
    scale: number;
    ready: boolean;
    writable: boolean;
    manifest: TemplateManifest;
    sections: ReadonlyMap<string, Located>;
}

interface LinkRequest {
    key: string;
    box: FrameBox;
    link: LinkValue | null;
}

export function RichBridge({ frame, scale, ready, writable, manifest, sections }: Props) {
    const store = useEditorStore();
    const t = useTranslations("composer.editor");
    const toast = useToast();
    const nameOf = useSectionName();
    const reasonText = useReasonText();
    const [request, setRequest] = useState<LinkRequest | null>(null);

    /** Formatted texts the merchant may write in place, sent whenever they change. */
    const rulesKey = useMemo(() => {
        const out: RichRule[] = [];
        if (!writable) return "[]";
        for (const { section } of sections.values()) {
            for (const field of manifest.sections[section.type]?.settings ?? []) {
                if (field.kind === "rich_text") {
                    out.push({ key: `${section.id}:${field.key}`, maxBlocks: field.maxBlocks, maxChars: field.maxChars });
                }
            }
        }
        return JSON.stringify(out);
    }, [sections, manifest, writable]);
    useEffect(() => {
        if (ready) store.frame.send({ kind: "rich-rules", rules: JSON.parse(rulesKey) as RichRule[] });
    }, [rulesKey, ready, store]);

    const latest = useRef({ sections, manifest, nameOf, reasonText, toast, t });
    useEffect(() => {
        latest.current = { sections, manifest, nameOf, reasonText, toast, t };
    });

    useEffect(() => {
        let steps = 0;
        const offCommit = store.frame.on("rich-commit", (message) => {
            const { sections, manifest, nameOf, reasonText, toast, t } = latest.current;
            const located = sections.get(message.id);
            const field = located
                ? (manifest.sections[located.section.type]?.settings.find((f) => f.key === message.field) as
                      | RichTextField
                      | undefined)
                : undefined;
            if (!located || field?.kind !== "rich_text") return;
            const current = (located.section.settings[field.key] as LocalizedRich | null | undefined) ?? null;
            const next = withLocaleDoc(current, message.locale, message.doc as never);
            /**
             * Typing coalesces into one undo step; a paste or a block / format change is a step of its
             * own, and the typing after it starts another.
             */
            if (message.boundary) steps += 1;
            const coalesceKey = `${message.id}:${field.key}:${message.boundary ? "b" : "t"}${steps}`;
            const reason = store.dispatch(
                { op: "setting", page: store.getState().page, id: message.id, key: field.key, value: next },
                t("history.richText", { name: nameOf(located.section) }),
                { coalesceKey },
            );
            if (reason) {
                toast({ tone: "error", title: t("toast.textInvalid", { reason: reasonText(reason) }) });
                /** The saved text goes back on the canvas (the writer adopts it). */
                store.frame.send({
                    kind: "patch",
                    patch: { riches: [{ key: `${message.id}:${field.key}`, value: current as Record<string, unknown> | null }] },
                });
            }
        });
        const offHistory = store.frame.on("rich-history", (message) => {
            if (message.action === "undo") store.undo();
            else store.redo();
        });
        const offLink = store.frame.on("rich-link", (message) => {
            const coerced = coerceLink(message.link);
            setRequest({ key: message.key, box: message.box, link: coerced.ok ? coerced.link : null });
        });
        return () => {
            offCommit();
            offHistory();
            offLink();
        };
    }, [store]);

    /** The writer's selection in the shell's viewport: the iframe's box plus the frame box, scaled. */
    const anchor = useMemo(() => {
        if (!request || !frame) return null;
        return {
            getBoundingClientRect: () => {
                const rect = frame.getBoundingClientRect();
                return DOMRect.fromRect({
                    x: rect.left + request.box.left * scale,
                    y: rect.top + request.box.top * scale,
                    width: request.box.width * scale,
                    height: request.box.height * scale,
                });
            },
        };
    }, [request, frame, scale]);

    const answer = (action: "set" | "remove" | "cancel", link?: LinkValue, label?: string) => {
        if (!request) return;
        store.frame.send({
            kind: "rich-link-set",
            key: request.key,
            action,
            ...(link ? { link: link as unknown as Record<string, unknown> } : {}),
            ...(label ? { label } : {}),
        });
        setRequest(null);
    };

    const pick = (link: LinkValue, target: LinkTarget | null) => {
        if (target) rememberTargets([target]);
        answer("set", link, target?.label);
    };

    return (
        <BasePopover.Root open={request !== null} onOpenChange={(open) => (open ? undefined : answer("cancel"))}>
            <BasePopover.Portal>
                <BasePopover.Positioner
                    anchor={anchor}
                    side="bottom"
                    align="center"
                    sideOffset={8}
                    collisionPadding={12}
                    className="z-toast"
                >
                    <BasePopover.Popup
                        finalFocus={() => frame}
                        className="overflow-hidden rounded-tile border border-divider bg-surface text-foreground shadow-popover outline-none motion-popover"
                        data-testid="composer-rich-link"
                    >
                        <BasePopover.Title className="sr-only">{t("rich.linkTitle")}</BasePopover.Title>
                        {request ? (
                            <Suspense fallback={<PanelFallback />}>
                                <LinkPickerPanel value={request.link} onPick={pick} onClose={() => answer("cancel")} />
                            </Suspense>
                        ) : null}
                        {request?.link ? (
                            <div className="border-t border-divider p-2">
                                <button
                                    type="button"
                                    onClick={() => answer("remove")}
                                    className={cn(
                                        "flex h-10 w-full items-center gap-2 rounded-control px-3 text-body text-danger-ink hover:bg-danger-soft",
                                        FOCUS_RING,
                                    )}
                                    data-testid="composer-rich-link-remove"
                                >
                                    <Unlink aria-hidden="true" className="size-4" />
                                    {t("rich.removeLink")}
                                </button>
                            </div>
                        ) : null}
                    </BasePopover.Popup>
                </BasePopover.Positioner>
            </BasePopover.Portal>
        </BasePopover.Root>
    );
}

function PanelFallback() {
    return (
        <div className="flex h-[min(32rem,70dvh)] w-[min(26rem,calc(100vw-2rem))] flex-col gap-2 p-3" aria-hidden="true">
            <Skeleton className="h-10 rounded-control" />
            {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-11 rounded-control" />
            ))}
        </div>
    );
}
