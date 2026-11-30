"use client";

import { ImageOff, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { useEditorStore } from "../../state/context";
import { Button, cn, IconButton, Spinner } from "../../ui";

import { loadLibrary, type UploadedImage } from "./media";

/**
 * The shop's image library, inline under the slot that opened it (no nested overlay inside the
 * settings popover): newest first, 24 at a time, "more" for the next page. Picking an image hands its
 * id to the slot; the library only ever lists this shop's media (the API is tenant-scoped).
 */
export function MediaLibrary({ onPick, onClose }: { onPick: (image: UploadedImage) => void; onClose: () => void }) {
    const t = useTranslations("composer.sections.slides_editor");
    const store = useEditorStore();
    const [items, setItems] = useState<UploadedImage[]>([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");

    useEffect(() => {
        let active = true;
        void loadLibrary(store.api, page).then((result) => {
            if (!active) return;
            if (!result) {
                setState("error");
                return;
            }
            setItems((current) => {
                const seen = new Set(current.map((item) => item.id));
                return [...current, ...result.items.filter((item) => !seen.has(item.id))];
            });
            setHasMore(result.hasMore);
            setState("ready");
        });
        return () => {
            active = false;
        };
    }, [store, page]);

    return (
        <section
            aria-label={t("library_title")}
            className="flex flex-col gap-2 rounded-card border border-border bg-muted p-2"
            data-testid="slides-library"
        >
            <header className="flex items-center justify-between gap-2">
                <h4 className="text-body-sm font-bold">{t("library_title")}</h4>
                <IconButton label={t("library_close")} size="sm" onClick={onClose}>
                    <X className="size-4" />
                </IconButton>
            </header>
            {state === "error" ? <p className="text-body-sm text-danger-ink">{t("network")}</p> : null}
            {state === "ready" && items.length === 0 ? (
                <p className="flex items-center gap-2 py-4 text-body-sm text-muted-foreground">
                    <ImageOff aria-hidden="true" className="size-4" />
                    {t("library_empty")}
                </p>
            ) : null}
            <ul className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto">
                {items.map((item) => (
                    <li key={item.id}>
                        <button
                            type="button"
                            onClick={() => onPick(item)}
                            title={item.filename}
                            className={cn(
                                "block aspect-square w-full overflow-hidden rounded-control border border-border bg-surface",
                                "hover:ring-2 hover:ring-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            )}
                        >
                            {/* oxlint-disable-next-line nextjs/no-img-element -- editor-only thumbnail of the shop's own media URL; next/image adds nothing in a lazily loaded editor panel */}
                            <img
                                src={item.info.thumb ?? item.info.url}
                                alt={item.filename}
                                className="size-full object-cover"
                                loading="lazy"
                            />
                        </button>
                    </li>
                ))}
            </ul>
            {state === "loading" ? <Spinner className="mx-auto size-5" /> : null}
            {hasMore && state === "ready" ? (
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        setState("loading");
                        setPage((current) => current + 1);
                    }}
                >
                    {t("library_more")}
                </Button>
            ) : null}
        </section>
    );
}
