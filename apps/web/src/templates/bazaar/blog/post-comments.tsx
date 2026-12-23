"use client";

import { Clock, Lock, MessageCircle, MessageSquareText, Store, ThumbsDown, ThumbsUp } from "lucide-react";
import { useLocale } from "next-intl";
import { type FormEvent, useId, useRef, useState } from "react";

import {
    type AnyComment,
    COMMENT_BODY_MAX,
    COMMENT_COUNTER_WARN,
    COMMENTS_ANCHOR,
    type CommentSort,
    commentDate,
    commentInitial,
    commentTextState,
    type PostComment,
} from "#/lib/blog/comments";
import {
    useCommentVote,
    useCommentWrites,
    useFocusOnMount,
    useNearViewport,
    usePostComments,
} from "#/lib/client/use-post-comments";
import { useSaveProfileName, useSession } from "#/lib/client/use-session";
import { formatNumber } from "#/lib/format";
import { usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { Badge } from "../ui/badge";
import { Button, ButtonLink } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { Input, Textarea } from "../ui/field";
import { ShopLink } from "../ui/link";
import { useOverlay } from "../ui/overlay";
import { FOCUS_RING, pressable } from "../ui/styles";
import { useToast } from "../ui/toast";

/** The section's copy (`bazaar.blog.comments`, raw: placeholders are filled here), passed from the server view. */
export type CommentsCopy = Record<string, string>;

/** The list's frame and type, shared with its placeholder. */
const THREAD_LIST = "flex flex-col divide-y divide-divider rounded-card border border-divider";
const THREAD_ROW = "px-4 py-4 sm:px-5";
const COMMENT_BODY = "mt-1.5 text-body leading-7";
const COMPOSER_ROWS = 4;

/** The most placeholder rows: past them the list is far below the screen anyway. */
const SKELETON_ROWS = 6;

/** Fills `{name}` placeholders of a raw message. */
function fill(template: string | undefined, values: Record<string, string | number> = {}): string {
    return (template ?? "").replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}

interface Ctx {
    postId: number;
    copy: CommentsCopy;
    locale: string;
    now: number;
    shopName: string;
    signedIn: boolean;
    /** Whether the page knows yet if the reader is signed in. */
    known: boolean;
    signInHref: string;
    open: boolean;
    needsName: boolean;
    /** The signed-in shopper's profile name parts (`""` when unset). */
    firstName: string;
    lastName: string;
    writes: ReturnType<typeof useCommentWrites>;
    askDelete: (comment: AnyComment) => void;
}

/**
 * The post's comments «دیدگاه‌ها», Zoomit-style in the blog's thin-border design: the title with the
 * public count and a newest / most-liked switch, the composer (a sign-in prompt for guests, a closed
 * note when the post takes no comments), then the threads, each with its replies one level in. A
 * comment shows its avatar initial, name, the shop badge on the shop's replies, a relative date,
 * like / dislike with counts, reply, and the author's own edit / delete while the API still allows
 * them; the author alone sees their comments that wait for a moderator. Everything is read in the
 * browser once the section nears the viewport, so the cached post page carries nothing personal.
 */
export function PostComments({
    postId,
    enabled,
    initialCount,
    copy,
    shopName,
}: {
    postId: number;
    /** The cached payload's switch; the live list's own answer wins once it lands. */
    enabled: boolean;
    initialCount: number;
    copy: CommentsCopy;
    shopName: string;
}) {
    const locale = useLocale();
    const titleId = useId();
    const ref = useRef<HTMLElement>(null);
    const near = useNearViewport(ref);
    const [sort, setSort] = useState<CommentSort>("newest");
    const list = usePostComments(postId, sort, near);
    const { session, signedIn, known } = useSession();
    const pathname = usePathname();
    const writes = useCommentWrites(postId);
    const toast = useToast();
    const confirm = useOverlay<AnyComment>();
    const [deleting, setDeleting] = useState(false);
    const open = list.meta?.comments_enabled ?? enabled;
    const count = list.meta?.comment_count ?? initialCount;
    /** The page carries the count, so a post nobody commented on says so at once instead of growing the note later. */
    const nothing = list.meta ? list.threads.length === 0 : count === 0 && !list.isError;
    const sortable = list.meta ? list.threads.length > 1 : count > 1;
    const ctx: Ctx = {
        postId,
        copy,
        locale,
        now: list.readAt,
        shopName,
        signedIn,
        known,
        signInHref: routes.login.generate(undefined, { next: `${pathname}#${COMMENTS_ANCHOR}` }),
        open,
        needsName: signedIn && !session?.name?.trim(),
        firstName: session?.firstName ?? "",
        lastName: session?.lastName ?? "",
        writes,
        askDelete: confirm.open,
    };

    const removeConfirmed = async () => {
        const target = confirm.payload;
        if (!target) return;
        setDeleting(true);
        const result = await writes.remove(target);
        setDeleting(false);
        confirm.close();
        toast(result.ok ? { title: copy.deleted, tone: "success" } : { title: result.error, tone: "error" });
    };

    return (
        <section
            ref={ref}
            id={COMMENTS_ANCHOR}
            aria-labelledby={titleId}
            className="scroll-mt-[calc(var(--sticky-top)+1rem)] border-t border-divider pt-6"
        >
            <div className={cn("flex flex-wrap items-center justify-between gap-3", count > 1 && "min-h-9")}>
                <h2 id={titleId} className="flex items-center gap-2 text-title-sm font-bold text-foreground">
                    <MessageSquareText aria-hidden="true" className="size-4.5 text-muted-foreground" />
                    {copy.title}
                    {count > 0 ? (
                        <span className="rounded-pill bg-chip px-2 py-0.5 text-caption font-medium text-muted-foreground tabular-nums">
                            {formatNumber(count, locale)}
                        </span>
                    ) : null}
                </h2>
                {sortable ? <SortSwitch sort={sort} onChange={setSort} copy={copy} /> : null}
            </div>

            <div className="mt-4">
                <ComposerArea ctx={ctx} />
            </div>

            {list.pending.length > 0 ? (
                <ul className="mt-5 flex flex-col gap-3">
                    {list.pending.map((comment) => (
                        <li key={comment.id}>
                            <Thread comment={comment} ctx={ctx} />
                        </li>
                    ))}
                </ul>
            ) : null}

            <div className="mt-5" aria-busy={list.isLoading || undefined}>
                {!list.meta && !list.isError && count > 0 ? <CommentsSkeleton rows={Math.min(count, SKELETON_ROWS)} /> : null}
                {list.isError ? (
                    <div className="flex items-center justify-between gap-3 rounded-card border border-divider px-4 py-3 text-body-sm text-muted-foreground">
                        {copy.loadError}
                        <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
                            {copy.retry}
                        </Button>
                    </div>
                ) : null}
                {nothing && list.pending.length === 0 ? (
                    <div className="flex flex-col items-center gap-1 rounded-card border border-dashed border-divider px-4 py-8 text-center">
                        <MessageCircle aria-hidden="true" className="mb-1 size-6 text-muted-foreground" />
                        <p className="text-body font-bold text-foreground">{copy.emptyTitle}</p>
                        {open ? <p className="text-body-sm text-muted-foreground">{copy.emptyBody}</p> : null}
                    </div>
                ) : null}
                {list.threads.length > 0 ? (
                    <ul className={THREAD_LIST}>
                        {list.threads.map((comment) => (
                            <li key={comment.id} className={THREAD_ROW}>
                                <Thread comment={comment} ctx={ctx} />
                            </li>
                        ))}
                    </ul>
                ) : null}
                {list.hasNextPage ? (
                    <div className="mt-4 flex justify-center">
                        <Button
                            variant="outline"
                            size="sm"
                            loading={list.isFetchingNextPage}
                            onClick={() => void list.fetchNextPage()}
                        >
                            {copy.loadMore}
                        </Button>
                    </div>
                ) : null}
            </div>

            {confirm.payload ? (
                <Dialog
                    {...confirm.props}
                    size="sm"
                    title={copy.deleteConfirm}
                    footer={
                        <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="sm" onClick={confirm.close}>
                                {copy.cancel}
                            </Button>
                            <Button variant="danger" size="sm" loading={deleting} onClick={() => void removeConfirmed()}>
                                {copy.delete}
                            </Button>
                        </div>
                    }
                >
                    <p className="px-5 py-4 text-body-sm text-muted-foreground">{copy.deleteConfirmBody}</p>
                </Dialog>
            ) : null}
        </section>
    );
}

/** Newest / most liked, as a two-button segment (`aria-pressed`). */
function SortSwitch({ sort, onChange, copy }: { sort: CommentSort; onChange: (sort: CommentSort) => void; copy: CommentsCopy }) {
    const options: Array<[CommentSort, string]> = [
        ["newest", copy.sortNewest ?? ""],
        ["top", copy.sortTop ?? ""],
    ];
    return (
        <fieldset className="inline-flex rounded-control border border-divider p-0.5">
            <legend className="sr-only">{copy.sortLabel}</legend>
            {options.map(([value, label]) => (
                <button
                    key={value}
                    type="button"
                    aria-pressed={sort === value}
                    onClick={() => onChange(value)}
                    className={cn(
                        "rounded-[calc(var(--radius-control)-2px)] px-3 py-1 text-body-sm font-medium",
                        sort === value ? "bg-chip-active text-foreground" : "text-muted-foreground hover:text-foreground",
                        pressable(),
                        FOCUS_RING,
                    )}
                >
                    {label}
                </button>
            ))}
        </fieldset>
    );
}

/** The composer, the guest's sign-in prompt, or the closed note. */
function ComposerArea({ ctx }: { ctx: Ctx }) {
    const { copy } = ctx;
    if (!ctx.open) {
        return (
            <div className="flex items-start gap-3 rounded-card border border-divider bg-band px-4 py-3">
                <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div>
                    <p className="text-body-sm font-bold text-foreground">{copy.closedTitle}</p>
                    <p className="text-body-sm text-muted-foreground">{copy.closedBody}</p>
                </div>
            </div>
        );
    }
    if (!ctx.known) {
        return (
            <>
                <div className="in-data-shopper:hidden">
                    <GuestPrompt ctx={ctx} />
                </div>
                <ComposerSkeleton copy={copy} />
            </>
        );
    }
    if (!ctx.signedIn) return <GuestPrompt ctx={ctx} />;
    return (
        <div className="flex flex-col gap-3">
            {ctx.needsName ? null : <CommenterIdentity ctx={ctx} />}
            <CommentForm ctx={ctx} parentId={null} />
        </div>
    );
}

function GuestPrompt({ ctx }: { ctx: Ctx }) {
    const { copy } = ctx;
    return (
        <div className="flex flex-col gap-3 rounded-card border border-divider px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
                <p className="text-body font-bold text-foreground">{copy.guestTitle}</p>
                <p className="mt-0.5 text-body-sm text-muted-foreground">{copy.guestBody}</p>
            </div>
            <ButtonLink href={ctx.signInHref} size="sm" variant="primary" prefetch="none" className="shrink-0">
                {copy.guestCta}
            </ButtonLink>
        </div>
    );
}

/**
 * The composer's place in a returning shopper's browser (`<html data-shopper>`, see
 * `shell/shopper-hint.ts`) until the page knows who they are: the same rows, out of reach.
 */
function ComposerSkeleton({ copy }: { copy: CommentsCopy }) {
    return (
        <div inert className="hidden flex-col gap-3 in-data-shopper:flex">
            <div className="flex h-8 items-center gap-2.5">
                <Skeleton shape="circle" className="size-8 shrink-0" />
                <SkeletonText className="flex-1 text-body-sm" widths={["w-40"]} />
            </div>
            <div className="flex flex-col gap-2">
                <Textarea readOnly rows={COMPOSER_ROWS} placeholder={copy.composerPlaceholder} />
                <div className="h-8" />
            </div>
        </div>
    );
}

/**
 * Who the comment is posted as: the signed-in shopper's profile name (one account across the shop)
 * with «تغییر نام», which edits the profile itself, so every page and later comment shows the new
 * name. Comments already posted keep the name they were written under.
 */
function CommenterIdentity({ ctx }: { ctx: Ctx }) {
    const { copy } = ctx;
    const toast = useToast();
    const saveName = useSaveProfileName();
    const [editing, setEditing] = useState(false);
    const [first, setFirst] = useState(ctx.firstName);
    const [last, setLast] = useState(ctx.lastName);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const name = [ctx.firstName, ctx.lastName].filter(Boolean).join(" ");

    if (!editing) {
        const [before, after] = (copy.commentingAs ?? "{name}").split("{name}");
        return (
            <div className="flex items-center gap-2.5">
                <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-body-sm font-bold text-accent-ink"
                >
                    {commentInitial(name)}
                </span>
                <p className="min-w-0 flex-1 truncate text-body-sm text-muted-foreground">
                    {before}
                    <bdi className="font-bold text-foreground">{name}</bdi>
                    {after}
                </p>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        setFirst(ctx.firstName);
                        setLast(ctx.lastName);
                        setError(null);
                        setEditing(true);
                    }}
                >
                    {copy.changeName}
                </Button>
            </div>
        );
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!first.trim()) {
            setError(copy.nameRequired ?? "");
            return;
        }
        setBusy(true);
        const result = await saveName(first, last);
        setBusy(false);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        setEditing(false);
        toast({ title: copy.nameSaved, tone: "success" });
    };

    return (
        <form
            onSubmit={(event) => void submit(event)}
            noValidate
            className="flex flex-col gap-2 rounded-card border border-divider p-3"
        >
            <NameFields ctx={ctx} first={first} last={last} onFirst={setFirst} onLast={setLast} error={error} focusOnMount />
            <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    {copy.cancel}
                </Button>
                <Button type="submit" size="sm" variant="primary" loading={busy}>
                    {copy.save}
                </Button>
            </div>
        </form>
    );
}

