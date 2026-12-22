"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import type { ComposerTarget } from "#/components/composer/customize-shop";
import { launchComposer } from "#/components/composer/launch-composer";
import { useEditingLocale } from "#/components/localized";
import {
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogRoot,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { AlertTriangle, Palette } from "#/icons";
import { apiErrorCode } from "#/lib/api-errors";
import { runWithToast } from "#/lib/mutation-toast";
import { groupReferences, pageTitle, referenceComposerTarget, referencesFromError } from "#/lib/pages/page-helpers";
import { type PageReference, usePageReferences } from "#/lib/queries/pages";
import { cn } from "#/lib/utils";

import { PageReferenceList } from "./page-references";

/** The few fields of a page the confirm dialogs read (a list row or the full detail both fit). */
export interface DialogPage {
    id: number;
    title: { fa: string; en?: string | null };
}

interface ShellProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: ReactNode;
    description: ReactNode;
    children?: ReactNode;
    confirmLabel: ReactNode;
    cancelLabel: ReactNode;
    tone: "danger" | "warning";
    /** Why the confirm button is off (references still load, or the page is still linked). */
    confirmReason?: string;
    /** Resolves to close the dialog; rejects to keep it open (the caller already reported why). */
    onConfirm: () => Promise<unknown>;
}

/**
 * An alert dialog with room for a references list between the copy and the buttons. While the
 * request runs it is locked (no Cancel, no Esc), like `ConfirmDialog`, so a destructive call can't
 * be abandoned halfway.
 */
export function PageConfirmShell({
    open,
    onOpenChange,
    title,
    description,
    children,
    confirmLabel,
    cancelLabel,
    tone,
    confirmReason,
    onConfirm,
}: ShellProps) {
    const [pending, setPending] = useState(false);
    const confirm = () => {
        setPending(true);
        onConfirm().then(
            () => {
                setPending(false);
                onOpenChange(false);
            },
            () => setPending(false),
        );
    };
    return (
        <AlertDialogRoot
            open={open}
            onOpenChange={(next, details) => {
                if (!next && pending) {
                    details.cancel();
                    return;
                }
                onOpenChange(next);
            }}
        >
            <AlertDialogContent className="max-w-lg">
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                {children}
                <AlertDialogFooter>
                    <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
                        {cancelLabel}
                    </Button>
                    <Button
                        variant="primary"
                        type="button"
                        tone={tone}
                        isLoading={pending}
                        disabledReason={confirmReason}
                        onClick={confirm}
                        data-testid="page-dialog-confirm"
                    >
                        {confirmLabel}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialogRoot>
    );
}

/** A tinted notice above a references list. */
export function ReferencesNotice({ tone, children }: { tone: "warning" | "danger"; children: ReactNode }) {
    return (
        <div
            role="note"
            className={cn(
                "flex items-start gap-2 rounded-md border px-3 py-2 text-ui",
                tone === "danger" ? "border-danger-border bg-danger-subtle" : "border-warning-border bg-warning-subtle",
            )}
        >
            <AlertTriangle
                className={cn("mt-0.5 size-4 shrink-0", tone === "danger" ? "text-danger" : "text-warning")}
                aria-hidden="true"
            />
            <span>{children}</span>
        </div>
    );
}

/** The references block of a dialog: a spinner while they load, then the warning and the list. */
function ReferencesBlock({
    references,
    isLoading,
    tone,
    message,
}: {
    references: readonly PageReference[] | undefined;
    isLoading: boolean;
    tone: "warning" | "danger";
    /** The warning, given how many places link to the page. */
    message: (places: number) => ReactNode;
}) {
    const t = useTranslations("Pages.references");
    if (isLoading) {
        return (
            <p className="flex items-center gap-2 text-muted-foreground text-ui">
                <Spinner className="size-4" />
                {t("checking")}
            </p>
        );
    }
    if (references === undefined || references.length === 0) return null;
    return (
        <div className="flex flex-col gap-2">
            <ReferencesNotice tone={tone}>{message(groupReferences(references).length)}</ReferencesNotice>
            <PageReferenceList references={references} compact className="max-h-48 overflow-y-auto" />
        </div>
    );
}

