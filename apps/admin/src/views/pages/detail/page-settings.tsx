"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Controller, type FieldPath, FormProvider, useForm, useFormContext, useWatch } from "react-hook-form";

import { localizedName, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { MediaFieldPreview } from "#/components/media-picker";
import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordSaveButton, useRecordForm } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { Button, Anchor } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { ArchiveRestore, CopyPlus, ExternalLink, Info, Palette, Trash2 } from "#/icons";
import { formatDate, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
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
import { routes } from "#/lib/routes";
import { DeletePageDialog, TrashPageDialog } from "#/views/pages/shared/page-dialogs";
import { PageReferenceList } from "#/views/pages/shared/page-references";
import { PageStatus } from "#/views/pages/shared/page-status";
import { SlugField } from "#/views/pages/shared/slug-field";
import { usePageActions } from "#/views/pages/shared/use-page-actions";
import { useReportMenuItem } from "#/views/support/report-problem";

import { hasChanges, pageSettingsValues, pageUpdateBody, type PageSettingsValues } from "./form";
import { SeoSection } from "./seo-section";
import { VisibilitySection } from "./visibility-section";

/** Field names in reading order, so an invalid submit focuses the first one on screen. */
function pageFieldOrder(locale: string): string[] {
    return [`title.${locale}`, "slug", `seoTitle.${locale}`, `seoDescription.${locale}`];
}

/**
 * Online store → Pages → one page's settings (spec §8 "Settings"; `docs/detail-pages.md` §4.A,
 * archetype A): the titles and address, SEO, the social image in the main column; visibility,
 * where the page is linked from and its facts in the aside. The body is designed in the Composer.
 * Saving is one discrete PATCH of what changed from the header (or ⌘S); the visibility switch is
 * the only control that saves by itself (settle-then-persist), outside the form.
 */
export function PageSettings({ id }: { id: number }) {
    const t = useTranslations("Pages.settings");
    const query = usePage(isPageId(id) ? id : null);

    if (query.data !== undefined) return <PageSettingsForm key={query.data.id} page={query.data} />;
    const notFound = !isPageId(id) || (query.isError && proxyErrorStatus(query.error) === 404);
    if (!notFound && !query.isError) return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={3} />;
    return (
        <RecordPage
            archetype="single"
            header={{ title: t("resource"), back: { href: routes.pages.list.generate(), label: t("backToList") }, sticky: false }}
            main={
                notFound ? (
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.pages.list.generate()}
                        backLabel={t("backToList")}
                    />
                ) : (
                    <RecordLoadError onRetry={() => void query.refetch()} isRetrying={query.isRefetching} />
                )
            }
        />
    );
}

