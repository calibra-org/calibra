"use client";

import { postSlugProblem } from "@raayti/links";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";

import { REVEAL_EVENT } from "#/components/record/record-form";
import { Button, IconButton } from "#/components/ui/button";
import { Combobox, type ComboboxOption } from "#/components/ui/combobox";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Switch } from "#/components/ui/switch";
import { UserAvatar } from "#/components/UserAvatar";
import { CalendarClock, ChevronDown, Copy, ExternalLink, Info } from "#/icons";
import { formatDate, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import { slugBlocksSave, type SlugState } from "#/lib/pages/page-helpers";
import { postPath } from "#/lib/posts/post-helpers";
import {
    type AdminPost,
    usePinPost,
    usePostSlugCheck,
    usePostVisibility,
    useUnschedulePost,
    useUpdatePost,
} from "#/lib/queries/posts";
import type { TeamMember } from "#/lib/queries/team";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { memberContact, memberLabel } from "#/lib/team/member-label";
import { cn } from "#/lib/utils";
import { isoToSchedule, type ScheduleValue, scheduleToIso } from "#/views/marketing/shared/schedule";
import { ScheduleField } from "#/views/marketing/shared/schedule-field";
import { SlugField, type SlugCheckHook } from "#/views/pages/shared/slug-field";
import { PostStatus } from "#/views/posts/shared/post-status";
import { UrlPath } from "#/views/posts/shared/url-path";

import type { PostMetaValues } from "../form";
import { SummaryRow } from "../inspector-section";
import type { PublishChoice } from "../publish-dialog";

import { type InspectorAccess, LockedNote } from "./access";

/** The post slug check, typed as `SlugField`'s check hook (a module-level function, so it is stable). */
const usePostSlugVerdict: SlugCheckHook = (slug, postId, enabled) => usePostSlugCheck(slug, postId, enabled);

/** `/blog/` before the slug, in the field and the address row. */
const BLOG_PREFIX = "/blog/";

export interface PublishZoneProps {
    post: AdminPost;
    access: InspectorAccess;
    /** The shop's team (admin and up); `undefined` for staff, who cannot list it. */
    members: TeamMember[] | undefined;
    errors: Record<string, string>;
    slugState: SlugState;
    onSlugState: (state: SlugState) => void;
    /** «همین حالا» or a time picked in the zone and not yet confirmed (`null`: nothing picked). */
    pendingPublish: PublishChoice | null;
    onPendingPublishChange: (choice: PublishChoice | null) => void;
    /** Opens the publish dialog, seeded with `pendingPublish`. */
    onOpenPublish: () => void;
    /** The post's address on the shop (copied by the address row), `null` without a storefront. */
    addressUrl: string | null;
    /** Its address while shoppers can read it (the open-in-store button), else `null`. */
    liveUrl: string | null;
    /** The readiness meter, under the rows (left out on a trashed post). */
    health?: ReactNode;
}

/**
 * Zone A of the inspector, «انتشار»: always on top, above the tabs. The status and the last save on
 * one line, then the publishing facts as summary rows whose values open small editors (when it
 * goes live, visibility, the pin, the address, the author), the staff line, and the readiness meter.
 */
export function PublishZone({
    post,
    access,
    members,
    errors,
    slugState,
    onSlugState,
    pendingPublish,
    onPendingPublishChange,
    onOpenPublish,
    addressUrl,
    liveUrl,
    health,
}: PublishZoneProps) {
    const t = useTranslations("PostEditor.zone");
    const tFields = useTranslations("PostEditor.fields");
    const locale = useLocale() as Locale;
    /** The latest write of either kind: a draft save, or a settings / schedule change. */
    const savedAt =
        post.draft_saved_at !== null && Date.parse(post.draft_saved_at) > Date.parse(post.updated_at)
            ? post.draft_saved_at
            : post.updated_at;
    const locked = !access.canPublish || access.trashed;

    return (
        <section
            aria-label={t("title")}
            data-testid="post-status-section"
            className="flex flex-col border-sidebar-border border-b px-5 pt-4 pb-3"
        >
            <div className="flex h-8 items-center justify-between gap-2">
                <PostStatus
                    status={post.display_status}
                    unpublished={post.has_unpublished_changes}
                    scheduledAt={post.scheduled_publish_at}
                />
                <span className="min-w-0 truncate text-meta text-muted-foreground tabular-nums">
                    {[
                        post.live === null ? null : tFields("liveVersion", { number: formatNumber(post.live.number, locale) }),
                        t("savedAgo", { when: formatRelativeTime(savedAt, locale) }),
                    ]
                        .filter((part) => part !== null)
                        .join(t("separator"))}
                </span>
            </div>

            <div className="mt-1 flex flex-col">
                <PublishRow
                    post={post}
                    readOnly={locked}
                    pendingPublish={pendingPublish}
                    onPendingPublishChange={onPendingPublishChange}
                    onOpenPublish={onOpenPublish}
                />
                <VisibilityRow post={post} locked={locked} />
                <PinRow post={post} locked={locked} />
                <AddressRow
                    post={post}
                    access={access}
                    errors={errors}
                    slugState={slugState}
                    onSlugState={onSlugState}
                    addressUrl={addressUrl}
                    liveUrl={liveUrl}
                />
                <AuthorRow post={post} members={members} locked={access.metaLocked || access.trashed} />
            </div>

            {access.metaLocked && !access.trashed ? (
                <div className="mt-2">
                    <LockedNote />
                </div>
            ) : !access.canPublish ? (
                <p className="mt-2 flex items-start gap-2 text-meta text-muted-foreground" data-testid="post-staff-note">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {tFields("staffNote")}
                </p>
            ) : null}

            {health === undefined ? null : <div className="mt-3 border-border-subtle border-t pt-3">{health}</div>}
        </section>
    );
}

/** A scheduled time with the calendar-clock mark (red when it has already passed). */
function ScheduledValue({ at }: { at: string }) {
    const locale = useLocale() as Locale;
    const [now] = useState(Date.now);
    const past = Date.parse(at) <= now;
    return (
        <>
            <CalendarClock className={cn("size-3.5 shrink-0", past ? "text-danger" : "text-info")} aria-hidden="true" />
            <span className={cn("truncate", past && "text-danger")}>{formatDateTime(at, locale)}</span>
        </>
    );
}

/** The time a newly picked publish day starts with: the next full hour today, else 09:00. */
export function defaultPublishTime(date: string, now: Date = new Date()): string {
    const wall = isoToSchedule(now.toISOString());
    if (date !== wall.date) return "09:00";
    const hour = Number(wall.time.slice(0, 2)) + 1;
    return hour > 23 ? "23:59" : `${String(hour).padStart(2, "0")}:00`;
}

/**
 * What the «انتشار» row shows for a draft or a scheduled post: the choice picked in the zone
 * first («همین حالا», or the time last entered, even a past one, which reads red), else the saved
 * schedule, else «همین حالا».
 */
export function pendingTime(
    choice: PublishChoice | null,
    scheduledAt: string | null,
): { when: "now" | "later"; at: string | null } {
    if (choice?.when === "now") return { when: "now", at: null };
    if (choice?.when === "later") return { when: "later", at: choice.at };
    return scheduledAt === null ? { when: "now", at: null } : { when: "later", at: scheduledAt };
}

/**
 * «انتشار»: when the post goes live. A draft or a scheduled post picks «همین حالا» or a time (the
 * header's primary then follows the choice, and the dialog opens on it); a scheduled one can also
 * be unscheduled here. A published post can move its first-publish date into the past (it orders
 * the blog). Staff see the value only.
 */
function PublishRow({
    post,
    readOnly,
    pendingPublish,
    onPendingPublishChange,
    onOpenPublish,
}: {
    post: AdminPost;
    readOnly: boolean;
    pendingPublish: PublishChoice | null;
    onPendingPublishChange: (choice: PublishChoice | null) => void;
    onOpenPublish: () => void;
}) {
    const t = useTranslations("PostEditor.zone");
    const tPublish = useTranslations("PostEditor.publish");
    const locale = useLocale() as Locale;
    const [open, setOpen] = useState(false);
    const published = post.published_at !== null && post.scheduled_publish_at === null && post.live !== null;
    const shown = pendingTime(pendingPublish, post.scheduled_publish_at);

    let value: ReactNode;
    if (published) value = <span className="truncate">{formatDate(post.published_at!, locale)}</span>;
    else if (shown.at !== null) value = <ScheduledValue at={shown.at} />;
    else if (shown.when === "later") value = <span className="truncate text-muted-foreground">{tPublish("later")}</span>;
    else value = <span className="truncate">{t("now")}</span>;

    return (
        <SummaryRow
            label={t("publish")}
            value={value}
            readOnly={readOnly}
            open={open}
            onOpenChange={setOpen}
            popoverLabel={t("publishEdit")}
            popoverClassName="w-80"
            testId="post-publish-time"
            popover={
                published ? (
                    <PublishedAtEditor post={post} onDone={() => setOpen(false)} />
                ) : (
                    <ScheduleEditor
                        post={post}
                        pendingPublish={pendingPublish}
                        onPendingPublishChange={onPendingPublishChange}
                        onOpenPublish={() => {
                            setOpen(false);
                            onOpenPublish();
                        }}
                        onUnscheduled={() => setOpen(false)}
                    />
                )
            }
        />
    );
}

/** A draft's or a scheduled post's «همین حالا | زمان‌بندی» with the time, unschedule and the publish button. */
function ScheduleEditor({
    post,
    pendingPublish,
    onPendingPublishChange,
    onOpenPublish,
    onUnscheduled,
}: {
    post: AdminPost;
    pendingPublish: PublishChoice | null;
    onPendingPublishChange: (choice: PublishChoice | null) => void;
    onOpenPublish: () => void;
    onUnscheduled: () => void;
}) {
    const t = useTranslations("PostEditor.zone");
    const tPublish = useTranslations("PostEditor.publish");
    const tFields = useTranslations("PostEditor.fields");
    const scheduleId = useId();
    const unschedule = useUnschedulePost(post.id);
    const seed = pendingTime(pendingPublish, post.scheduled_publish_at);
    const [when, setWhen] = useState<"now" | "later">(seed.when);
    const [schedule, setSchedule] = useState<ScheduleValue>(() => isoToSchedule(seed.at));
    const [error, setError] = useState<string | null>(() =>
        seed.at !== null && Date.parse(seed.at) <= Date.now() ? tPublish("schedulePast") : null,
    );
    const [today] = useState(() => isoToSchedule(new Date().toISOString()).date);

    /** Every edit is the choice the dialog opens with, a past time included (the row reads it red). */
    const pick = (next: ScheduleValue) => {
        setSchedule(next);
        const iso = next.date === "" ? null : scheduleToIso(next);
        onPendingPublishChange({ when: "later", at: iso });
        setError(iso !== null && Date.parse(iso) <= Date.now() ? tPublish("schedulePast") : null);
    };

    return (
        <>
            <SegmentedControl
                aria-label={tPublish("whenLabel")}
                size="sm"
                value={when}
                onValueChange={(next) => {
                    setWhen(next);
                    if (next === "now") {
                        setError(null);
                        onPendingPublishChange({ when: "now" });
                    } else pick(schedule);
                }}
                className="w-full"
            >
                <SegmentedControlItem value="now" className="flex-1">
                    {tPublish("now")}
                </SegmentedControlItem>
                <SegmentedControlItem value="later" className="flex-1">
                    {tPublish("later")}
                </SegmentedControlItem>
            </SegmentedControl>
            {when === "later" ? (
                <div className="flex flex-col gap-1.5">
                    <ScheduleField
                        id={scheduleId}
                        label={tPublish("scheduleLabel")}
                        value={schedule}
                        invalid={error !== null}
                        min={today}
                        defaultTime={defaultPublishTime}
                        onChange={pick}
                    />
                    {error === null ? null : (
                        <p role="alert" className="text-danger text-meta" data-testid="post-schedule-error">
                            {error}
                        </p>
                    )}
                </div>
            ) : null}
            <div className="flex items-center justify-end gap-2">
                {post.scheduled_publish_at !== null ? (
                    <Button
                        type="button"
                        variant="ghost"
                        tone="danger"
                        size="xs"
                        className="me-auto"
                        isLoading={unschedule.isPending}
                        onClick={() =>
                            void runWithToast(
                                async () => {
                                    await unschedule.mutateAsync();
                                    onPendingPublishChange(null);
                                    onUnscheduled();
                                },
                                { success: tFields("unscheduled"), error: tFields("unscheduleFailed") },
                            )
                        }
                        data-testid="post-unschedule"
                    >
                        {tFields("unschedule")}
                    </Button>
                ) : null}
                <Button type="button" variant="outline" size="xs" onClick={onOpenPublish} data-testid="post-zone-publish">
                    {when === "later" ? t("scheduleAction") : t("publishAction")}
                </Button>
            </div>
        </>
    );
}

/**
 * A published post's first-publish date: any moment up to now; a future one is a schedule instead.
 * The editor works in whole minutes, so a value left as it opened sends nothing (the stored instant
 * keeps its seconds, and no audit row is written).
 */
function PublishedAtEditor({ post, onDone }: { post: AdminPost; onDone: () => void }) {
    const t = useTranslations("PostEditor.zone");
    const reasons = useTranslations("Common.reasons");
    const id = useId();
    const dateId = useId();
    const update = useUpdatePost(post.id);
    const initial = useMemo(() => isoToSchedule(post.published_at), [post.published_at]);
    const [value, setValue] = useState<ScheduleValue>(initial);
    const [error, setError] = useState<string | null>(null);
    const [today] = useState(() => isoToSchedule(new Date().toISOString()).date);
    const unchanged = value.date === initial.date && value.time === initial.time;

    const save = async () => {
        if (unchanged) {
            onDone();
            return;
        }
        const iso = scheduleToIso(value);
        if (iso === null) return;
        if (Date.parse(iso) > Date.now()) {
            setError(t("publishedAtFuture"));
            return;
        }
        const saved = await runWithToast(() => update.mutateAsync({ published_at: iso }), {
            success: t("publishedAtSaved"),
            error: t("publishedAtFailed"),
        });
        if (saved !== undefined) onDone();
    };

    return (
        <>
            <div className="flex items-center gap-1 font-medium text-ui">
                <label htmlFor={dateId}>{t("publishedAtLabel")}</label>
                <HelperTooltip>{t("publishedAtHint")}</HelperTooltip>
            </div>
            <ScheduleField
                id={id}
                dateId={dateId}
                label={t("publishedAtLabel")}
                labelHidden
                value={value}
                invalid={error !== null}
                max={today}
                onChange={(next) => {
                    setValue(next);
                    setError(null);
                }}
            />
            {error === null ? null : (
                <p role="alert" className="text-danger text-meta" data-testid="post-published-at-error">
                    {error}
                </p>
            )}
            <div className="flex justify-end">
                <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    isLoading={update.isPending}
                    disabledReason={
                        value.date === "" ? reasons("dateRequired") : unchanged ? reasons("nothingChanged") : undefined
                    }
                    onClick={() => void save()}
                    data-testid="post-published-at-save"
                >
                    {t("publishedAtSave")}
                </Button>
            </div>
        </>
    );
}

/** «نمایش»: shown on the store or hidden (settle-then-persist, `posts.publish`); off before the first publish. */
function VisibilityRow({ post, locked }: { post: AdminPost; locked: boolean }) {
    const t = useTranslations("PostEditor.zone");
    const tFields = useTranslations("PostEditor.fields");
    const switchId = useId();
    const visibility = usePostVisibility(post.id);
    const neverPublished = post.published_at === null;
    const visible = useSettleMutation({
        committedValue: post.visible,
        mutate: (next: boolean) =>
            runWithToast(() => visibility.mutateAsync(next), { error: tFields("visibleFailed") }, { rethrow: true }),
    });
    const on = visible.pending && post.deleted_at === null;
    let value = on ? t("visibleValue") : t("hiddenValue");
    if (neverPublished) value = t("afterPublish");
    return (
        <SummaryRow
            label={<label htmlFor={switchId}>{t("visibility")}</label>}
            hint={t("visibilityHint")}
            value={<span className={cn("truncate", neverPublished && "text-muted-foreground")}>{value}</span>}
            action={
                <Switch
                    id={switchId}
                    checked={on}
                    disabled={locked || neverPublished}
                    onCheckedChange={(next) => visible.setPending(next)}
                    data-testid="post-visible-switch"
                />
            }
        />
    );
}

/** «سنجاق»: kept at the top of the blog (settle-then-persist, `posts.publish`). */
function PinRow({ post, locked }: { post: AdminPost; locked: boolean }) {
    const t = useTranslations("PostEditor.zone");
    const tFields = useTranslations("PostEditor.fields");
    const switchId = useId();
    const pin = usePinPost();
    const pinned = useSettleMutation({
        committedValue: post.pinned,
        mutate: (next: boolean) =>
            runWithToast(
                () => pin.mutateAsync({ id: post.id, pinned: next }),
                { error: tFields("pinFailed") },
                { rethrow: true },
            ),
    });
    return (
        <SummaryRow
            label={<label htmlFor={switchId}>{t("pin")}</label>}
            hint={tFields("pinnedHint")}
            value={<span className="truncate">{pinned.pending ? t("pinnedValue") : t("notPinned")}</span>}
            action={
                <Switch
                    id={switchId}
                    checked={pinned.pending}
                    disabled={locked}
                    onCheckedChange={(next) => pinned.setPending(next)}
                    data-testid="post-pinned-switch"
                />
            }
        />
    );
}

/**
 * «نشانی»: `/blog/<slug>` (left to right, the slug in full colour), copy and open-in-store at the
 * end; the value opens the slug field with the rename notice and the old addresses. The slug stays
 * in the meta form: closing the popover keeps the edit, ⌘S or «ذخیرهٔ تنظیمات» saves it. A bad slug
 * turns the value red, and a failed save opens the popover (`record:reveal`).
 */
function AddressRow({
    post,
    access,
    errors,
    slugState,
    onSlugState,
    addressUrl,
    liveUrl,
}: {
    post: AdminPost;
    access: InspectorAccess;
    errors: Record<string, string>;
    slugState: SlugState;
    onSlugState: (state: SlugState) => void;
    addressUrl: string | null;
    liveUrl: string | null;
}) {
    const t = useTranslations("PostEditor.zone");
    const tFields = useTranslations("PostEditor.fields");
    const form = useFormContext<PostMetaValues>();
    const slug = useWatch({ control: form.control, name: "slug" }) ?? post.slug;
    const copy = useCopyToClipboard(t("copied"));
    const [open, setOpen] = useState(false);
    const rowRef = useRef<HTMLDivElement>(null);
    const locked = access.metaLocked || access.trashed;
    const bad = errors.slug !== undefined || slugBlocksSave(slugState);
    useEffect(() => {
        const node = rowRef.current;
        if (node === null) return;
        const onReveal = () => setOpen(true);
        node.addEventListener(REVEAL_EVENT, onReveal);
        return () => node.removeEventListener(REVEAL_EVENT, onReveal);
    }, []);
    const shown = slug.replace(/-+$/, "") || post.slug;
    const renamed = slug.replace(/-+$/, "") !== post.slug && post.published_at !== null;

    return (
        <div ref={rowRef} data-field="slug">
            <SummaryRow
                label={t("address")}
                tone={bad ? "danger" : "default"}
                open={open}
                onOpenChange={setOpen}
                readOnly={access.trashed}
                popoverLabel={t("editAddress")}
                testId="post-address"
                value={<UrlPath path={postPath(shown)} prefixClassName={bad ? undefined : "text-muted-foreground"} />}
                action={
                    <>
                        {addressUrl === null ? null : (
                            <IconButton
                                type="button"
                                size="xs"
                                variant="ghost"
                                aria-label={t("copy")}
                                onClick={() => copy(addressUrl)}
                                data-testid="post-address-copy"
                            >
                                <Copy aria-hidden="true" />
                            </IconButton>
                        )}
                        {liveUrl === null ? null : (
                            <IconButton
                                size="xs"
                                variant="ghost"
                                aria-label={t("open")}
                                render={<a href={liveUrl} target="_blank" rel="noopener noreferrer" aria-label={t("open")} />}
                                data-testid="post-address-open"
                            >
                                <ExternalLink aria-hidden="true" />
                            </IconButton>
                        )}
                    </>
                }
                popover={
                    <>
                        <fieldset disabled={locked} className="flex min-w-0 flex-col gap-2">
                            <Controller
                                control={form.control}
                                name="slug"
                                render={({ field }) => (
                                    <SlugField
                                        variant="compact"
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
                        </fieldset>
                        {renamed ? (
                            <p
                                className="flex items-start gap-2 text-meta text-muted-foreground"
                                data-testid="post-rename-notice"
                            >
                                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                {tFields("renameNotice")}
                            </p>
                        ) : null}
                        {post.old_slugs.length > 0 ? (
                            <div className="flex flex-col gap-1.5">
                                <span className="font-medium text-meta text-muted-foreground">{t("oldSlugs")}</span>
                                <ul className="flex flex-wrap gap-1.5">
                                    {post.old_slugs.map((old) => (
                                        <li key={old}>
                                            <UrlPath
                                                path={postPath(old)}
                                                prefixClassName=""
                                                className="rounded-sm bg-inset px-1.5 py-0.5 text-meta"
                                            />
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                    </>
                }
            />
        </div>
    );
}

/** The 20px avatar of a member (their photo, else initials). */
function MemberAvatar({ member, name }: { member: TeamMember | undefined; name: string }) {
    return (
        <UserAvatar
            image={member?.avatar}
            displayName={name}
            email={member?.email ?? ""}
            px={20}
            letters={1}
            className="size-5 text-[0.625rem]"
        />
    );
}

/**
 * «نویسنده»: the author's avatar and name; admins pick another member from a searchable list (name,
 * email or phone), staff and trashed posts see it read-only.
 */
function AuthorRow({ post, members, locked }: { post: AdminPost; members: TeamMember[] | undefined; locked: boolean }) {
    const t = useTranslations("PostEditor.zone");
    const tFields = useTranslations("PostEditor.fields");
    const form = useFormContext<PostMetaValues>();
    const byId = useMemo(() => new Map((members ?? []).map((member) => [member.id, member])), [members]);
    const options = useMemo<ComboboxOption[]>(
        () =>
            (members ?? []).map((member) => ({
                id: member.id,
                label: memberLabel(member),
                sublabel: memberContact(member),
            })),
        [members],
    );
    const onSearch = useCallback(
        async (query: string) => {
            const needle = query.trim().toLocaleLowerCase();
            if (needle === "") return options;
            return options.filter((option) =>
                [option.label, option.sublabel ?? ""].some((text) => text.toLocaleLowerCase().includes(needle)),
            );
        },
        [options],
    );
    const onResolve = useCallback(async ([id]: [number | string]) => options.filter((option) => option.id === id), [options]);
    const fallbackName = post.author?.name ?? tFields("noAuthor");

    if (members === undefined || locked) {
        const member = post.author === null ? undefined : byId.get(post.author.id);
        return (
            <SummaryRow
                label={tFields("author")}
                value={
                    <>
                        <MemberAvatar member={member} name={fallbackName} />
                        <span className="truncate" data-testid="post-author-name">
                            {member === undefined ? fallbackName : memberLabel(member)}
                        </span>
                    </>
                }
            />
        );
    }

    return (
        <div className="grid min-h-8 grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-2" data-slot="summary-row">
            <span className="truncate text-muted-foreground text-ui">{tFields("author")}</span>
            <Controller
                control={form.control}
                name="authorId"
                render={({ field }) => (
                    <Combobox
                        value={field.value}
                        onValueChange={(next) => field.onChange(next === null ? null : Number(next))}
                        onSearch={onSearch}
                        onResolve={onResolve}
                        preload
                        align="end"
                        labels={{ placeholder: fallbackName, search: t("authorSearch"), empty: t("authorEmpty") }}
                        renderOptionMedia={(option) => {
                            const member = byId.get(Number(option.id));
                            return (
                                <UserAvatar
                                    image={member?.avatar}
                                    displayName={option.label}
                                    email={member?.email ?? ""}
                                    px={24}
                                    letters={1}
                                    className="size-6 text-micro"
                                />
                            );
                        }}
                        renderTriggerButton={(props, option) => {
                            const member = field.value === null ? undefined : byId.get(field.value);
                            const name = option?.label ?? (member === undefined ? fallbackName : memberLabel(member));
                            return (
                                <button
                                    {...props}
                                    type="button"
                                    aria-label={t("changeAuthor", { name })}
                                    data-testid="post-author"
                                    className={cn(
                                        "-ms-2 flex h-8 min-w-0 max-w-full items-center gap-1.5 justify-self-start rounded-md px-2 text-start text-foreground text-ui outline-none",
                                        "transition-colors duration-150 hover:bg-accent hover:duration-0 data-[popup-open]:bg-accent motion-reduce:transition-none",
                                        "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                                    )}
                                >
                                    <MemberAvatar member={member} name={name} />
                                    <span className="min-w-0 truncate">{name}</span>
                                    <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                                </button>
                            );
                        }}
                    />
                )}
            />
            <span />
        </div>
    );
}
