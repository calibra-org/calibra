"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { displayLocalized, useEditingLocale } from "#/components/localized";
import { Button } from "#/components/ui/button";
import { Combobox, type ComboboxOption } from "#/components/ui/combobox";
import { Dialog } from "#/components/ui/dialog";
import { toast } from "#/components/ui/toast";
import { apiErrorMessage } from "#/lib/api-errors";
import { type AdminPostTag, fetchPostTags, useMergePostTag } from "#/lib/queries/post-taxonomy";

/**
 * «ادغام با…» (blog spec §5.5): pick another tag (searched on the server, the tag itself left out)
 * and move every post of `tag` to it; `tag` is then deleted. `initialTarget` preselects the tag a
 * rename collided with.
 */
export function MergeTagDialog({
    open,
    tag,
    initialTarget = null,
    onClose,
    onMerged,
}: {
    open: boolean;
    tag: AdminPostTag;
    initialTarget?: number | null;
    onClose: () => void;
    /** After a merge (the sheet of the merged tag closes, since that tag is gone). */
    onMerged?: (target: AdminPostTag) => void;
}) {
    const t = useTranslations("PostTags.merge");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const merge = useMergePostTag();
    const [target, setTarget] = useState<number | null>(initialTarget);
    const name = displayLocalized(tag.name, mainLocale, mainLocale);

    const search = useCallback(
        async (query: string): Promise<ComboboxOption[]> =>
            (await fetchPostTags(locale, query))
                .filter((row) => row.id !== tag.id)
                .map((row) => ({ id: row.id, label: displayLocalized(row.name, mainLocale, mainLocale) })),
        [locale, mainLocale, tag.id],
    );

    const apply = async () => {
        if (target === null) return;
        try {
            const into = await merge.mutateAsync({ id: tag.id, intoId: target });
            toast.add({
                title: t("done", { from: name, into: displayLocalized(into.name, mainLocale, mainLocale) }),
                timeout: 4000,
                data: { tone: "success" },
            });
            onMerged?.(into);
            onClose();
        } catch (error) {
            toast.add({ title: apiErrorMessage(error) ?? tc("saveFailed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next && !merge.isPending) onClose();
            }}
            title={t("title", { name })}
            description={t("body", { name })}
            footer={
                <>
                    <Button variant="outline" disabled={merge.isPending} onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={() => void apply()}
                        disabledReason={target === null ? t("targetRequired") : undefined}
                        isLoading={merge.isPending}
                        data-testid="post-tag-merge-apply"
                    >
                        {t("confirm")}
                    </Button>
                </>
            }
        >
            <Combobox
                value={target}
                onValueChange={(next) => setTarget(typeof next === "number" ? next : null)}
                onSearch={search}
                preload
                labels={{ placeholder: t("placeholder"), search: t("search"), empty: t("empty") }}
            />
        </Dialog>
    );
}
