"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { EmptyState } from "#/components/empty-state";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { Info } from "#/icons";
import { runWithToast } from "#/lib/mutation-toast";
import {
    type StorefrontTemplate,
    type StorefrontTemplates,
    useActivateStorefrontTemplate,
    useStorefrontTemplates,
} from "#/lib/queries/storefront-templates";

import { TemplateCard } from "./template-card";

/**
 * Online store → Shop template: one card per template (screenshot, name, pitch, features), the
 * current one marked «فعال». «پیش‌نمایش» opens the shop with `?template=<key>` in a new tab when
 * the deployment allows previews; «فعال‌سازی» confirms what changes and what does not before the
 * PUT. No primary on the page: every card's actions are secondary, the confirm is the primary.
 */
export function TemplatesView() {
    const t = useTranslations("Templates");
    const query = useStorefrontTemplates();
    const activate = useActivateStorefrontTemplate();
    const [activating, setActivating] = useState<StorefrontTemplate | null>(null);

    if (query.isPending) return <TemplatesSkeleton />;
    if (query.isError) {
        return (
            <div
                role="alert"
                className="flex max-w-[72rem] items-center gap-3 rounded-lg border border-danger-border bg-danger-subtle px-3 py-2.5 text-ui"
            >
                <span className="text-danger">{t("loadFailed")}</span>
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                    {t("retry")}
                </Button>
            </div>
        );
    }

    const data = query.data;
    if (data.templates.length === 0) {
        return <EmptyState size="page" illustration="generic" title={t("emptyTitle")} description={t("emptyBody")} />;
    }
    const current = data.templates.find((template) => template.is_current);

    return (
        <div className="flex max-w-[72rem] flex-col gap-4">
            <p className="flex items-start gap-2 text-meta text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {data.preview_allowed ? t("previewHint") : t("previewUnavailable")}
            </p>
            <ul className="grid gap-4 md:grid-cols-2" data-testid="template-cards">
                {data.templates.map((template) => (
                    <li key={template.key} className="flex">
                        <TemplateCard
                            template={template}
                            busy={activate.isPending && activating?.key === template.key}
                            onActivate={() => setActivating(template)}
                        />
                    </li>
                ))}
            </ul>
            <OverlayTarget target={activating} identity={(template) => template.key}>
                {(template, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setActivating(null);
                        }}
                        title={t("confirm.title", { name: template.name })}
                        description={<ActivationSummary target={template} current={current} />}
                        confirmLabel={t("confirm.action", { name: template.name })}
                        cancelLabel={t("confirm.cancel")}
                        onConfirm={() =>
                            runWithToast(
                                () => activate.mutateAsync(template.key),
                                { success: t("activated", { name: template.name }), error: t("activateFailed") },
                                { rethrow: true },
                            )
                        }
                    />
                )}
            </OverlayTarget>
        </div>
    );
}

/**
 * What activating does, line by line: the look changes, the shop's data does not, and the
 * Composer story of both sides (the current design is kept; the target is either composable with
 * its own design or a fixed layout). Spans, because the dialog description is a paragraph.
 */
function ActivationSummary({
    target,
    current,
}: {
    target: StorefrontTemplate;
    current: StorefrontTemplates["templates"][number] | undefined;
}) {
    const t = useTranslations("Templates.confirm");
    const lines = [
        t("look", { name: target.name }),
        t("untouched"),
        ...(current?.composable ? [t("keepsDesign", { from: current.name })] : []),
        target.composable ? t("targetComposable", { name: target.name }) : t("targetFixed", { name: target.name }),
    ];
    return (
        <span className="flex flex-col gap-1.5">
            {lines.map((line) => (
                <span key={line} className="block">
                    {line}
                </span>
            ))}
        </span>
    );
}

function TemplatesSkeleton() {
    return (
        <div className="grid max-w-[72rem] gap-4 md:grid-cols-2" aria-busy="true">
            {[0, 1].map((i) => (
                <div key={i} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
                    <Skeleton className="aspect-[8/5] w-full rounded-none" />
                    <div className="flex flex-col gap-2 p-4">
                        <Skeleton className="h-5 w-1/3" />
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-4 w-2/3" />
                    </div>
                </div>
            ))}
        </div>
    );
}