/** The profile's first and last name fields with the "saved to your account" hint and an error line. */
function NameFields({
    ctx,
    first,
    last,
    onFirst,
    onLast,
    error,
    focusOnMount = false,
}: {
    ctx: Ctx;
    first: string;
    last: string;
    onFirst: (value: string) => void;
    onLast: (value: string) => void;
    error: string | null;
    focusOnMount?: boolean;
}) {
    const { copy } = ctx;
    const hintId = useId();
    const firstId = useId();
    const lastId = useId();
    const firstRef = useRef<HTMLInputElement>(null);
    useFocusOnMount(firstRef, focusOnMount);
    return (
        <div className="flex flex-col gap-1.5">
            <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                    <label htmlFor={firstId} className="text-caption font-bold text-foreground">
                        {copy.firstNameLabel}
                    </label>
                    <Input
                        id={firstId}
                        value={first}
                        onChange={(event) => onFirst(event.target.value)}
                        maxLength={80}
                        autoComplete="given-name"
                        enterKeyHint="next"
                        invalid={error !== null && !first.trim()}
                        aria-describedby={hintId}
                        ref={firstRef}
                    />
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor={lastId} className="text-caption font-bold text-foreground">
                        {copy.lastNameLabel}
                    </label>
                    <Input
                        id={lastId}
                        value={last}
                        onChange={(event) => onLast(event.target.value)}
                        maxLength={80}
                        autoComplete="family-name"
                        enterKeyHint="next"
                        aria-describedby={hintId}
                    />
                </div>
            </div>
            <p
                id={hintId}
                className={cn("text-caption", error ? "text-danger-ink" : "text-muted-foreground")}
                role={error ? "alert" : undefined}
            >
                {error ?? copy.nameHint}
            </p>
        </div>
    );
}

