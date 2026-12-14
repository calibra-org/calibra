"use client";

import { POST_FIELD_MAX, type PostDocument, postExcerpt } from "@raayti/composer/post";
import { postSlugProblem } from "@raayti/links";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo } from "react";
import { Controller, type FieldPath, useFormContext, useWatch } from "react-hook-form";

import { TaxonomyField, type TaxonomyId } from "#/components/business/taxonomy-field";
import { localizedName, readLocalized, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { MediaFieldPreview } from "#/components/media-picker";
import { Field } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { Textarea } from "#/components/ui/textarea";
import { CalendarClock, Info, Lock } from "#/icons";
import { formatDate, formatDateTime, formatNumber } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import { type SlugState } from "#/lib/pages/page-helpers";
import { postPath } from "#/lib/posts/post-helpers";
import { outlineHeadings } from "#/lib/posts/post-text";
import { buildSerp, serpFullDescription } from "#/lib/posts/serp";
import { usePostCategorySource, usePostTagSource } from "#/lib/queries/post-taxonomy";
import { type AdminPost, usePinPost, usePostSlugCheck, usePostVisibility, useUnschedulePost } from "#/lib/queries/posts";
import type { TeamMember } from "#/lib/queries/team";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { shopHost } from "#/lib/seo";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";
import { SlugField, type SlugCheckHook } from "#/views/pages/shared/slug-field";
import { PostStatus } from "#/views/posts/shared/post-status";

import { type PostMetaValues, primaryAmong } from "./form";
import { INSPECTOR_PANEL, InspectorSection } from "./inspector-section";
import { PostOutline } from "./post-outline";
import { SeoChecklist, SerpPreview, SocialCardPreview } from "./seo-panel";

/** The post slug check, typed as `SlugField`'s check hook (a module-level function, so it is stable). */
const usePostSlugVerdict: SlugCheckHook = (slug, postId, enabled) => usePostSlugCheck(slug, postId, enabled);

/** `/blog/` before the slug, in the field and the preview. */
const BLOG_PREFIX = "/blog/";

export interface InspectorAccess {
    /** `posts.publish`: publish, schedule, visibility, pin. */
    canPublish: boolean;
    /** Staff on a live or scheduled post: every meta field but the focus keyword is read-only (§3.2.1). */
    metaLocked: boolean;
    trashed: boolean;
}

/**
 * «وضعیت و نمایش» (blog spec §5.3), the sidebar's first section (on phones, the first thing under
 * the document), with a hairline under it: the status, "Visible on store" and
 * the pin (both settle-then-persist, `posts.publish`), and a scheduled post's time with «لغو
 * زمان‌بندی». Staff see the state without the switches and a line saying an admin publishes.
 */
export function PostStatusCard({ post, access }: { post: AdminPost; access: InspectorAccess }) {
    const t = useTranslations("PostEditor.fields");
    const locale = useLocale() as Locale;
    const visibleId = useId();
    const pinnedId = useId();
    const visibility = usePostVisibility(post.id);
    const pin = usePinPost();
    const unschedule = useUnschedulePost(post.id);
    const neverPublished = post.published_at === null;
    const visible = useSettleMutation({
        committedValue: post.visible,
        mutate: (next: boolean) =>
            runWithToast(() => visibility.mutateAsync(next), { error: t("visibleFailed") }, { rethrow: true }),
    });
    const pinned = useSettleMutation({
        committedValue: post.pinned,
        mutate: (next: boolean) =>
            runWithToast(() => pin.mutateAsync({ id: post.id, pinned: next }), { error: t("pinFailed") }, { rethrow: true }),
    });
    const locked = !access.canPublish || access.trashed;

    return (
        <div
            className={cn(INSPECTOR_PANEL, "border-border-subtle border-t border-b xl:border-t-0")}
            data-testid="post-status-section"
        >
            <InspectorSection title={t("status")}>
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                        <PostStatus
                            status={post.display_status}
                            unpublished={post.has_unpublished_changes}
                            scheduledAt={post.scheduled_publish_at}
                        />
                        {post.live !== null ? (
                            <span className="text-muted-foreground text-meta">
                                {t("liveVersion", { number: formatNumber(post.live.number, locale) })}
                            </span>
                        ) : null}
                    </div>
                    {post.scheduled_publish_at !== null ? (
                        <div className="flex flex-col gap-2 rounded-md bg-info-subtle px-3 py-2 text-ui">
                            <span className="flex items-start gap-2">
                                <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden="true" />
                                {t("scheduledFor", { date: formatDateTime(post.scheduled_publish_at, locale) })}
                            </span>
                            {access.canPublish && !access.trashed ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    className="w-fit"
                                    isLoading={unschedule.isPending}
                                    onClick={() =>
                                        void runWithToast(() => unschedule.mutateAsync(), {
                                            success: t("unscheduled"),
                                            error: t("unscheduleFailed"),
                                        })
                                    }
                                    data-testid="post-unschedule"
                                >
                                    {t("unschedule")}
                                </Button>
                            ) : null}
                        </div>
                    ) : null}
                    <SettingRow
                        htmlFor={visibleId}
                        label={t("visible")}
                        hint={neverPublished ? t("visibleNeverPublished") : visible.pending ? t("visibleOn") : t("visibleOff")}
                        control={
                            <Switch
                                id={visibleId}
                                checked={visible.pending && !access.trashed}
                                disabled={locked || neverPublished}
                                onCheckedChange={(next) => visible.setPending(next)}
                                data-testid="post-visible-switch"
                            />
                        }
                    />
                    <SettingRow
                        htmlFor={pinnedId}
                        label={t("pinned")}
                        hint={t("pinnedHint")}
                        control={
                            <Switch
                                id={pinnedId}
                                checked={pinned.pending}
                                disabled={locked}
                                onCheckedChange={(next) => pinned.setPending(next)}
                                data-testid="post-pinned-switch"
                            />
                        }
                    />
                    {!access.canPublish ? (
                        <p className="flex items-start gap-2 text-muted-foreground text-meta" data-testid="post-staff-note">
                            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            {t("staffNote")}
                        </p>
                    ) : null}
                </div>
            </InspectorSection>
        </div>
    );
}

