"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import { launchComposer } from "#/components/composer/launch-composer";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Switch } from "#/components/ui/switch";
import { Info, Palette } from "#/icons";
import { runWithToast } from "#/lib/mutation-toast";
import { groupReferences, linkedFromFooter } from "#/lib/pages/page-helpers";
import { type AdminPage, type PageReference, usePageVisibility } from "#/lib/queries/pages";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";

/**
 * "Visible on store" (spec §2.6, §8): the one settle-then-persist control on the settings page.
 * Off until the page was published once (the API answers `E_PAGE_NEVER_PUBLISHED`). While shown and
 * linked from elsewhere it says that hiding also hides those links. After the first publish, while
 * the footer does not link to the page, a tip offers to open the footer in the Composer.
 */
export function VisibilitySection({
    page,
    references,
    composable,
}: {
    page: AdminPage;
    references: readonly PageReference[] | undefined;
    composable: boolean;
}) {
    const t = useTranslations("Pages.visibility");
    const id = useId();
    const locale = useLocale();
    const visibility = usePageVisibility(page.id);
    const neverPublished = page.published_at === null;
    const trashed = page.deleted_at !== null;
    const { pending, setPending } = useSettleMutation({
        committedValue: page.visible,
        mutate: (next: boolean) => runWithToast(() => visibility.mutateAsync(next), { error: t("failed") }, { rethrow: true }),
    });
    const places = references === undefined ? 0 : groupReferences(references).length;
    const showFooterTip = composable && !trashed && !neverPublished && references !== undefined && !linkedFromFooter(references);

    return (
        <div className="flex flex-col gap-3">
            <SettingRow
                htmlFor={id}
                label={t("label")}
                hint={visibilityHint({ trashed, neverPublished, shown: pending }, t)}
                control={
                    <Switch
                        id={id}
                        checked={pending && !trashed}
                        disabled={neverPublished || trashed}
                        onCheckedChange={(next) => setPending(next)}
                        aria-describedby={`${id}-hint`}
                        data-testid="page-visible-switch"
                    />
                }
            />
            {pending && places > 0 && !trashed ? (
                <p className="flex items-start gap-2 text-muted-foreground text-meta">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {t("hideWarning", { count: places })}
                </p>
            ) : null}
            {showFooterTip ? (
                <div className="flex flex-col gap-2 rounded-md border border-info-border bg-info-subtle px-3 py-2.5 text-ui">
                    <span>{t("footerTip")}</span>
                    {/** A button, not `CustomizeShopForm`: this card sits inside the record page's `<form>`, and forms never nest. */}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-fit gap-2"
                        onClick={() => launchComposer("home", locale)}
                    >
                        <Palette className="size-4" aria-hidden="true" />
                        {t("openFooter")}
                    </Button>
                </div>
            ) : null}
        </div>
    );
}

/** The line under the switch: trash and never-published explain why it is off, else what it does. */
function visibilityHint(
    state: { trashed: boolean; neverPublished: boolean; shown: boolean },
    t: (key: string) => string,
): string {
    if (state.trashed) return t("trashed");
    if (state.neverPublished) return t("neverPublished");
    return state.shown ? t("shownHint") : t("hiddenHint");
}