/**
 * "Move to trash": the page goes offline at once and every link to it stops rendering (saves keep
 * working). When something links to it, the dialog lists those places first (spec §1 Should 5).
 */
export function TrashPageDialog({
    page,
    open,
    onOpenChange,
    onTrash,
}: {
    page: DialogPage;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Runs the trash call; rejects when it failed (already toasted). */
    onTrash: () => Promise<unknown>;
}) {
    const t = useTranslations("Pages.dialogs");
    const tc = useTranslations("Common");
    const { mainLocale } = useEditingLocale();
    const references = usePageReferences(page.id, open);
    return (
        <PageConfirmShell
            open={open}
            onOpenChange={onOpenChange}
            title={t("trashTitle", { title: pageTitle(page.title, mainLocale) })}
            description={t("trashBody")}
            confirmLabel={t("trashConfirm")}
            cancelLabel={tc("cancel")}
            tone="warning"
            onConfirm={onTrash}
        >
            <ReferencesBlock
                references={references.data}
                isLoading={references.isPending && references.fetchStatus !== "idle"}
                tone="warning"
                message={(count) => t("trashLinked", { count })}
            />
        </PageConfirmShell>
    );
}

/**
 * "Delete permanently" from the trash. The API refuses while anything still links to the page
 * (409 `E_PAGE_REFERENCED` with the references), so the dialog checks first and blocks the button,
 * and also shows the references a refused call returns (a link added in the meantime).
 */
export function DeletePageDialog({
    page,
    open,
    onOpenChange,
    onDelete,
}: {
    page: DialogPage;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Runs the delete call; rejects with the API error when it failed. */
    onDelete: () => Promise<unknown>;
}) {
    const t = useTranslations("Pages.dialogs");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const fetched = usePageReferences(page.id, open);
    const [refused, setRefused] = useState<PageReference[] | null>(null);
    const references = refused ?? fetched.data;
    const linked = references !== undefined && references.length > 0;
    const loading = refused === null && fetched.isPending && fetched.fetchStatus !== "idle";
    /** "Remove the link first" comes with a way there: the first place that links, opened in the Composer. */
    const firstGroup = references ? groupReferences(references)[0] : undefined;
    const firstTarget = firstGroup ? referenceComposerTarget(firstGroup) : null;

    const confirm = async () => {
        try {
            await onDelete();
        } catch (error) {
            const fromError = referencesFromError(error);
            if (fromError !== null) {
                setRefused(fromError);
                throw error;
            }
            await runWithToast(
                () => Promise.reject(error),
                { error: apiErrorCode(error) === "E_PAGE_NOT_TRASHED" ? t("deleteNotTrashed") : t("deleteFailed") },
                { rethrow: true },
            );
        }
    };

    return (
        <PageConfirmShell
            open={open}
            onOpenChange={onOpenChange}
            title={t("deleteTitle", { title: pageTitle(page.title, mainLocale) })}
            description={t("deleteBody")}
            confirmLabel={t("deleteConfirm")}
            cancelLabel={tc("cancel")}
            tone="danger"
            confirmReason={loading ? tc("loading") : linked ? t("deleteLinked", { count: references?.length ?? 0 }) : undefined}
            onConfirm={confirm}
        >
            <ReferencesBlock
                references={references}
                isLoading={loading}
                tone="danger"
                message={(count) => t("deleteLinked", { count })}
            />
            {linked && firstTarget !== null ? (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => launchComposer(firstTarget as ComposerTarget, locale)}
                    data-testid="page-delete-open-composer"
                >
                    <Palette className="me-2 size-4" aria-hidden="true" />
                    {t("deleteOpenComposer")}
                </Button>
            ) : null}
        </PageConfirmShell>
    );
}