/** A comment or reply form: the text with its counter, the name fields for a nameless profile (saved to the account first), send. */
function CommentForm({
    ctx,
    parentId,
    replyTo,
    onDone,
    focusOnMount = false,
}: {
    ctx: Ctx;
    parentId: number | null;
    replyTo?: string;
    onDone?: () => void;
    focusOnMount?: boolean;
}) {
    const { copy, locale } = ctx;
    const toast = useToast();
    const fieldId = useId();
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    useFocusOnMount(fieldRef, focusOnMount);
    const errorId = useId();
    const [text, setText] = useState("");
    const saveName = useSaveProfileName();
    const [first, setFirst] = useState("");
    const [last, setLast] = useState("");
    const [nameError, setNameError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const state = commentTextState(text);
    const left = COMMENT_BODY_MAX - state.length;

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!state.ok) {
            setError(state.over ? fill(copy.tooLong, { max: formatNumber(COMMENT_BODY_MAX, locale) }) : (copy.tooShort ?? ""));
            return;
        }
        if (ctx.needsName && !first.trim()) {
            setNameError(copy.nameRequired ?? "");
            return;
        }
        setBusy(true);
        if (ctx.needsName) {
            /** A nameless profile names itself once, on the account, before its first comment. */
            const saved = await saveName(first, last);
            if (!saved.ok) {
                setBusy(false);
                setNameError(saved.error);
                return;
            }
        }
        const result = await ctx.writes.create(text, parentId, null);
        setBusy(false);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        setText("");
        setError(null);
        toast({ title: result.data.status === "pending" ? copy.sentPending : copy.sentLive, tone: "success" });
        onDone?.();
    };

    return (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2" noValidate>
            <label htmlFor={fieldId} className="sr-only">
                {replyTo ? fill(copy.replyTo, { name: replyTo }) : copy.composerLabel}
            </label>
            {ctx.needsName ? (
                <NameFields
                    ctx={ctx}
                    first={first}
                    last={last}
                    onFirst={(value) => {
                        setFirst(value);
                        if (nameError) setNameError(null);
                    }}
                    onLast={setLast}
                    error={nameError}
                />
            ) : null}
            <Textarea
                ref={fieldRef}
                id={fieldId}
                value={text}
                onChange={(event) => {
                    setText(event.target.value);
                    if (error) setError(null);
                }}
                rows={parentId ? 3 : COMPOSER_ROWS}
                placeholder={parentId ? copy.replyPlaceholder : copy.composerPlaceholder}
                invalid={error !== null}
                aria-describedby={errorId}
                enterKeyHint="enter"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-caption text-muted-foreground">
                    <span
                        className={cn(
                            "tabular-nums",
                            left < COMMENT_COUNTER_WARN && "text-warning-ink",
                            left < 0 && "text-danger-ink",
                        )}
                        aria-live={left < COMMENT_COUNTER_WARN ? "polite" : "off"}
                    >
                        {fill(copy.counter, {
                            count: formatNumber(state.length, locale),
                            max: formatNumber(COMMENT_BODY_MAX, locale),
                        })}
                    </span>
                </p>
                <div className="flex gap-2">
                    {onDone ? (
                        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
                            {copy.cancel}
                        </Button>
                    ) : null}
                    <Button type="submit" size="sm" variant="primary" loading={busy} disabled={state.length === 0}>
                        {parentId ? copy.submitReply : copy.submit}
                    </Button>
                </div>
            </div>
            <output id={errorId} aria-live="polite" className="text-caption text-danger-ink empty:hidden">
                {error ?? ""}
            </output>
        </form>
    );
}