function PageSettingsForm({ page }: { page: AdminPage }) {
    const t = useTranslations("Pages.settings");
    const tp = useTranslations("Pages");
    const locale = useLocale() as Locale;
    const router = useRouter();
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
    const [slugCheck, setSlugCheck] = useState<SlugState>({ kind: "unchanged" });
    const [errors, setErrors] = useState<Partial<Record<PageFormField, string>>>({});
    const [trashOpen, setTrashOpen] = useState<AdminPage | null>(null);
    const [deleteOpen, setDeleteOpen] = useState<AdminPage | null>(null);

    const { editingLocale, mainLocale } = useEditingLocale();
    const trashed = page.deleted_at !== null;
    const title = pageTitle(page.title, mainLocale);
    useTabTitle(titleParts(titleValue(title, locale), t("metaTitle")));
    const storeUrl = page.display_status === "published" ? actions.storeUrl(page.slug) : null;
    const slugReason =
        slugCheck.kind === "checking" ? t("slugChecking") : slugBlocksSave(slugCheck) ? t("slugBlocked") : undefined;

    const record = useRecordForm({
        form,
        fieldOrder: pageFieldOrder(editingLocale),
        canSave: !trashed,
        disabledReason: trashed ? undefined : slugReason,
        onSubmit: async (next) => {
            const body = pageUpdateBody(saved, next, editingLocale);
            if (!hasChanges(body)) {
                form.reset(next);
                return;
            }
            try {
                const result = await update.mutateAsync(body);
                setErrors({});
                form.reset(pageSettingsValues(result));
                toast.add({
                    title: body.slug !== undefined ? t("savedRenamed") : t("saved"),
                    timeout: 3000,
                    data: { tone: "success" },
                });
            } catch (error) {
                const fields = pageFieldErrors(error, editingLocale);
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
        },
    });

    const duplicate = async () => {
        const copy = await actions.duplicatePage(page.id);
        if (copy !== undefined) router.push(routes.pages.detail.generate({ id: copy.id }) as never);
    };

    const reportItem = useReportMenuItem("page", { topic: "storefront", ref: { kind: "page", id: page.id } });
    const overflow: RecordMenuItem[] = [
        ...(storeUrl === null
            ? []
            : [
                  {
                      id: "view",
                      label: tp("actions.viewOnStore"),
                      icon: <ExternalLink aria-hidden="true" />,
                      href: storeUrl,
                      external: true,
                  } satisfies RecordMenuItem,
              ]),
        {
            id: "duplicate",
            label: tp("actions.duplicate"),
            icon: <CopyPlus aria-hidden="true" />,
            onSelect: () => void duplicate(),
        },
        reportItem,
        trashed
            ? {
                  id: "delete",
                  label: tp("actions.deletePermanently"),
                  icon: <Trash2 aria-hidden="true" />,
                  tone: "danger",
                  separatorBefore: true,
                  onSelect: () => setDeleteOpen(page),
              }
            : {
                  id: "trash",
                  label: tp("actions.trash"),
                  icon: <Trash2 aria-hidden="true" />,
                  tone: "danger",
                  separatorBefore: true,
                  onSelect: () => setTrashOpen(page),
              },
    ];

    /**
     * One primary (spec §4.5, the swap rule): «ویرایش در Composer» while the form is pristine, «ذخیره»
     * once it has changes (the Composer button then steps back to an outline beside it).
     */
    const composerFirst = !record.dirty && !trashed && page.composable;
    const composerButton = (
        <Button
            type="button"
            size="sm"
            variant={composerFirst ? "primary" : "outline"}
            onClick={() => actions.editInComposer(page.id)}
            data-testid="page-edit-in-composer"
        >
            <Palette aria-hidden="true" />
            {tp("actions.editInComposer")}
        </Button>
    );

    const meta = (
        <>
            {storeUrl !== null ? (
                <a href={storeUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    <bdi dir="ltr">{readablePagePath(page.slug)}</bdi>
                </a>
            ) : (
                <bdi dir="ltr">{readablePagePath(page.slug)}</bdi>
            )}
            {" · "}
            <span title={formatDateTime(page.updated_at, locale)}>
                {t("meta.updated", { when: formatRelativeTime(page.updated_at, locale) })}
            </span>
        </>
    );

    return (
        <FormProvider {...form}>
            <RecordPage
                archetype="split"
                form={record}
                header={{
                    title: <bdi>{title}</bdi>,
                    back: { href: routes.pages.list.generate(), label: t("backToList") },
                    badges: <PageStatus status={page.display_status} unpublished={page.has_unpublished_changes} />,
                    subtitle: meta,
                    overflow: <RecordOverflowMenu items={overflow} />,
                    actions: trashed ? undefined : !composerFirst && page.composable ? (
                        composerButton
                    ) : storeUrl !== null ? (
                        <Button
                            variant="outline"
                            size="sm"
                            render={
                                <Anchor
                                    href={storeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    data-testid="page-view-on-store"
                                />
                            }
                        >
                            <ExternalLink aria-hidden="true" />
                            {tp("actions.viewOnStore")}
                        </Button>
                    ) : undefined,
                    primaryAction: composerFirst ? (
                        composerButton
                    ) : (
                        <RecordSaveButton label={t("save")} data-testid="page-save" />
                    ),
                }}
                banner={<SettingsBanner page={page} onRestore={() => void actions.restorePage(page.id)} />}
                lead={
                    <RecordCard title={t("sections.visibility")}>
                        <VisibilitySection page={page} references={references.data} composable={page.composable} />
                    </RecordCard>
                }
                main={
                    <fieldset disabled={trashed} className="contents">
                        <RecordCard title={t("sections.general")}>
                            <GeneralFields page={page} values={values} errors={errors} onSlugState={setSlugCheck} />
                        </RecordCard>
                        <RecordCard title={t("sections.seo")} description={t("sections.seoHint")}>
                            <SeoSection disabled={trashed} errors={errors} />
                        </RecordCard>
                        <RecordCard title={t("sections.social")} description={t("ogImageHint")}>
                            <Controller
                                control={form.control}
                                name="ogImage"
                                render={({ field }) => (
                                    <MediaFieldPreview
                                        label={t("ogImage")}
                                        hideLabel
                                        value={field.value}
                                        onChange={field.onChange}
                                        aspectRatio={field.value === null ? undefined : "1200 / 630"}
                                        aspectClassName={field.value === null ? "h-40" : undefined}
                                        previewSize="large"
                                        fit="cover"
                                        className="max-w-[26rem]"
                                    />
                                )}
                            />
                            {errors.ogImage !== undefined ? <p className="text-danger text-meta">{errors.ogImage}</p> : null}
                        </RecordCard>
                    </fieldset>
                }
                aside={
                    <>
                        <RecordCard title={t("sections.linkedFrom")}>
                            {references.isPending ? (
                                <Skeleton className="h-16" />
                            ) : references.data === undefined || references.data.length === 0 ? (
                                <p className="text-muted-foreground text-ui">{t("notLinked")}</p>
                            ) : (
                                <PageReferenceList references={references.data} />
                            )}
                        </RecordCard>
                        <RecordCard title={t("sections.details")}>
                            <KeyValueList>
                                <KeyValue
                                    label={t("detail.published")}
                                    value={page.published_at === null ? t("detail.never") : formatDate(page.published_at, locale)}
                                    title={page.published_at === null ? undefined : formatDateTime(page.published_at, locale)}
                                />
                                <KeyValue
                                    label={t("detail.updated")}
                                    value={formatDate(page.updated_at, locale)}
                                    title={formatDateTime(page.updated_at, locale)}
                                />
                                {page.preset !== null ? (
                                    <KeyValue label={t("detail.preset")} value={tp(`presetNames.${page.preset}`)} />
                                ) : null}
                                <KeyValue
                                    label={t("detail.limit")}
                                    value={
                                        <span className="tabular-nums">
                                            {t("detail.limitValue", {
                                                used: formatNumber(page.limits.used, locale),
                                                max: formatNumber(page.limits.max_pages, locale),
                                            })}
                                        </span>
                                    }
                                />
                            </KeyValueList>
                        </RecordCard>
                    </>
                }
            >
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
                                await record.guard.leave(() =>
                                    router.push(routes.pages.list.generate(undefined, { extras: { status: "trash" } }) as never),
                                );
                            }}
                        />
                    )}
                </OverlayTarget>
            </RecordPage>
        </FormProvider>
    );
}

