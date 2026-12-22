"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Dialog } from "#/components/ui/dialog";
import { FileText, Info } from "#/icons";
import { readablePagePath } from "#/lib/pages/page-helpers";
import type { AdminPagePreset } from "#/lib/queries/pages";
import { cn } from "#/lib/utils";
import { PRESET_ICONS } from "#/views/pages/shared/preset-icons";

export interface RecommendedPagesDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Every recommended preset of the template, frozen when the dialog opened (`OverlayTarget`). */
    presets: readonly AdminPagePreset[];
    /** Creates the ticked presets; resolves `true` to close, `false` to stay open (already reported). */
    onCreate: (keys: readonly string[]) => Promise<boolean>;
}

/**
 * The preview before «ساخت صفحه‌های پیشنهادی» writes anything: every recommended page with what it
 * starts with and the address it will get. Missing pages start ticked; pages the shop already has
 * are listed, but locked, so the owner sees the whole set. Nothing is created until they confirm.
 */
export function RecommendedPagesDialog({ open, onOpenChange, presets, onCreate }: RecommendedPagesDialogProps) {
    const t = useTranslations("Pages.recommendedDialog");
    const reasons = useTranslations("Common.reasons");
    const tc = useTranslations("Pages.create");
    const available = presets.filter((preset) => !preset.exists);
    const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(available.map((preset) => preset.key)));
    const [pending, setPending] = useState(false);

    const allPicked = available.length > 0 && picked.size === available.length;
    const toggle = (key: string, on: boolean) =>
        setPicked((current) => {
            const next = new Set(current);
            if (on) next.add(key);
            else next.delete(key);
            return next;
        });
    const toggleAll = () => setPicked(allPicked ? new Set() : new Set(available.map((preset) => preset.key)));
    const legalPicked = presets.some((preset) => preset.legal && picked.has(preset.key));

    const create = async () => {
        setPending(true);
        const keys = presets.filter((preset) => picked.has(preset.key)).map((preset) => preset.key);
        const done = await onCreate(keys);
        setPending(false);
        if (done) onOpenChange(false);
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!pending) onOpenChange(next);
            }}
            size="lg"
            title={t("title")}
            description={t("description")}
            footer={
                <>
                    <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={() => void create()}
                        disabledReason={picked.size === 0 ? reasons("selectOne") : undefined}
                        isLoading={pending}
                        data-testid="pages-recommended-confirm"
                    >
                        {picked.size === 0 ? t("createNone") : t("create", { count: picked.size })}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3 text-meta text-muted-foreground">
                    <span>{t("selected", { selected: picked.size, total: available.length })}</span>
                    {available.length > 1 ? (
                        <button
                            type="button"
                            onClick={toggleAll}
                            className="rounded-sm text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                            {allPicked ? t("selectNone") : t("selectAll")}
                        </button>
                    ) : null}
                </div>
                <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border">
                    {presets.map((preset) => {
                        const Icon = PRESET_ICONS[preset.key] ?? FileText;
                        const checked = !preset.exists && picked.has(preset.key);
                        return (
                            <li key={preset.key}>
                                <label
                                    className={cn(
                                        "flex items-start gap-3 px-3 py-2.5 transition-colors",
                                        preset.exists ? "cursor-default opacity-60" : "cursor-pointer hover:bg-accent",
                                        checked && "bg-selected hover:bg-selected",
                                    )}
                                >
                                    <Checkbox
                                        className="mt-1"
                                        checked={checked}
                                        disabled={preset.exists || pending}
                                        onCheckedChange={(on) => toggle(preset.key, on === true)}
                                    />
                                    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-secondary text-muted-foreground">
                                        <Icon className="size-4" aria-hidden="true" />
                                    </span>
                                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-medium text-foreground text-ui">{preset.title.fa}</span>
                                            {preset.legal ? <Badge variant="outline">{tc("legalBadge")}</Badge> : null}
                                            {preset.exists ? <Badge variant="secondary">{t("exists")}</Badge> : null}
                                        </span>
                                        <span className="text-meta text-muted-foreground">{tc(`presets.${preset.key}`)}</span>
                                        {preset.slug !== "" ? (
                                            <span className="truncate text-faint text-micro">
                                                <bdi dir="ltr">{readablePagePath(preset.slug)}</bdi>
                                            </span>
                                        ) : null}
                                    </span>
                                </label>
                            </li>
                        );
                    })}
                </ul>
                <p className="flex items-start gap-2 text-meta text-muted-foreground">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{legalPicked ? `${t("draftNote")} ${tc("legalHint")}` : t("draftNote")}</span>
                </p>
            </div>
        </Dialog>
    );
}
