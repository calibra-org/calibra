"use client";

import { useTranslations } from "next-intl";

import { useEditor, useEditorStore } from "../state/context";
import { splitView } from "../state/page-target";
import { Button, Dialog } from "../ui";

/**
 * The open content page was moved to the trash or deleted in the admin while the editor had it
 * open (a write answered `E_PAGE_TRASHED` / `E_PAGE_NOT_FOUND`): its autosave has stopped. A
 * blocking dialog says so and offers the way out (back to the home page) plus the merchant's
 * unsaved body as a JSON download, so nothing typed is lost silently.
 */
export function PageGoneDialog() {
    const t = useTranslations("composer.editor.pages.gone");
    const store = useEditorStore();
    const gone = useEditor((s) => s.pageTarget?.gone ?? null);

    const download = () => {
        const state = store.getState();
        const page = splitView(state.doc).page;
        const blob = new Blob([JSON.stringify({ page_id: state.pageTarget?.id, page }, null, 2)], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `page-${state.pageTarget?.id ?? "draft"}.json`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const home = async () => {
        store.clearNotice();
        await store.openTarget({ kind: "fixed", key: "home" });
        const url = new URL(window.location.href);
        url.searchParams.set("page", "home");
        window.history.replaceState(window.history.state, "", url);
    };

    return (
        <Dialog
            open={gone !== null}
            title={gone === "deleted" ? t("deletedTitle") : t("trashedTitle")}
            size="sm"
            footer={
                <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" onClick={download}>
                        {t("download")}
                    </Button>
                    <Button onClick={() => void home()} data-testid="composer-page-gone-home">
                        {t("home")}
                    </Button>
                </div>
            }
        >
            <p className="p-4 text-body leading-7">{gone === "deleted" ? t("deletedBody") : t("trashedBody")}</p>
        </Dialog>
    );
}
