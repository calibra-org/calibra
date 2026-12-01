"use client";

import { pageView } from "@calibra/composer";
import { slidesFieldOf } from "@calibra/composer/bazaar";
import { ImagePlus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useEditorStore } from "../../state/context";
import type { EditorStore } from "../../state/store";
import { Spinner } from "../../ui";

import { addImages, slidesOf, slidesTarget } from "./actions";

/** The canvas iframe the shell renders (same origin, so its document is reachable from here). */
const CANVAS_SELECTOR = 'iframe[data-testid="composer-canvas"]';

interface DropTarget {
    sectionId: string;
    label: string;
    full: boolean;
    /** Viewport rectangle of the section (iframe offset included). */
    rect: { top: number; left: number; width: number; height: number };
}

/** A `display: contents` section wrapper has no box of its own: union its children's boxes. */
function sectionRect(element: Element): DOMRect | null {
    const boxes = [...element.children].map((child) => child.getBoundingClientRect()).filter((box) => box.width > 0);
    if (boxes.length === 0) {
        const own = element.getBoundingClientRect();
        return own.width > 0 ? own : null;
    }
    const top = Math.min(...boxes.map((box) => box.top));
    const left = Math.min(...boxes.map((box) => box.left));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    const right = Math.max(...boxes.map((box) => box.right));
    return new DOMRect(left, top, right - left, bottom - top);
}

function hasFiles(event: DragEvent): boolean {
    return Boolean(event.dataTransfer?.types.includes("Files"));
}

/**
 * Drop an image straight onto a banner section in the canvas to add it as a slide (spec §10.1). The
 * canvas is a same-origin iframe, so the shell listens to drag events on its document: over a
 * section whose type has a `slides` field, it draws a drop overlay above the iframe; on drop it
 * uploads the files through the editor BFF, appends the slides (adopting the legacy banners first)
 * and selects the section. Anything else dragged over the canvas is left alone. Nothing happens
 * while the editor is read-only.
 */
export function CanvasImageDrop() {
    const store = useEditorStore();
    const t = useTranslations("composer.sections.slides_editor");
    const tSections = useTranslations("composer.sections");
    const locale = useLocale();
    const [target, setTarget] = useState<DropTarget | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);
    const labels = useRef({ t, tSections, locale });
    useEffect(() => {
        labels.current = { t, tSections, locale };
    });

    useEffect(() => {
        let attached: Document | null = null;
        let frame: HTMLIFrameElement | null = null;

        const labelFor = (type: string) => {
            const name = type.replace(/^bazaar\./, "");
            const { tSections: ts } = labels.current;
            return ts.has(`${name}.label`) ? ts(`${name}.label`) : name;
        };

        const resolve = (event: DragEvent): DropTarget | null => {
            const node = (event.target as Element | null)?.closest?.("[data-cmp-id]");
            const id = node?.getAttribute("data-cmp-id");
            if (!node || !id || !frame) return null;
            const state = store.getState();
            if (!state.lock.held || state.lock.lost) return null;
            const found = slidesTarget(store, id);
            const type = Object.values(pageView(state.doc, state.page)?.zones ?? {})
                .flat()
                .find((section) => section.id === id)?.type;
            if (!found || !type || !slidesFieldOf(state.manifest.sections[type])) return null;
            const box = sectionRect(node);
            if (!box) return null;
            const offset = frame.getBoundingClientRect();
            return {
                sectionId: id,
                label: labelFor(type),
                full: !found.settings.source && slidesOf(found.settings).length >= found.field.max,
                rect: {
                    top: Math.max(offset.top, offset.top + box.top),
                    left: offset.left + box.left,
                    width: box.width,
                    height: Math.min(box.height, offset.bottom - Math.max(offset.top, offset.top + box.top)),
                },
            };
        };

        const onOver = (event: DragEvent) => {
            if (!hasFiles(event)) return;
            const next = resolve(event);
            if (!next) {
                setTarget(null);
                return;
            }
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = next.full ? "none" : "copy";
            setTarget((current) =>
                current?.sectionId === next.sectionId && current.rect.top === next.rect.top ? current : next,
            );
        };
        const onLeave = (event: DragEvent) => {
            if (event.relatedTarget === null) setTarget(null);
        };
        const onDrop = (event: DragEvent) => {
            if (!hasFiles(event)) return;
            const next = resolve(event);
            setTarget(null);
            if (!next) return;
            event.preventDefault();
            const files = [...(event.dataTransfer?.files ?? [])];
            void drop(store, next, files);
        };

        const drop = async (editor: EditorStore, at: DropTarget, files: File[]) => {
            const { t: tt, locale: lang } = labels.current;
            if (at.full) {
                setToast(tt("canvas_full", { section: at.label }));
                return;
            }
            setBusy(at.label);
            editor.select(at.sectionId);
            const result = await addImages(editor, at.sectionId, files, {
                locale: lang,
                altFallback: at.label,
                label: tt("add_label"),
            });
            setBusy(null);
            if (result.added > 0) setToast(tt("canvas_added", { count: result.added, section: at.label }));
            else if (result.skipped.some((skip) => skip.problem === "full")) setToast(tt("canvas_full", { section: at.label }));
            else if (result.skipped[0]) setToast(tt("upload_failed", { name: result.skipped[0].name }));
            else if (result.refused) setToast(tt(result.refused === "network" ? "network" : "refused"));
        };

        const detach = () => {
            if (!attached) return;
            attached.removeEventListener("dragover", onOver, true);
            attached.removeEventListener("dragleave", onLeave, true);
            attached.removeEventListener("drop", onDrop, true);
            attached = null;
        };
        const attach = () => {
            const next = document.querySelector<HTMLIFrameElement>(CANVAS_SELECTOR);
            if (next !== frame) {
                frame?.removeEventListener("load", attach);
                frame = next;
                frame?.addEventListener("load", attach);
            }
            const doc = frame?.contentDocument ?? null;
            if (doc === attached) return;
            detach();
            if (!doc) return;
            doc.addEventListener("dragover", onOver, true);
            doc.addEventListener("dragleave", onLeave, true);
            doc.addEventListener("drop", onDrop, true);
            attached = doc;
        };

        attach();
        const observer = new MutationObserver(attach);
        observer.observe(document.body, { childList: true, subtree: true });
        return () => {
            observer.disconnect();
            frame?.removeEventListener("load", attach);
            detach();
        };
    }, [store]);

    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(timer);
    }, [toast]);

    return createPortal(
        <>
            {target ? (
                <div
                    aria-hidden="true"
                    data-testid="canvas-drop-target"
                    className="pointer-events-none fixed z-overlay grid place-items-center rounded-card border-2 border-dashed border-accent bg-accent-soft/70"
                    style={target.rect}
                >
                    <span className="flex items-center gap-2 rounded-pill bg-surface px-3 py-1.5 text-body-sm font-bold text-accent-ink shadow-float">
                        <ImagePlus className="size-4" />
                        {target.full ? t("canvas_full", { section: target.label }) : t("canvas_drop", { section: target.label })}
                    </span>
                </div>
            ) : null}
            {busy || toast ? (
                <output className="fixed inset-x-0 bottom-4 z-toast mx-auto flex w-fit items-center gap-2 rounded-pill bg-toast px-4 py-2 text-body-sm text-toast-foreground shadow-float">
                    {busy ? <Spinner className="size-4" /> : null}
                    {busy ? t("uploading") : toast}
                </output>
            ) : null}
        </>,
        document.body,
    );
}
