"use client";

import { pageView } from "@calibra/composer";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { focusTargetFor } from "../a11y/focus";
import { useSectionName } from "../a11y/labels";
import { useEditorUi } from "../panels/editor-ui";
import { useEditorStore } from "../state/context";
import { Button, Dialog } from "../ui";

import { useSectionCommands } from "./use-section-commands";

/** What the delete confirmation was opened for: the section, and the control that asked (focus returns there on cancel). */
export interface RemoveRequest {
    id: string;
    opener: HTMLElement | null;
}

/**
 * "Delete «Best sellers»?" before a section is removed (toolbar, outline row, Delete key). Cancel
 * holds the initial focus and Escape cancels; after Delete, focus moves to the neighbouring
 * section's outline row, and the usual toast still offers Undo.
 */
export function DeleteDialog() {
    const t = useTranslations("composer.editor.confirmDelete");
    const ui = useEditorUi();
    const store = useEditorStore();
    const commands = useSectionCommands();
    const nameOf = useSectionName();
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    const landing = useRef<HTMLElement | null>(null);
    const overlay = ui.confirmRemove;
    const request = overlay.payload;
    if (request === null) return null;
    const section = Object.values(pageView(store.getState().doc, store.getState().page)?.zones ?? {})
        .flat()
        .find((candidate) => candidate.id === request.id);
    const name = section ? nameOf(section) : "";

    const confirm = () => {
        landing.current = null;
        if (commands.remove(request.id)) landing.current = focusTargetFor(store.getState().selection);
        overlay.close();
    };

    return (
        <Dialog
            {...overlay.props}
            title={t("title", { name })}
            size="sm"
            initialFocus={cancelRef}
            finalFocus={() => {
                const target = landing.current;
                landing.current = null;
                if (target?.isConnected) return target;
                return request.opener?.isConnected ? request.opener : focusTargetFor(request.id);
            }}
            footer={
                <div className="flex justify-end gap-2" key={overlay.session}>
                    <Button ref={cancelRef} variant="ghost" onClick={overlay.close} data-testid="composer-delete-cancel">
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="danger"
                        iconStart={<Trash2 aria-hidden="true" className="size-4" />}
                        onClick={confirm}
                        data-testid="composer-delete-confirm"
                    >
                        {t("confirm")}
                    </Button>
                </div>
            }
        >
            <p className="text-body leading-7" data-testid="composer-delete-dialog">
                {t("body")}
            </p>
        </Dialog>
    );
}
