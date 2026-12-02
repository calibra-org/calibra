"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Controller, FormProvider, useForm, useWatch } from "react-hook-form";

import { MediaFieldPreview } from "#/components/media-picker";
import { DetailPageShell } from "#/components/sections/detail-page-shell";
import { resetSectionGridStorage, type SectionSpec } from "#/components/sections/draggable-section-grid";
import { Button } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import {
    AlertTriangle,
    ArchiveRestore,
    CopyPlus,
    ExternalLink,
    Info,
    MoreHorizontal,
    Palette,
    RefreshCw,
    Save,
    SearchX,
    Trash2,
} from "#/icons";
import { formatDate, formatDateTime, formatNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import {
    pageFieldErrors,
    type PageFormField,
    pageTitle,
    readablePagePath,
    slugBlocksSave,
    type SlugState,
} from "#/lib/pages/page-helpers";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { type AdminPage, isPageId, usePage, usePageReferences, useUpdatePage } from "#/lib/queries/pages";
import { DeletePageDialog, TrashPageDialog } from "#/views/pages/shared/page-dialogs";
import { PageReferenceList } from "#/views/pages/shared/page-references";
import { PageStatus } from "#/views/pages/shared/page-status";
import { SlugField } from "#/views/pages/shared/slug-field";
import { usePageActions } from "#/views/pages/shared/use-page-actions";

import { hasChanges, pageSettingsValues, pageUpdateBody, type PageSettingsValues } from "./form";
import { SeoSection } from "./seo-section";
import { VisibilitySection } from "./visibility-section";

const STORAGE_PREFIX = "pages.detail.sections";

/**
 * Online store → Pages → one page's settings (spec §8 "Settings"): the titles and address, SEO, the
 * social image, visibility and where the page is linked from. The body is designed in the Composer
 * ("Edit in Composer"). Saving is one discrete PATCH of what changed; the visibility switch is the
 * only control that saves by itself (settle-then-persist).
 */
export function PageSettings({ id }: { id: number }) {
    const t = useTranslations("Pages.settings");
    const query = usePage(isPageId(id) ? id : null);

    if (!isPageId(id) || (query.isError && proxyErrorStatus(query.error) === 404)) {
        return (
            <EmptyState
                icon={SearchX}
                title={t("notFound")}
                description={t("notFoundBody")}
                action={
                    <Button asChild variant="outline">
                        <Link href={"/pages" as never}>{t("backToList")}</Link>
                    </Button>
                }
            />
        );
    }
    if (query.isError) {
        return (
            <EmptyState
                icon={AlertTriangle}
                title={t("loadFailed")}
                action={
                    <Button variant="outline" onClick={() => void query.refetch()}>
                        <RefreshCw className="me-2 size-4" aria-hidden="true" />
                        {t("retry")}
                    </Button>
                }
            />
        );
    }
    if (query.data === undefined) {
        return (
            <div className="flex flex-col gap-6" aria-busy="true">
                <Skeleton className="h-10 w-72" />
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_320px]">
                    <Skeleton className="h-96" />
                    <Skeleton className="h-64" />
                </div>
            </div>
        );
    }
    return <PageSettingsForm page={query.data} />;
}

