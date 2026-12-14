"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";

import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Textarea } from "#/components/ui/textarea";

import type { ImageAlign, ImageSize } from "./model";

/** What the dialog edits; `src` is only shown. */
export interface ImageDetails {
    src: string;
    alt: string;
    caption: string;
    size: ImageSize;
    align: ImageAlign;
}

export interface ImageDetailsDialogProps {
    open: boolean;
    /** `insert`: a library pick about to be placed; `edit`: an image already in the text. */
    mode: "insert" | "edit";
    initial: ImageDetails;
    onSubmit: (details: ImageDetails) => void;
    onClose: () => void;
    /** The text direction: names the logical places (start = right in Persian). */
    dir: "ltr" | "rtl";
    /** The longest alt text and caption the preset stores (the post's server caps); a longer seed is cut. */
    caps?: ImageTextCaps;
}

/** Character caps on an image's alt text and caption. */
export interface ImageTextCaps {
    alt: number;
    caption: number;
}

/** `value` cut to `max` characters (whole code points), or as is without a cap. */
function capped(value: string, max: number | undefined): string {
    return max === undefined ? value : Array.from(value).slice(0, max).join("");
}

/**
 * Alt text, caption, size and place of one image. Alt text is required (the image's description for
 * screen readers and search engines), so the dialog does not close without it; the caption is
 * optional. Opened when a picked image is inserted, from the image's bubble menu, and from the
 * «متن جایگزین ندارد» chip an uploaded image carries until it has one.
 */
export function ImageDetailsDialog({ open, mode, initial, onSubmit, onClose, dir, caps }: ImageDetailsDialogProps) {
    const t = useTranslations("RichTextEditor");
    const altId = useId();
    const altHelpId = useId();
    const altErrorId = useId();
    const captionId = useId();
    const [details, setDetails] = useState(() => ({
        ...initial,
        alt: capped(initial.alt, caps?.alt),
        caption: capped(initial.caption, caps?.caption),
    }));
    const [missingAlt, setMissingAlt] = useState(false);
    const formId = useId();

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        /** Keep the submit inside the dialog: React bubbles it into the product form through the portal. */
        event.stopPropagation();
        const alt = details.alt.trim();
        if (alt === "") {
            setMissingAlt(true);
            document.getElementById(altId)?.focus();
            return;
        }
        onSubmit({ ...details, alt, caption: details.caption.trim() });
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title={mode === "insert" ? t("imageInsertTitle") : t("imageEditTitle")}
            size="lg"
            footer={
                <>
                    <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                        {t("cancel")}
                    </Button>
                    <Button type="submit" form={formId} variant="primary" size="sm">
                        {mode === "insert" ? t("imageInsert") : t("imageSave")}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} className="grid gap-5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                <div className="flex items-start justify-center self-start overflow-hidden rounded-md bg-inset">
                    {/* oxlint-disable-next-line nextjs/no-img-element -- a media-bucket URL previewed at its own size; next/image remote patterns are per-deploy */}
                    <img src={details.src} alt="" className="max-h-56 w-auto max-w-full object-contain" />
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={altId} className="font-medium text-foreground text-ui">
                            {t("imageAlt")} <span className="text-required">*</span>
                        </label>
                        <Input
                            id={altId}
                            dir="auto"
                            autoComplete="off"
                            value={details.alt}
                            maxLength={caps?.alt}
                            aria-required="true"
                            aria-invalid={missingAlt || undefined}
                            aria-describedby={missingAlt ? altErrorId : altHelpId}
                            onChange={(event) => {
                                setDetails((current) => ({ ...current, alt: event.target.value }));
                                setMissingAlt(false);
                            }}
                        />
                        {missingAlt ? (
                            <p id={altErrorId} role="alert" className="text-danger text-meta">
                                {t("imageAltRequired")}
                            </p>
                        ) : (
                            <p id={altHelpId} className="text-meta text-muted-foreground">
                                {t("imageAltHelp")}
                            </p>
                        )}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={captionId} className="font-medium text-foreground text-ui">
                            {t("imageCaption")}
                        </label>
                        <Textarea
                            id={captionId}
                            dir="auto"
                            rows={2}
                            value={details.caption}
                            maxLength={caps?.caption}
                            onChange={(event) => setDetails((current) => ({ ...current, caption: event.target.value }))}
                        />
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-4">
                        <div className="flex flex-col gap-1.5">
                            <span className="font-medium text-foreground text-ui">{t("imageSize")}</span>
                            <SegmentedControl
                                aria-label={t("imageSize")}
                                value={details.size}
                                onValueChange={(size: ImageSize) => setDetails((current) => ({ ...current, size }))}
                            >
                                <SegmentedControlItem value="small">{t("imageSizeSmall")}</SegmentedControlItem>
                                <SegmentedControlItem value="medium">{t("imageSizeMedium")}</SegmentedControlItem>
                                <SegmentedControlItem value="full">{t("imageSizeFull")}</SegmentedControlItem>
                            </SegmentedControl>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <span className="font-medium text-foreground text-ui">{t("imageAlign")}</span>
                            <SegmentedControl
                                aria-label={t("imageAlign")}
                                value={details.align}
                                onValueChange={(align: ImageAlign) => setDetails((current) => ({ ...current, align }))}
                            >
                                <SegmentedControlItem value="start">
                                    {t(dir === "ltr" ? "sideLeft" : "sideRight")}
                                </SegmentedControlItem>
                                <SegmentedControlItem value="center">{t("sideCenter")}</SegmentedControlItem>
                                <SegmentedControlItem value="end">
                                    {t(dir === "ltr" ? "sideRight" : "sideLeft")}
                                </SegmentedControlItem>
                            </SegmentedControl>
                        </div>
                    </div>
                </div>
            </form>
        </Dialog>
    );
}
