"use client";

import { useTranslations } from "next-intl";

import { EmptyState } from "#/components/empty-state";

/** Takes the list frame's free height so the message centres in it. */
const FILL_CLASS = "flex-1";

export interface MediaEmptyActions {
    /** Opens the upload dialog: the first-use action. */
    onUpload?: () => void;
    /** Drops the search, type, date and scope filters: the no-results action. */
    onClearFilters?: () => void;
}

/**
 * Why the library shows nothing: a filter hides everything, the selected folder is empty, the
 * «استفاده‌نشده» group is empty (good news), or nothing was ever uploaded.
 */
export type MediaEmptyKind = "noResults" | "folder" | "unused" | "empty";

/** Picks the empty kind: filters win, then the folder / unused-group scopes, then first use. */
export function mediaEmptyKind(isFiltering: boolean, scope: "folder" | "unused" | null): MediaEmptyKind {
    if (isFiltering) return "noResults";
    if (scope === "folder") return "folder";
    if (scope === "unused") return "unused";
    return "empty";
}

/**
 * The library's empty state, shared by the grid and the list views (the shared `EmptyState`). It
 * grows (`flex-1`) to fill the list frame, a flex column, so it centres in the room under the
 * toolbar instead of sitting at the top of it.
 */
export function MediaEmpty({ kind, onUpload, onClearFilters }: MediaEmptyActions & { kind: MediaEmptyKind }) {
    const t = useTranslations("Media.emptyList");
    const tShared = useTranslations("EmptyState");
    if (kind === "noResults") {
        return (
            <EmptyState
                size="page"
                className={FILL_CLASS}
                intent="no-results"
                illustration="search"
                title={t("noResults.title")}
                description={t("noResults.description")}
                action={onClearFilters === undefined ? undefined : { label: tShared("clearFilters"), onClick: onClearFilters }}
            />
        );
    }
    if (kind === "folder") {
        return (
            <EmptyState
                size="page"
                className={FILL_CLASS}
                illustration="files"
                title={t("folder.title")}
                description={t("folder.description")}
                action={onUpload === undefined ? undefined : { label: t("folder.cta"), onClick: onUpload }}
            />
        );
    }
    if (kind === "unused") {
        return (
            <EmptyState
                size="page"
                className={FILL_CLASS}
                intent="all-clear"
                illustration="media"
                title={t("unused.title")}
                description={t("unused.description")}
            />
        );
    }
    return (
        <EmptyState
            size="page"
            className={FILL_CLASS}
            illustration="media"
            title={t("empty.title")}
            description={t("empty.description")}
            action={onUpload === undefined ? undefined : { label: t("empty.cta"), onClick: onUpload }}
        />
    );
}