/** A thread: the comment, its replies one level in, and the reply form when open. */
function Thread({ comment, ctx }: { comment: PostComment; ctx: Ctx }) {
    const [replying, setReplying] = useState(false);
    const replies = comment.replies ?? [];
    const canReply = ctx.open && comment.status === "approved";
    return (
        <div className="flex flex-col">
            <CommentItem comment={comment} ctx={ctx} onReply={canReply ? () => setReplying((on) => !on) : undefined} />
            {replies.length > 0 || replying ? (
                <div className="ms-5 mt-3 flex flex-col gap-3 border-s-2 border-divider ps-4 sm:ms-12">
                    {replies.map((reply) => (
                        <CommentItem
                            key={reply.id}
                            comment={reply}
                            ctx={ctx}
                            reply
                            onReply={canReply ? () => setReplying(true) : undefined}
                        />
                    ))}
                    {replying ? (
                        ctx.signedIn ? (
                            <CommentForm
                                ctx={ctx}
                                parentId={comment.id}
                                replyTo={comment.author_name ?? ctx.shopName}
                                onDone={() => setReplying(false)}
                                focusOnMount
                            />
                        ) : (
                            <ButtonLink href={ctx.signInHref} size="sm" variant="outline" prefetch="none" className="self-start">
                                {ctx.copy.guestCta}
                            </ButtonLink>
                        )
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

/** One comment or reply. */
function CommentItem({
    comment,
    ctx,
    reply = false,
    onReply,
}: {
    comment: AnyComment;
    ctx: Ctx;
    reply?: boolean;
    onReply?: () => void;
}) {
    const { copy, locale } = ctx;
    const [editing, setEditing] = useState(false);
    const name = comment.is_shop_reply ? ctx.shopName : (comment.author_name ?? "");
    const pending = comment.status === "pending";
    return (
        <article className={cn("flex gap-3", pending && "rounded-card border border-dashed border-divider bg-band p-3")}>
            <span
                aria-hidden="true"
                className={cn(
                    "grid shrink-0 place-items-center rounded-full font-bold",
                    reply ? "size-7 text-caption" : "size-9 text-body-sm",
                    comment.is_shop_reply ? "bg-accent text-accent-foreground" : "bg-accent-soft text-accent-ink",
                )}
            >
                {comment.is_shop_reply ? <Store className={reply ? "size-3.5" : "size-4"} /> : commentInitial(name)}
            </span>
            <div className="min-w-0 flex-1">
                <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-body-sm font-bold text-foreground">{name}</span>
                    {comment.is_shop_reply ? (
                        <Badge tone="accent" size="xs">
                            {copy.shopReply}
                        </Badge>
                    ) : null}
                    {comment.mine ? (
                        <Badge tone="neutral" size="xs">
                            {copy.you}
                        </Badge>
                    ) : null}
                    <time dateTime={comment.created_at} className="text-caption text-muted-foreground">
                        {commentDate(comment.created_at, ctx.now, locale)}
                    </time>
                    {comment.edited ? <span className="text-caption text-muted-foreground">· {copy.edited}</span> : null}
                </header>
                {pending ? (
                    <p className="mt-1 inline-flex items-center gap-1 text-caption font-medium text-warning-ink">
                        <Clock aria-hidden="true" className="size-3.5" />
                        {copy.pending}
                        <span className="font-normal text-muted-foreground">— {copy.pendingHint}</span>
                    </p>
                ) : null}
                {editing ? (
                    <EditForm comment={comment} ctx={ctx} onDone={() => setEditing(false)} />
                ) : (
                    <p className={cn("break-words whitespace-pre-line text-foreground", COMMENT_BODY)}>{comment.body}</p>
                )}
                {!editing ? (
                    <footer className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1">
                        {onReply ? <TextAction onClick={onReply}>{copy.reply}</TextAction> : null}
                        {comment.can_edit ? (
                            <>
                                <TextAction onClick={() => setEditing(true)}>{copy.edit}</TextAction>
                                <TextAction tone="danger" onClick={() => ctx.askDelete(comment)}>
                                    {copy.delete}
                                </TextAction>
                            </>
                        ) : null}
                        {comment.status === "approved" ? <CommentVotes comment={comment} ctx={ctx} /> : null}
                    </footer>
                ) : null}
            </div>
        </article>
    );
}

/** A quiet text button in a comment's footer. */
function TextAction({ onClick, children, tone }: { onClick: () => void; children: React.ReactNode; tone?: "danger" }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                "rounded-control px-1.5 py-1 text-caption font-medium",
                tone === "danger"
                    ? "text-danger-ink hover:bg-danger-soft"
                    : "text-muted-foreground hover:bg-chip hover:text-foreground",
                pressable(),
                FOCUS_RING,
            )}
        >
            {children}
        </button>
    );
}

/** The like / dislike pair at the end of a comment's footer; guests go to sign in, an author cannot vote on their own. */
function CommentVotes({ comment, ctx }: { comment: AnyComment; ctx: Ctx }) {
    const { copy, locale } = ctx;
    const vote = useCommentVote(ctx.postId, comment, ctx.writes.storeVote);
    const thumbs = [
        { value: 1 as const, count: vote.likes, Icon: ThumbsUp, label: copy.like },
        { value: -1 as const, count: vote.dislikes, Icon: ThumbsDown, label: copy.dislike },
    ];
    const own = comment.mine;
    return (
        <div className="ms-auto flex items-center gap-1">
            {vote.error ? (
                <output aria-live="polite" className="me-1 text-caption text-danger-ink">
                    {vote.error}
                </output>
            ) : null}
            {thumbs.map(({ value, count, Icon, label }) => {
                const pressed = vote.mine === value;
                const content = (
                    <>
                        <Icon aria-hidden="true" className={cn("size-3.5", pressed && "fill-current")} />
                        <span aria-hidden="true" className="tabular-nums">
                            {formatNumber(count, locale)}
                        </span>
                    </>
                );
                const classes = cn(
                    "inline-flex h-7 items-center gap-1 rounded-control px-2 text-caption",
                    pressed ? "bg-accent-soft text-accent-ink" : "text-muted-foreground hover:bg-chip hover:text-foreground",
                    FOCUS_RING,
                );
                const aria = fill(label, { count: formatNumber(count, locale) });
                if (!ctx.signedIn) {
                    return (
                        <ShopLink
                            key={value}
                            href={ctx.signInHref}
                            prefetch="none"
                            aria-label={`${aria} — ${copy.voteSignIn}`}
                            title={copy.voteSignIn}
                            className={classes}
                        >
                            {content}
                        </ShopLink>
                    );
                }
                return (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={pressed}
                        aria-label={aria}
                        title={own ? copy.voteOwn : undefined}
                        disabled={own}
                        onClick={() => vote.press(value)}
                        className={cn(classes, own ? "cursor-default opacity-60" : pressable())}
                    >
                        {content}
                    </button>
                );
            })}
        </div>
    );
}

/** The author's in-place edit of their comment. */
function EditForm({ comment, ctx, onDone }: { comment: AnyComment; ctx: Ctx; onDone: () => void }) {
    const { copy, locale } = ctx;
    const [text, setText] = useState(comment.body);
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    useFocusOnMount(fieldRef);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const state = commentTextState(text);
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!state.ok) {
            setError(state.over ? fill(copy.tooLong, { max: formatNumber(COMMENT_BODY_MAX, locale) }) : (copy.tooShort ?? ""));
            return;
        }
        setBusy(true);
        const result = await ctx.writes.edit(comment, text);
        setBusy(false);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        onDone();
    };
    return (
        <form onSubmit={(event) => void submit(event)} className="mt-2 flex flex-col gap-2" noValidate>
            <Textarea
                ref={fieldRef}
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={3}
                aria-label={copy.edit}
                invalid={error !== null}
            />
            <div className="flex items-center justify-between gap-2">
                <output aria-live="polite" className="text-caption text-danger-ink">
                    {error ?? ""}
                </output>
                <div className="flex gap-2">
                    <Button type="button" size="sm" variant="ghost" onClick={onDone}>
                        {copy.cancel}
                    </Button>
                    <Button type="submit" size="sm" variant="primary" loading={busy}>
                        {copy.save}
                    </Button>
                </div>
            </div>
        </form>
    );
}

/** One row per comment the page counted, on a comment's own lines (name, text, actions). */
function CommentsSkeleton({ rows }: { rows: number }) {
    return (
        <div aria-hidden="true" className={THREAD_LIST}>
            {Array.from({ length: rows }, (_, row) => (
                <div key={row} className={cn("flex gap-3", THREAD_ROW)}>
                    <Skeleton shape="circle" className="size-9 shrink-0" />
                    <div className="min-w-0 flex-1">
                        <SkeletonText className="text-body-sm" widths={["w-28"]} />
                        <SkeletonText className={COMMENT_BODY} widths={["w-4/5"]} />
                        <div className="mt-2 h-7" />
                    </div>
                </div>
            ))}
        </div>
    );
}
