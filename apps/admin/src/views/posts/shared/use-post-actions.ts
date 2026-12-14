"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";

import { useEditingLocale } from "#/components/localized";
import { toast } from "#/components/ui/toast";
import { apiErrorMessage } from "#/lib/api-errors";
import { runWithToast } from "#/lib/mutation-toast";
import { referencePlaces, referencesFromError } from "#/lib/posts/post-helpers";
import { useDeletePost, useDuplicatePost, usePinPost, useRestorePost, useTrashPost } from "#/lib/queries/posts";

/**
 * The post actions the list rows share: duplicate, pin / unpin, trash, restore and delete
 * permanently. Each mutation reports through a toast; trash and delete reject on failure so their
 * confirm dialogs stay open.
 */
export function usePostActions() {
    const t = useTranslations("Posts");
    const locale = useLocale();
    const { mainLocale } = useEditingLocale();
    const duplicate = useDuplicatePost();
    const pin = usePinPost();
    const trash = useTrashPost();
    const restore = useRestorePost();
    const remove = useDeletePost();

    const duplicatePost = useCallback(
        (id: number) =>
            runWithToast(() => duplicate.mutateAsync(id), {
                success: t("feedback.duplicated"),
                error: t("feedback.duplicateFailed"),
            }),
        [duplicate, t],
    );

    const setPinned = useCallback(
        (id: number, pinned: boolean) =>
            runWithToast(() => pin.mutateAsync({ id, pinned }), {
                success: pinned ? t("feedback.pinned") : t("feedback.unpinned"),
                error: t("feedback.pinFailed"),
            }),
        [pin, t],
    );

    const trashPost = useCallback(
        (id: number) =>
            runWithToast(
                () => trash.mutateAsync(id),
                { success: t("feedback.trashed"), error: t("feedback.trashFailed") },
                { rethrow: true },
            ),
        [trash, t],
    );

    const restorePost = useCallback(
        (id: number) =>
            runWithToast(() => restore.mutateAsync(id), { success: t("feedback.restored"), error: t("feedback.restoreFailed") }),
        [restore, t],
    );

    /** A post something still links to is refused (409 `E_POST_REFERENCED`): the toast names those places. */
    const deletePost = useCallback(
        async (id: number) => {
            try {
                await remove.mutateAsync(id);
                toast.add({ title: t("feedback.deleted"), timeout: 2500, data: { tone: "success" } });
            } catch (error) {
                const references = referencesFromError(error);
                const separator = locale === "fa" ? "، " : ", ";
                toast.add({
                    title: t("feedback.deleteFailed"),
                    description:
                        references !== null
                            ? t("dialogs.deleteLinked", { places: referencePlaces(references, mainLocale).join(separator) })
                            : apiErrorMessage(error),
                    timeout: 6000,
                    data: { tone: "error" },
                });
                throw error;
            }
        },
        [remove, t, mainLocale, locale],
    );

    return { duplicatePost, setPinned, trashPost, restorePost, deletePost };
}
