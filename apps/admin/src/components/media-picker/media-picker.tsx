"use client";

import { preloadModule, useLazyModule } from "@raayti/panel-kit/lazy-module";
import { useTranslations } from "next-intl";
import { type ComponentType, useEffect, useRef } from "react";

import type { MediaScope } from "#/components/media-library/library-model";
import { DialogContent, DialogRoot, DialogTitle } from "#/components/ui/dialog";
import { Skeleton } from "#/components/ui/skeleton";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import type { MediaAccept, MediaPickerMode } from "./selection-model";

export interface MediaPickerProps {
    open: boolean;
    mode: MediaPickerMode;
    /** Currently-attached media ids — preselected when the picker opens. Single mode reads index 0. */
    value: number | number[] | null;
    onOpenChange: (next: boolean) => void;
    /** Resolves with the operator's selection on confirm. Single mode emits one row, multi an array (in selection order). */
    onSelect: (selection: AdminMedia | AdminMedia[]) => void;
    /**
     * What the consumer takes (default `any`). `image` locks the type filter to images, the upload's
     * file chooser to images, and drops other files with a toast: galleries, image fields, the
     * description's images.
     */
    accept?: MediaAccept;
    /**
     * Where the picker opens: a folder or smart group (`{ kind: "group", group: "products" }`). Left
     * out, it opens where the operator looked last in this tab, else on every file.
     */
    initialScope?: MediaScope;
    /** Overrides the dialog title («انتخاب رسانه» / «انتخاب رسانه‌ها»). */
    title?: string;
}

/** The library itself loads apart from the shell (see `media-picker-body.tsx`). */
const loadBody = () => import("./media-picker-body").then((module) => module.MediaPickerBody);

/**
 * The media library in "choose" mode («انتخاب رسانه‌ها»), built from the same parts as `/media`:
 *
 * - **Rail** at the inline start: everything, unfiled, the smart groups and the owner's folders, with
 *   the exact counts of `GET media/overview` (read-only here; a select on phones, inside the toolbar).
 * - **Toolbar**: search, type (locked when the consumer takes one kind), the Jalali date menu, sort,
 *   the active filters as chips, and «انتخاب همه» over the loaded tiles in multi mode.
 * - **Grid** with the library's keyboard roving: Enter picks at once in single mode (or toggles in
 *   multi mode), Space or the eye button previews in the library's lightbox, a double click picks.
 *   "Load more" fetches the next page (`useInfiniteListQuery`), never a bigger `limit`.
 * - **Selection** is an ordered id list that survives folder, filter and search changes; multi mode
 *   numbers the tiles, and the footer's tray and «انتخاب‌شده‌ها (N)» review it.
 * - **Upload** (the header button, or a drop anywhere on the grid) files into the folder on screen
 *   and selects what lands.
 *
 * This shell is all a form ships in its first load: the body downloads once the form has mounted
 * (so it is there by the time the picker opens) and mounts with the dialog. The dialog's size is
 * fixed, so nothing shifts while the body, pages, filters and uploads arrive.
 */
export function MediaPicker(props: MediaPickerProps) {
    const { open, onOpenChange } = props;
    const popupRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        void preloadModule(loadBody)?.catch(() => undefined);
    }, []);
    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent
                ref={popupRef}
                hideClose
                data-slot="media-picker"
                /** Land in the search box (the file input in the header is hidden). */
                initialFocus={() => popupRef.current?.querySelector<HTMLElement>("input:not([type='file'])") ?? true}
                className={cn(
                    "max-w-[78rem] gap-0 overflow-hidden p-0",
                    "h-[min(52rem,calc(100dvh-2.5rem))] max-sm:h-[calc(100dvh-1rem)] max-sm:max-h-[calc(100dvh-1rem)] max-sm:w-[calc(100%-1rem)]",
                )}
            >
                <PickerBody {...props} />
            </DialogContent>
        </DialogRoot>
    );
}

function PickerBody(props: MediaPickerProps) {
    const Body = useLazyModule<ComponentType<MediaPickerProps>>(loadBody);
    if (Body === undefined) return <PickerPlaceholder title={props.title} mode={props.mode} />;
    return <Body {...props} />;
}

/** The body's frame while it downloads: the same header, rail, grid and footer boxes. */
function PickerPlaceholder({ title, mode }: Pick<MediaPickerProps, "title" | "mode">) {
    const t = useTranslations("MediaPicker");
    return (
        <>
            <header className="flex h-12 shrink-0 items-center border-border border-b ps-4 pe-2">
                <DialogTitle className="min-w-0 flex-1 truncate font-semibold text-body">
                    {title ?? (mode === "multiple" ? t("titleMultiple") : t("titleSingle"))}
                </DialogTitle>
            </header>
            <div className="flex min-h-0 flex-1" aria-busy="true">
                <div className="hidden w-56 shrink-0 flex-col gap-1 border-border-subtle border-e p-2 md:flex">
                    {Array.from({ length: 6 }, (_, i) => (
                        // oxlint-disable-next-line react/no-array-index-key -- fixed-length skeleton placeholder
                        <Skeleton key={i} className="h-8 rounded-md" />
                    ))}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-3 p-3">
                    <Skeleton className="h-7 rounded-md" />
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                        {Array.from({ length: 10 }, (_, i) => (
                            // oxlint-disable-next-line react/no-array-index-key -- fixed-length skeleton placeholder
                            <Skeleton key={i} className="aspect-square rounded-lg" />
                        ))}
                    </div>
                </div>
            </div>
            <footer className="h-14 shrink-0 border-border border-t" />
        </>
    );
}