function PageSettingsForm({ page }: { page: AdminPage }) {
    const t = useTranslations("Pages.settings");
    const tp = useTranslations("Pages");
    const tDnd = useTranslations("Pages.dnd");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const ids = { fa: useId(), en: useId() };
    const actions = usePageActions();
    const update = useUpdatePage(page.id);
    const references = usePageReferences(page.id);

    const saved = useMemo(() => pageSettingsValues(page), [page]);
    const form = useForm<PageSettingsValues>({ defaultValues: saved });
    /** A fresh server copy (a save, a refetch) re-seeds the form unless the operator is mid-edit. */
    useEffect(() => {
        if (!form.formState.isDirty) form.reset(saved);
    }, [saved, form]);

    const values = useWatch({ control: form.control }) as PageSettingsValues;
    const body = pageUpdateBody(saved, { ...saved, ...values });
    const dirty = hasChanges(body);

    const [slugCheck, setSlugCheck] = useState<SlugState>({ kind: "unchanged" });
    const [errors, setErrors] = useState<Partial<Record<PageFormField, string>>>({});
    const [trashOpen, setTrashOpen] = useState<AdminPage | null>(null);
    const [deleteOpen, setDeleteOpen] = useState<AdminPage | null>(null);

    const trashed = page.deleted_at !== null;
    const titleMissing = (values.titleFa ?? "").trim().length === 0;
    const blocked = titleMissing || slugBlocksSave(slugCheck) || slugCheck.kind === "checking";
    const title = pageTitle(page.title, locale);
    const storeUrl = page.display_status === "published" ? actions.storeUrl(page.slug) : null;

    const save = useCallback(async () => {
        if (!dirty || blocked || update.isPending) return;
        try {
            const next = await update.mutateAsync(body);
            setErrors({});
            form.reset(pageSettingsValues(next));
            toast.add({
                title: body.slug !== undefined ? t("savedRenamed") : t("saved"),
                timeout: 3000,
                data: { tone: "success" },
            });
        } catch (error) {
            const fields = pageFieldErrors(error);
            setErrors(fields);
            const detail = proxyErrorMessage(error);
            const heading = Object.keys(fields).length > 0 ? t("fixErrors") : t("saveFailed");
            toast.add({
                title: heading,
                description: detail !== heading ? detail : undefined,
                timeout: 5000,
                data: { tone: "error" },
            });
        }
    }, [dirty, blocked, update, body, form, t]);

    const discard = () => {
        form.reset(saved);
        setErrors({});
    };

    const duplicate = async () => {
        const copy = await actions.duplicatePage(page.id);
        if (copy !== undefined) router.push(`/pages/${copy.id}` as never);
    };

    const mainSections: SectionSpec[] = [
        {
            id: "general",
            title: t("sections.general"),
            isCollapsible: false,
            body: (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="grid content-start gap-2">
                        <Label htmlFor={ids.fa}>{t("titleFa")}</Label>
                        <Input
                            id={ids.fa}
                            dir="rtl"
                            lang="fa"
                            maxLength={120}
                            disabled={trashed}
                            aria-invalid={titleMissing || errors.titleFa !== undefined || undefined}
                            {...form.register("titleFa")}
                            data-testid="page-title-fa"
                        />
                        {errors.titleFa !== undefined || titleMissing ? (
                            <span role="alert" className="text-danger text-meta">
                                {errors.titleFa ?? t("titleRequired")}
                            </span>
                        ) : null}
                    </div>
                    <div className="grid content-start gap-2">
                        <Label htmlFor={ids.en}>
                            {t("titleEn")} <span className="font-normal text-muted-foreground">{t("optional")}</span>
                        </Label>
                        <Input
                            id={ids.en}
                            dir="ltr"
                            lang="en"
                            maxLength={120}
                            disabled={trashed}
                            aria-invalid={errors.titleEn !== undefined || undefined}
                            {...form.register("titleEn")}
                            data-testid="page-title-en"
                        />
                        <span
                            className={errors.titleEn !== undefined ? "text-danger text-meta" : "text-muted-foreground text-meta"}
                        >
                            {errors.titleEn ??
                                (saved.titleEn !== "" && (values.titleEn ?? "").trim() === ""
                                    ? t("titleEnRemoved")
                                    : (values.titleEn ?? "").trim() !== ""
                                      ? t("titleEnLiveHint")
                                      : t("titleEnHint"))}
                        </span>
                    </div>
                    <div className="flex flex-col gap-2 md:col-span-2">
                        <Controller
                            control={form.control}
                            name="slug"
                            render={({ field }) => (
                                <SlugField
                                    value={field.value}
                                    onChange={field.onChange}
                                    onStateChange={setSlugCheck}
                                    pageId={page.id}
                                    current={page.slug}
                                    serverError={errors.slug}
                                    disabled={trashed}
                                />
                            )}
                        />
                        {values.slug !== undefined &&
                        values.slug.replace(/-+$/, "") !== page.slug &&
                        page.published_at !== null ? (
                            <p
                                className="flex items-start gap-2 text-muted-foreground text-meta"
                                data-testid="page-rename-notice"
                            >
                                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                {t("renameNotice")}
                            </p>
                        ) : null}
                        {page.old_slugs.length > 0 ? (
                            <div className="flex flex-col gap-1">
                                <span className="text-muted-foreground text-meta">{t("oldSlugs")}</span>
                                <ul className="flex flex-wrap gap-1.5">
                                    {page.old_slugs.map((slug) => (
                                        <li key={slug}>
                                            <bdi dir="ltr" className="rounded bg-muted px-1.5 py-0.5 text-meta">
                                                {readablePagePath(slug)}
                                            </bdi>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                    </div>
                </div>
            ),
        },
        {
            id: "seo",
            title: t("sections.seo"),
            body: <SeoSection disabled={trashed} errors={errors} />,
        },
        {
            id: "social",
            title: t("sections.social"),
            defaultCollapsed: page.og_image === null,
            body: (
                <div className="flex flex-col gap-2">
                    <Controller
                        control={form.control}
                        name="ogImage"
                        render={({ field }) => (
                            <MediaFieldPreview
                                label={t("ogImage")}
                                value={field.value}
                                onChange={field.onChange}
                                aspectRatio="1200 / 630"
                                previewSize="large"
                                fit="cover"
                            />
                        )}
                    />
                    <span className={errors.ogImage !== undefined ? "text-danger text-meta" : "text-muted-foreground text-meta"}>
                        {errors.ogImage ?? t("ogImageHint")}
                    </span>
                </div>
            ),
        },
    ];

    const sidebarSections: SectionSpec[] = [
        {
            id: "visibility",
            title: t("sections.visibility"),
            isDraggable: false,
            body: <VisibilitySection page={page} references={references.data} composable={page.composable} />,
        },
        {
            id: "linked",
            title: t("sections.linkedFrom"),
            body: references.isPending ? (
                <Skeleton className="h-16" />
            ) : references.data === undefined || references.data.length === 0 ? (
                <p className="text-muted-foreground text-ui">{t("notLinked")}</p>
            ) : (
                <PageReferenceList references={references.data} />
            ),
        },
        {
            id: "details",
            title: t("sections.details"),
            body: (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-ui">
                    <dt className="text-muted-foreground">{t("detail.published")}</dt>
                    <dd
                        className="text-end"
                        title={page.published_at === null ? undefined : formatDateTime(page.published_at, locale)}
                    >
                        {page.published_at === null ? t("detail.never") : formatDate(page.published_at, locale)}
                    </dd>
                    <dt className="text-muted-foreground">{t("detail.updated")}</dt>
                    <dd className="text-end" title={formatDateTime(page.updated_at, locale)}>
                        {formatDate(page.updated_at, locale)}
                    </dd>
                    {page.preset !== null ? (
                        <>
                            <dt className="text-muted-foreground">{t("detail.preset")}</dt>
                            <dd className="text-end">{tp(`presetNames.${page.preset}`)}</dd>
                        </>
                    ) : null}
                    <dt className="text-muted-foreground">{t("detail.limit")}</dt>
                    <dd className="text-end tabular-nums">
                        {t("detail.limitValue", {
                            used: formatNumber(page.limits.used, locale),
                            max: formatNumber(page.limits.max_pages, locale),
                        })}
                    </dd>
                </dl>
            ),
        },
    ];

    return (
        <FormProvider {...form}>
            <DetailPageShell
                back={{ href: "/pages", label: t("backToList") }}
                title={
                    <span className="block truncate" title={title}>
                        <bdi>{title}</bdi>
                    </span>
                }
                badges={<PageStatus status={page.display_status} unpublished={page.has_unpublished_changes} />}
                subtitle={
                    dirty ? (
                        t("unsaved")
                    ) : storeUrl !== null ? (
                        <a href={storeUrl} target="_blank" rel="noopener noreferrer" className="text-meta hover:underline">
                            <bdi dir="ltr">{readablePagePath(page.slug)}</bdi>
                        </a>
                    ) : (
                        <bdi dir="ltr" className="text-meta">
                            {readablePagePath(page.slug)}
                        </bdi>
                    )
                }
                headerActions={
                    /**
                     * Spec §4.5 order, inline-end last: overflow, secondary actions, then the one
                     * primary — "Edit in Composer" while the form is pristine, Save once it has changes.
                     */
                    <div className="flex flex-wrap items-center gap-2">
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={(props) => (
                                    <Button {...props} type="button" variant="ghost" size="icon-sm" aria-label={t("more")}>
                                        <MoreHorizontal aria-hidden="true" />
                                    </Button>
                                )}
                            />
                            <DropdownMenuContent align="end" className="w-56">
                                {storeUrl !== null ? (
                                    <DropdownMenuItem
                                        render={(props) => (
                                            <a {...props} href={storeUrl} target="_blank" rel="noopener noreferrer">
                                                <ExternalLink className="size-3.5" aria-hidden="true" />
                                                {tp("actions.viewOnStore")}
                                            </a>
                                        )}
                                    />
                                ) : null}
                                <DropdownMenuItem onClick={() => void duplicate()}>
                                    <CopyPlus className="size-3.5" aria-hidden="true" />
                                    {tp("actions.duplicate")}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => {
                                        resetSectionGridStorage(`${STORAGE_PREFIX}.main`);
                                        resetSectionGridStorage(`${STORAGE_PREFIX}.sidebar`);
                                    }}
                                >
                                    <RefreshCw className="size-3.5" aria-hidden="true" />
                                    {t("resetLayout")}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                {trashed ? (
                                    <DropdownMenuItem variant="danger" onClick={() => setDeleteOpen(page)}>
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        {tp("actions.deletePermanently")}
                                    </DropdownMenuItem>
                                ) : (
                                    <DropdownMenuItem variant="danger" onClick={() => setTrashOpen(page)}>
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        {tp("actions.trash")}
                                    </DropdownMenuItem>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                        {trashed ? (
                            <Button type="button" variant="outline" size="sm" onClick={() => void actions.restorePage(page.id)}>
                                <ArchiveRestore aria-hidden="true" />
                                {tp("actions.restore")}
                            </Button>
                        ) : null}
                        {storeUrl !== null && !dirty ? (
                            <Button variant="outline" size="sm" asChild>
                                <a href={storeUrl} target="_blank" rel="noopener noreferrer" data-testid="page-view-on-store">
                                    <ExternalLink aria-hidden="true" />
                                    {tp("actions.viewOnStore")}
                                </a>
                            </Button>
                        ) : null}
                        {dirty ? (
                            <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={update.isPending}>
                                {t("discard")}
                            </Button>
                        ) : null}
                        {!trashed && page.composable ? (
                            <Button
                                type="button"
                                size="sm"
                                variant={dirty ? "outline" : "primary"}
                                onClick={() => actions.editInComposer(page.id)}
                                data-testid="page-edit-in-composer"
                            >
                                <Palette aria-hidden="true" />
                                {tp("actions.editInComposer")}
                            </Button>
                        ) : null}
                        {dirty ? (
                            // oxlint-disable-next-line raayti/single-primary-action -- swaps with "Edit in Composer": Save only renders while the form is dirty, when that one turns outline
                            <Button
                                variant="primary"
                                size="sm"
                                type="button"
                                isLoading={update.isPending}
                                disabled={blocked}
                                onClick={() => void save()}
                                data-testid="page-save"
                            >
                                <Save aria-hidden="true" />
                                {t("save")}
                            </Button>
                        ) : null}
                    </div>
                }
                banner={<SettingsBanner page={page} />}
                mainSections={mainSections}
                sidebarSections={sidebarSections}
                storageKeyPrefix={STORAGE_PREFIX}
                labels={{ grabHandle: tDnd("grabHandle"), collapse: tDnd("collapse"), expand: tDnd("expand") }}
            />
            <OverlayTarget target={trashOpen} identity={(row) => row.id}>
                {(row, { open }) => (
                    <TrashPageDialog
                        page={row}
                        open={open}
                        onOpenChange={(next) => !next && setTrashOpen(null)}
                        onTrash={() => actions.trashPage(row.id)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleteOpen} identity={(row) => row.id}>
                {(row, { open }) => (
                    <DeletePageDialog
                        page={row}
                        open={open}
                        onOpenChange={(next) => !next && setDeleteOpen(null)}
                        onDelete={async () => {
                            await actions.deletePage(row.id);
                            router.push("/pages?status=trash" as never);
                        }}
                    />
                )}
            </OverlayTarget>
        </FormProvider>
    );
}

/** The trashed and cannot-be-designed notices above the cards. */
function SettingsBanner({ page }: { page: AdminPage }) {
    const t = useTranslations("Pages.settings");
    const tp = useTranslations("Pages");
    if (page.deleted_at !== null) {
        return (
            <div
                role="note"
                className="flex items-start gap-3 rounded-lg border border-warning-border bg-warning-subtle px-4 py-3 text-ui"
            >
                <Trash2 className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>{t("trashedBanner")}</span>
            </div>
        );
    }
    if (!page.composable) {
        return (
            <div
                role="note"
                className="flex items-start gap-3 rounded-lg border border-info-border bg-info-subtle px-4 py-3 text-ui"
            >
                <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                    <span className="font-medium">{tp("notComposable.title")}</span>
                    <span className="text-muted-foreground">{tp("notComposable.body")}</span>
                </div>
            </div>
        );
    }
    return null;
}
