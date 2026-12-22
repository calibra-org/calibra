"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { toast } from "#/components/ui/toast";
import { Settings2 } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { useSettingsGroup, useUpdateSettingsGroup } from "#/lib/queries/settings-groups";

type Moderation = "hold" | "publish";
const MODES: readonly Moderation[] = ["hold", "publish"];

/** The stored mode; anything unknown reads as the safe default, `hold`. */
function moderationOf(value: unknown): Moderation {
    return value === "publish" ? "publish" : "hold";
}

/**
 * The comments page's «تنظیمات دیدگاه‌ها» (header action): whether a shopper's new comment waits
 * for a moderator (`hold`, the default) or appears at once (`publish`), the `blog` settings group's
 * `comments_moderation`. A discrete choice with a save button, so the dialog commits once.
 */
export function ModerationSettingsButton() {
    const t = useTranslations("PostComments.settings");
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button type="button" size="sm" onClick={() => setOpen(true)}>
                <Settings2 aria-hidden="true" />
                {t("open")}
            </Button>
            <OverlayTarget target={open ? "moderation" : null}>
                {(_, { open: shown }) => <ModerationDialog open={shown} onClose={() => setOpen(false)} />}
            </OverlayTarget>
        </>
    );
}

function ModerationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const t = useTranslations("PostComments.settings");
    const reasons = useTranslations("Common.reasons");
    const tc = useTranslations("Common");
    const group = useSettingsGroup("blog");
    const update = useUpdateSettingsGroup("blog");
    const saved = moderationOf(group.data?.values.comments_moderation);
    const [choice, setChoice] = useState<Moderation | null>(null);
    const value = choice ?? saved;

    const save = async () => {
        if (value === saved) {
            onClose();
            return;
        }
        try {
            await update.mutateAsync({ comments_moderation: value });
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            onClose();
        } catch (error) {
            toast.add({ title: apiErrorMessage(error) ?? tc("saveFailed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={t("title")}
            description={t("description")}
            isLoading={group.isPending}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={onClose} disabled={update.isPending}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        isLoading={update.isPending}
                        disabledReason={group.data !== undefined ? undefined : reasons(group.isError ? "loadFailed" : "loading")}
                        onClick={() => void save()}
                    >
                        {t("save")}
                    </Button>
                </>
            }
        >
            <RadioGroup value={value} onValueChange={(next) => setChoice(moderationOf(next))} className="gap-2">
                {MODES.map((mode) => (
                    <RadioCard key={mode} value={mode} className="items-start py-2.5" data-testid={`comments-moderation-${mode}`}>
                        <span className="flex min-w-0 flex-col gap-0.5">
                            <span className="font-medium text-foreground text-ui">{t(`${mode}.label`)}</span>
                            <span className="text-meta text-muted-foreground">{t(`${mode}.hint`)}</span>
                        </span>
                    </RadioCard>
                ))}
            </RadioGroup>
        </Dialog>
    );
}
