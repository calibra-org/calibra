"use client";

import { useTranslations } from "next-intl";

import { EmptyState } from "#/components/empty-state";

export interface MediaEmptyActions {
    /** Opens the upload dialog: the first-use action. */
    onUpload?: () => void;
    /** Drops the search, type and month filters: the no-results action. */
    onClearFilters?: () => void;
}

/** The library's empty state, shared by the grid and the list views. */
export function MediaEmpty({ isFiltering, onUpload, onClearFilters }: MediaEmptyActions & { isFiltering: boolean }) {
    const t = useTranslations("Media.emptyList");
    const tShared = useTranslations("EmptyState");
    if (isFiltering) {
        return (
            <EmptyState
                size="page"
                intent="no-results"
                illustration="media"
                title={t("noResults.title")}
                description={t("noResults.description")}
                action={onClearFilters === undefined ? undefined : { label: tShared("clearFilters"), onClick: onClearFilters }}
            />
        );
    }
    return (
        <EmptyState
            size="page"
            illustration="media"
            title={t("empty.title")}
            description={t("empty.description")}
            action={onUpload === undefined ? undefined : { label: t("empty.cta"), onClick: onUpload }}
        />
    );
}