/** The note on a card whose fields staff cannot change on a live post. */
function LockedNote() {
    const t = useTranslations("PostEditor.fields");
    return (
        <p className="flex items-start gap-2 text-muted-foreground text-meta" data-testid="post-live-locked">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {t("liveLockedHint")}
        </p>
    );
}

/**
 * The inspector (blog spec §5.3): «نوشته» (address, featured image, excerpt, author, the outline,
 * details) and «سئو» (search title and description with the search-result preview, focus keyword,
 * social image with the link-card preview, noindex, the SEO checklist). Its fields belong to the
 * page's meta form; the body and title autosave separately. Staff editing a live or scheduled post
 * see every field but the focus keyword read-only. `document` is the body as of the last pause in
 * typing (the screen refreshes it), so the previews and checks never serialize per keystroke.
 */
export function PostInspector({
    post,
    access,
    members,
    errors,
    onSlugState,
    tab,
    onTabChange,
    document,
    title,
    onJump,
    onFixTypography,
}: {
    post: AdminPost;
    access: InspectorAccess;
    /** The shop's team (admin and up); `undefined` for staff, who cannot list it. */
    members: TeamMember[] | undefined;
    errors: Record<string, string>;
    onSlugState: (state: SlugState) => void;
    tab: "post" | "seo";
    onTabChange: (tab: "post" | "seo") => void;
    /** The body as of the last pause in typing. */
    document: PostDocument;
    /** The post title in the editing language, as typed. */
    title: string;
    /** Scroll the body to the top-level block at this index (the outline). */
    onJump: (block: number) => void;
    /** Run the Persian typography fixer over the body (the checklist's «اصلاح»). */
    onFixTypography: () => void;
}) {
    const t = useTranslations("PostEditor");
    const tEditor = useTranslations("RichTextEditor");
    const locale = useLocale() as Locale;
    const form = useFormContext<PostMetaValues>();
    const { editingLocale, mainLocale, direction } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const values = useWatch({ control: form.control }) as PostMetaValues;
    const shop = useShopInfo();
    const headings = useMemo(() => outlineHeadings(document), [document]);
    const auto = useMemo(() => postExcerpt(document), [document]);
    const seoTitle = readLocalized(values.seoTitle, editingLocale);
    const seoDescription = readLocalized(values.seoDescription, editingLocale);
    const excerpt = readLocalized(values.excerpt, editingLocale);
    const serp = buildSerp({
        seoTitle,
        title,
        shopName: shop?.name ?? null,
        seoDescription,
        excerpt,
        autoExcerpt: auto,
        host: shopHost(shop?.storefrontUrl ?? null),
        slug: values.slug ?? post.slug,
        localePrefix: editingLocale === mainLocale ? "" : `/${editingLocale}`,
    });
    const ids = {
        excerpt: useId(),
        alt: useId(),
        author: useId(),
        seoTitle: useId(),
        seoDescription: useId(),
        focus: useId(),
        noindex: useId(),
        categories: useId(),
        primary: useId(),
        tags: useId(),
    };
    const categorySource = usePostCategorySource();
    const tagSource = usePostTagSource(values.tagIds ?? []);
    const categoryName = (id: number) => categorySource.nodes.find((node) => node.id === id)?.name ?? "…";
    const locked = access.metaLocked || access.trashed;
    const name = (field: "excerpt" | "coverAlt" | "seoTitle" | "seoDescription" | "focusKeyword") =>
        localizedName(field, editingLocale) as FieldPath<PostMetaValues>;
    const count = (field: "excerpt" | "seoTitle" | "seoDescription", max: number) =>
        t("fields.counter", {
            count: formatNumber(readLocalized(values[field], editingLocale).length, locale),
            max: formatNumber(max, locale),
        });

    return (
        <Tabs
            variant="line"
            value={tab}
            onValueChange={(next) => onTabChange(next as "post" | "seo")}
            className={cn(INSPECTOR_PANEL, "flex flex-col")}
        >
            <TabsList aria-label={t("inspector.label")} className="w-full border-border-subtle border-b px-2">
                <TabsTrigger value="post" className="flex-1">
                    {t("inspector.post")}
                </TabsTrigger>
                <TabsTrigger value="seo" className="flex-1">
                    {t("inspector.seo")}
                </TabsTrigger>
            </TabsList>

            <TabsContent value="post" className="flex flex-col">
                <InspectorSection title={t("fields.url")}>
                    <fieldset disabled={locked} className="flex min-w-0 flex-col gap-2" data-field="slug">
                        <Controller
                            control={form.control}
                            name="slug"
                            render={({ field }) => (
                                <SlugField
                                    value={field.value}
                                    onChange={field.onChange}
                                    onStateChange={onSlugState}
                                    pageId={post.id}
                                    current={post.slug}
                                    serverError={errors.slug}
                                    disabled={locked}
                                    prefix={BLOG_PREFIX}
                                    useCheck={usePostSlugVerdict}
                                    problemOf={postSlugProblem}
                                    namespace="Posts.slug"
                                />
                            )}
                        />
                        {values.slug !== undefined &&
                        values.slug.replace(/-+$/, "") !== post.slug &&
                        post.published_at !== null ? (
                            <p
                                className="flex items-start gap-2 text-muted-foreground text-meta"
                                data-testid="post-rename-notice"
                            >
                                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                {t("fields.renameNotice")}
                            </p>
                        ) : null}
                        {post.old_slugs.length > 0 ? (
                            <div className="flex flex-col gap-1">
                                <span className="text-muted-foreground text-meta">{t("fields.oldSlugs")}</span>
                                <ul className="flex flex-wrap gap-1.5">
                                    {post.old_slugs.map((slug) => (
                                        <li key={slug}>
                                            <bdi dir="ltr" className="rounded bg-inset px-1.5 py-0.5 text-meta">
                                                {postPath(slug)}
                                            </bdi>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                    </fieldset>
                    {access.metaLocked && !access.trashed ? <LockedNote /> : null}
                </InspectorSection>

                <InspectorSection title={t("fields.cover")}>
                    <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3">
                        <div data-field="cover">
                            <Controller
                                control={form.control}
                                name="cover"
                                render={({ field }) => (
                                    <MediaFieldPreview
                                        label={t("fields.cover")}
                                        hideLabel
                                        value={field.value}
                                        onChange={field.onChange}
                                        aspectRatio="16 / 9"
                                        previewSize="large"
                                        fit="cover"
                                    />
                                )}
                            />
                            {errors.cover !== undefined ? <p className="text-danger text-meta">{errors.cover}</p> : null}
                        </div>
                        {values.cover !== null && values.cover !== undefined ? (
                            <Field
                                label={t("fields.coverAlt")}
                                htmlFor={ids.alt}
                                name={name("coverAlt")}
                                hint={t("fields.coverAltHint")}
                                error={errors[`coverAlt.${editingLocale}`]}
                            >
                                <Input
                                    id={ids.alt}
                                    {...textProps}
                                    maxLength={POST_FIELD_MAX.coverAlt}
                                    {...form.register(name("coverAlt"))}
                                />
                            </Field>
                        ) : null}
                    </fieldset>
                </InspectorSection>

                <InspectorSection title={t("fields.excerpt")}>
                    <fieldset disabled={locked} className="min-w-0">
                        <Field
                            label={t("fields.excerpt")}
                            htmlFor={ids.excerpt}
                            name={name("excerpt")}
                            hint={count("excerpt", POST_FIELD_MAX.excerpt)}
                            error={errors[`excerpt.${editingLocale}`]}
                            className="[&>div:first-child]:sr-only"
                        >
                            <Textarea
                                id={ids.excerpt}
                                {...textProps}
                                rows={3}
                                maxLength={POST_FIELD_MAX.excerpt}
                                placeholder={t("fields.excerptAuto")}
                                {...form.register(name("excerpt"))}
                            />
                        </Field>
                    </fieldset>
                </InspectorSection>

                <InspectorSection title={t("fields.author")}>
                    {members !== undefined && !locked ? (
                        <Controller
                            control={form.control}
                            name="authorId"
                            render={({ field }) => (
                                <Select
                                    value={field.value === null ? "" : String(field.value)}
                                    onValueChange={(next) => field.onChange(next === "" ? null : Number(next))}
                                >
                                    <SelectTrigger id={ids.author} aria-label={t("fields.author")} data-testid="post-author">
                                        <SelectValue>
                                            {(value) => {
                                                const member = members.find((row) => String(row.id) === value);
                                                return member === undefined
                                                    ? (post.author?.name ?? t("fields.noAuthor"))
                                                    : memberName(member);
                                            }}
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {members.map((member) => (
                                            <SelectItem key={member.id} value={String(member.id)}>
                                                {memberName(member)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        />
                    ) : (
                        <p className="text-ui" data-testid="post-author-name">
                            {post.author?.name ?? t("fields.noAuthor")}
                        </p>
                    )}
                </InspectorSection>

                <InspectorSection title={t("fields.categories")}>
                    <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3" data-field="categoryIds">
                        <Controller
                            control={form.control}
                            name="categoryIds"
                            render={({ field }) => (
                                <TaxonomyField
                                    id={ids.categories}
                                    source={categorySource}
                                    label={t("fields.categories")}
                                    labelHidden
                                    disabled={locked}
                                    value={field.value}
                                    onChange={(next: TaxonomyId[]) => {
                                        const nextIds = next.map(Number);
                                        field.onChange(nextIds);
                                        form.setValue("primaryCategoryId", primaryAmong(nextIds, values.primaryCategoryId), {
                                            shouldDirty: true,
                                        });
                                    }}
                                />
                            )}
                        />
                        {(errors.categoryIds ?? errors.primaryCategoryId) === undefined ? null : (
                            <p className="text-destructive text-meta" role="alert">
                                {errors.categoryIds ?? errors.primaryCategoryId}
                            </p>
                        )}
                        {(values.categoryIds ?? []).length > 1 ? (
                            <Field
                                label={t("fields.primaryCategory")}
                                htmlFor={ids.primary}
                                hint={t("fields.primaryCategoryHint")}
                            >
                                <Controller
                                    control={form.control}
                                    name="primaryCategoryId"
                                    render={({ field }) => (
                                        <Select
                                            value={String(primaryAmong(values.categoryIds, field.value) ?? "")}
                                            onValueChange={(next) => field.onChange(next === "" ? null : Number(next))}
                                            disabled={locked}
                                        >
                                            <SelectTrigger id={ids.primary} data-testid="post-primary-category">
                                                <SelectValue>
                                                    {(value) => (value === "" ? "" : categoryName(Number(value)))}
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                {values.categoryIds.map((id) => (
                                                    <SelectItem key={id} value={String(id)}>
                                                        {categoryName(id)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    )}
                                />
                            </Field>
                        ) : null}
                    </fieldset>
                </InspectorSection>

                <InspectorSection title={t("fields.tags")}>
                    <fieldset disabled={locked} className="flex min-w-0 flex-col gap-2" data-field="tagIds">
                        <Controller
                            control={form.control}
                            name="tagIds"
                            render={({ field }) => (
                                <TaxonomyField
                                    id={ids.tags}
                                    source={tagSource}
                                    label={t("fields.tags")}
                                    labelHidden
                                    disabled={locked}
                                    value={field.value}
                                    onChange={(next: TaxonomyId[]) => field.onChange(next.map(Number))}
                                />
                            )}
                        />
                        {errors.tagIds === undefined ? null : (
                            <p className="text-destructive text-meta" role="alert">
                                {errors.tagIds}
                            </p>
                        )}
                    </fieldset>
                </InspectorSection>

                <InspectorSection title={t("outline.title")}>
                    <PostOutline headings={headings} onJump={onJump} className="-mx-1.5" />
                </InspectorSection>

                <InspectorSection title={t("fields.details")}>
                    <KeyValueList>
                        <KeyValue
                            label={t("details.published")}
                            value={post.published_at === null ? t("details.never") : formatDate(post.published_at, locale)}
                            title={post.published_at === null ? undefined : formatDateTime(post.published_at, locale)}
                        />
                        <KeyValue
                            label={t("details.updated")}
                            value={formatDate(post.updated_at, locale)}
                            title={formatDateTime(post.updated_at, locale)}
                        />
                        {post.live !== null ? (
                            <>
                                <KeyValue label={t("details.words")} value={formatNumber(post.live.word_count, locale)} />
                                <KeyValue
                                    label={t("details.readingTime")}
                                    value={t("details.minutes", { count: formatNumber(post.live.reading_minutes, locale) })}
                                />
                                <KeyValue label={t("details.version")} value={formatNumber(post.live.number, locale)} />
                            </>
                        ) : null}
                        <KeyValue
                            label={t("details.limit")}
                            value={
                                <span className="tabular-nums">
                                    {t("details.limitValue", {
                                        used: formatNumber(post.limits.used, locale),
                                        max: formatNumber(post.limits.max_posts, locale),
                                    })}
                                </span>
                            }
                        />
                    </KeyValueList>
                    <p className="text-faint text-meta">{tEditor("dropHint")}</p>
                </InspectorSection>
            </TabsContent>

            <TabsContent value="seo" className="flex flex-col">
                <InspectorSection title={t("seo.search")} description={t("seo.searchHint")}>
                    <div className="flex flex-col gap-3">
                        <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3" data-field="seo-search">
                            <Field
                                label={t("seo.title")}
                                htmlFor={ids.seoTitle}
                                name={name("seoTitle")}
                                hint={count("seoTitle", POST_FIELD_MAX.seoTitle)}
                                error={errors[`seoTitle.${editingLocale}`]}
                            >
                                <Input
                                    id={ids.seoTitle}
                                    {...textProps}
                                    maxLength={POST_FIELD_MAX.seoTitle}
                                    {...form.register(name("seoTitle"))}
                                />
                            </Field>
                            <Field
                                label={t("seo.description")}
                                htmlFor={ids.seoDescription}
                                name={name("seoDescription")}
                                hint={count("seoDescription", POST_FIELD_MAX.seoDescription)}
                                error={errors[`seoDescription.${editingLocale}`]}
                            >
                                <Textarea
                                    id={ids.seoDescription}
                                    {...textProps}
                                    rows={3}
                                    maxLength={POST_FIELD_MAX.seoDescription}
                                    {...form.register(name("seoDescription"))}
                                />
                            </Field>
                        </fieldset>
                        <fieldset disabled={access.trashed} className="min-w-0">
                            <Field
                                label={t("seo.keyword")}
                                htmlFor={ids.focus}
                                name={name("focusKeyword")}
                                hint={t("seo.keywordHint")}
                                error={errors[`focusKeyword.${editingLocale}`]}
                            >
                                <Input
                                    id={ids.focus}
                                    {...textProps}
                                    maxLength={POST_FIELD_MAX.focusKeyword}
                                    {...form.register(name("focusKeyword"))}
                                    data-testid="post-focus-keyword"
                                />
                            </Field>
                        </fieldset>
                        <SerpPreview serp={serp} dir={direction} lang={editingLocale} />
                    </div>
                </InspectorSection>
                <InspectorSection title={t("seo.social")} description={t("seo.socialHint")}>
                    <fieldset disabled={locked} className="min-w-0" data-field="ogImage">
                        <Controller
                            control={form.control}
                            name="ogImage"
                            render={({ field }) => (
                                <MediaFieldPreview
                                    label={t("seo.social")}
                                    hideLabel
                                    value={field.value}
                                    onChange={field.onChange}
                                    aspectRatio="1200 / 630"
                                    previewSize="large"
                                    fit="cover"
                                />
                            )}
                        />
                    </fieldset>
                    <SocialCardPreview
                        imageUrl={values.ogImage?.url || values.cover?.url || null}
                        siteName={shop?.name ?? shopHost(shop?.storefrontUrl ?? null)}
                        title={seoTitle.trim() || title.trim()}
                        description={serpFullDescription({ seoDescription, excerpt, autoExcerpt: auto }).text}
                        dir={direction}
                        lang={editingLocale}
                    />
                </InspectorSection>
                <InspectorSection title={t("seo.indexing")}>
                    <fieldset disabled={locked} className="min-w-0">
                        <Controller
                            control={form.control}
                            name="noindex"
                            render={({ field }) => (
                                <SettingRow
                                    htmlFor={ids.noindex}
                                    label={t("seo.noindex")}
                                    hint={t("seo.noindexHint")}
                                    control={
                                        <Switch
                                            id={ids.noindex}
                                            checked={field.value}
                                            disabled={locked}
                                            onCheckedChange={(next) => field.onChange(next)}
                                        />
                                    }
                                />
                            )}
                        />
                    </fieldset>
                    {access.metaLocked && !access.trashed ? <LockedNote /> : null}
                </InspectorSection>
                <InspectorSection title={t("seo.checklist")} description={t("seo.checklistHint")}>
                    <SeoChecklist
                        document={document}
                        title={title}
                        seoTitle={seoTitle}
                        slug={values.slug ?? post.slug}
                        seoDescription={seoDescription}
                        focusKeyword={readLocalized(values.focusKeyword, editingLocale)}
                        onFixTypography={onFixTypography}
                        canFix={!access.trashed}
                    />
                </InspectorSection>
            </TabsContent>
        </Tabs>
    );
}

/** A member as the author select shows them. */
function memberName(member: TeamMember): string {
    return member.display_name ?? member.email ?? member.phone ?? String(member.id);
}
