"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";

import { launchComposer, pageTarget } from "#/components/composer/launch-composer";
import { toast } from "#/components/ui/toast";
import { runWithToast } from "#/lib/mutation-toast";
import { storefrontPageUrl } from "#/lib/pages/page-helpers";
import { useDeletePage, useDuplicatePage, useRestorePage, useTrashPage } from "#/lib/queries/pages";
import { useShopInfo } from "#/lib/shop/shop-info-context";

/** The fallback storefront origin the admin was built with (`NEXT_PUBLIC_STOREFRONT_URL`); empty when unset. */
const STOREFRONT_ORIGIN = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "";

/**
 * The page actions the list rows and the settings header share: open in the Composer, view on the
 * store, duplicate, trash, restore and delete permanently. Each mutation reports through a toast;
 * trash and delete reject on failure so their confirm dialogs stay open.
 */
export function usePageActions() {
    const t = useTranslations("Pages.feedback");
    const locale = useLocale() as Locale;
    const duplicate = useDuplicatePage();
    const trash = useTrashPage();
    const restore = useRestorePage();
    const remove = useDeletePage();
    /** The shop's live origin (custom domain or platform subdomain), else the build-time one. */
    const origin = useShopInfo()?.storefrontUrl || STOREFRONT_ORIGIN;

    const editInComposer = useCallback((id: number) => launchComposer(pageTarget(id), locale), [locale]);

    /** The shopper URL of a live page in the admin's language; `null` when no storefront origin is known. */
    const storeUrl = useCallback((slug: string) => storefrontPageUrl(origin, slug, locale), [origin, locale]);

    const duplicatePage = useCallback(
        (id: number) => runWithToast(() => duplicate.mutateAsync(id), { success: t("duplicated"), error: t("duplicateFailed") }),
        [duplicate, t],
    );

    const trashPage = useCallback(
        (id: number) =>
            runWithToast(() => trash.mutateAsync(id), { success: t("trashed"), error: t("trashFailed") }, { rethrow: true }),
        [trash, t],
    );

    const restorePage = useCallback(
        (id: number) => runWithToast(() => restore.mutateAsync(id), { success: t("restored"), error: t("restoreFailed") }),
        [restore, t],
    );

    /** Rejects with the raw API error, so the dialog can read `E_PAGE_REFERENCED` and its references. */
    const deletePage = useCallback(
        async (id: number) => {
            await remove.mutateAsync(id);
            toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } });
        },
        [remove, t],
    );

    return { editInComposer, storeUrl, duplicatePage, trashPage, restorePage, deletePage, isDuplicating: duplicate.isPending };
}
