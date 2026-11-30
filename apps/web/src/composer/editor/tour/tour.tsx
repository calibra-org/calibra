"use client";

import { Popover } from "@base-ui/react/popover";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useEditorUi } from "../panels/editor-ui";
import { useEditor } from "../state/context";
import { Button, cn, FOCUS_RING } from "../ui";

/**
 * The first-run tour: four short anchored popovers (select a section → "+" to add → drag in the
 * outline → publish), next / back / skip, Escape closes. Shown once per browser (remembered in
 * `localStorage`, guarded), re-openable from the top bar's menu. Each step anchors to the element
 * carrying its `data-tour` mark; a step whose anchor is not on screen (the outline on a phone-sized
 * editor) anchors to the canvas instead.
 */
const STORAGE_KEY = "calibra.composer.tour.v1";
const STEPS = ["select", "insert", "outline", "publish"] as const;
type Step = (typeof STEPS)[number];

function seen(): boolean {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === "done";
    } catch {
        return true;
    }
}

function remember() {
    try {
        window.localStorage.setItem(STORAGE_KEY, "done");
    } catch {
        /** Storage unavailable: the tour may show again next time, which is harmless. */
    }
}

type Anchor = Element | { getBoundingClientRect: () => DOMRect };

/** A large anchor (the canvas) is pointed at near its top centre, so the popover stays on screen. */
function anchorFor(step: Step): Anchor | null {
    const visible = [...document.querySelectorAll(`[data-tour="${step}"]`)].find((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    });
    const element = visible ?? document.querySelector('[data-tour="select"]');
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (rect.height < window.innerHeight * 0.5) return element;
    return { getBoundingClientRect: () => new DOMRect(rect.left + rect.width / 2, rect.top + 96, 0, 0) };
}

/** Opens the tour once on a first visit (after the canvas has painted), only for an editor who can edit. */
export function useFirstRunTour() {
    const ui = useEditorUi();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const { setTourOpen } = ui;
    useEffect(() => {
        if (!writable || seen()) return;
        const timer = setTimeout(() => setTourOpen(true), 900);
        return () => clearTimeout(timer);
    }, [writable, setTourOpen]);
}

export function Tour() {
    const t = useTranslations("composer.editor.tour");
    const ui = useEditorUi();
    const [index, setIndex] = useState(0);
    const nextRef = useRef<HTMLButtonElement | null>(null);
    const step = STEPS[index]!;

    const close = () => {
        remember();
        ui.setTourOpen(false);
        setIndex(0);
    };
    const last = index === STEPS.length - 1;

    return (
        <Popover.Root open={ui.tourOpen} onOpenChange={(open) => !open && close()} modal="trap-focus">
            <Popover.Portal>
                <Popover.Positioner
                    anchor={() => anchorFor(step)}
                    side={step === "outline" ? "inline-end" : "bottom"}
                    sideOffset={10}
                    collisionPadding={16}
                    className="z-toast"
                >
                    <Popover.Popup
                        initialFocus={nextRef}
                        className="w-80 max-w-[calc(100vw-2rem)] rounded-tile border border-divider bg-surface p-4 text-foreground shadow-float outline-none motion-popover"
                        data-testid="composer-tour"
                    >
                        <Popover.Arrow className="data-[side=bottom]:-top-2 data-[side=top]:-bottom-2">
                            <span className="block size-3 rotate-45 border-s border-t border-divider bg-surface" />
                        </Popover.Arrow>
                        <p className="text-caption font-bold text-accent-ink">
                            {t("step", { current: index + 1, total: STEPS.length })}
                        </p>
                        <Popover.Title className="mt-1 text-title-sm font-bold">{t(`${step}.title`)}</Popover.Title>
                        <Popover.Description className="mt-1.5 text-body leading-7 text-muted-foreground">
                            {t(`${step}.body`)}
                        </Popover.Description>
                        <div className="mt-4 flex items-center gap-2">
                            <div className="flex gap-1" aria-hidden="true">
                                {STEPS.map((candidate, at) => (
                                    <span
                                        key={candidate}
                                        className={cn(
                                            "h-1.5 rounded-pill transition-[width,background-color] duration-200",
                                            at === index ? "w-4 bg-accent" : "w-1.5 bg-border",
                                        )}
                                    />
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={close}
                                className={cn(
                                    "ms-auto rounded-control px-2 py-1 text-body-sm text-muted-foreground hover:text-foreground",
                                    FOCUS_RING,
                                )}
                            >
                                {t("skip")}
                            </button>
                            {index > 0 ? (
                                <Button size="sm" variant="ghost" onClick={() => setIndex(index - 1)}>
                                    {t("back")}
                                </Button>
                            ) : null}
                            <Button
                                ref={nextRef}
                                size="sm"
                                onClick={() => (last ? close() : setIndex(index + 1))}
                                data-testid="composer-tour-next"
                            >
                                {last ? t("done") : t("next")}
                            </Button>
                        </div>
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}