/** «عنوان و نشانی»: the title in the editing language (required in the main one) and the address. */
function GeneralFields({
    page,
    values,
    errors,
    onSlugState,
}: {
    page: AdminPage;
    values: PageSettingsValues;
    errors: Partial<Record<PageFormField, string>>;
    onSlugState: (state: SlugState) => void;
}) {
    const t = useTranslations("Pages.settings");
    const form = useFormContext<PageSettingsValues>();
    const { editingLocale, isMainLocale } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const titleName = localizedName("title", editingLocale) as FieldPath<PageSettingsValues>;
    const clientError = form.getFieldState(titleName, form.formState).error?.message;
    const titleError = errors.title ?? (typeof clientError === "string" && clientError !== "" ? clientError : undefined);
    return (
        <FieldGrid>
            <Field
                label={t("titleField")}
                htmlFor="page-title"
                name={titleName}
                required={isMainLocale}
                span="full"
                error={titleError}
            >
                <Input
                    id="page-title"
                    {...textProps}
                    maxLength={120}
                    aria-invalid={titleError !== undefined || undefined}
                    aria-describedby={fieldDescribedBy("page-title", { error: titleError })}
                    {...form.register(titleName, {
                        validate: (value) => (isMainLocale && String(value ?? "").trim() === "" ? t("titleRequired") : true),
                    })}
                    data-testid="page-title"
                />
            </Field>
            <div className="col-span-full flex flex-col gap-2" data-field="slug">
                <Controller
                    control={form.control}
                    name="slug"
                    render={({ field }) => (
                        <SlugField
                            value={field.value}
                            onChange={field.onChange}
                            onStateChange={onSlugState}
                            pageId={page.id}
                            current={page.slug}
                            serverError={errors.slug}
                            disabled={page.deleted_at !== null}
                        />
                    )}
                />
                {values.slug !== undefined && values.slug.replace(/-+$/, "") !== page.slug && page.published_at !== null ? (
                    <p className="flex items-start gap-2 text-muted-foreground text-meta" data-testid="page-rename-notice">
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
                                    <bdi dir="ltr" className="rounded bg-inset px-1.5 py-0.5 text-meta">
                                        {readablePagePath(slug)}
                                    </bdi>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : null}
            </div>
        </FieldGrid>
    );
}

/** The trashed and cannot-be-designed notices under the header (one line each). */
function SettingsBanner({ page, onRestore }: { page: AdminPage; onRestore: () => void }) {
    const t = useTranslations("Pages.settings");
    const tp = useTranslations("Pages");
    if (page.deleted_at !== null) {
        return (
            <RecordBanner
                tone="warning"
                icon={Trash2}
                action={
                    <Button type="button" size="xs" onClick={onRestore}>
                        <ArchiveRestore aria-hidden="true" />
                        {tp("actions.restore")}
                    </Button>
                }
            >
                {t("trashedBanner")}
            </RecordBanner>
        );
    }
    if (!page.composable) {
        return (
            <RecordBanner tone="info">
                <span className="font-medium">{tp("notComposable.title")}</span>{" "}
                <span className="text-muted-foreground">{tp("notComposable.body")}</span>
            </RecordBanner>
        );
    }
    return null;
}
