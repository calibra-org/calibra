"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { RatingStars } from "#/components/rating-stars";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { SheetTitle } from "#/components/ui/sheet";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import {
    BadgeCheck,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Copy,
    CornerDownRight,
    ShieldAlert,
    Star,
    ThumbsDown,
    ThumbsUp,
    Trash2,
    Undo2,
    X,
    XCircle,
} from "#/icons";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { usePublishReviewReply, useSaveReviewReply } from "#/lib/reviews/mutations";
import { useReview } from "#/lib/reviews/queries";
import { routes } from "#/lib/routes";
import { SheetBackButton, SheetLink, SheetLoading, SheetNotFound, useCloseSheet, useIsTopSheet } from "#/lib/sheets";
import type { AdminReview } from "#/lib/types";
import { cn } from "#/lib/utils";
import { quickEditSheet } from "#/views/products/list/quick-edit/quick-edit-sheet-definition";

import { productLabel, reviewStatusTone } from "./columns";
import { ProductThumb } from "./product-thumb";
import { reviewDetailSheet } from "./review-detail-sheet-definition";
import type { RowActionHandlers } from "./row-actions";

export interface ReviewDetailSheetProps extends Pick<
    RowActionHandlers,
    "onApprove" | "onUnapprove" | "onMarkSpam" | "onUnspam" | "onTrash" | "onRestore" | "onDelete"
> {
    /** The list's current page: the live row, and ↑/↓ (and J/K) moderation without closing the sheet. */
    rows: readonly AdminReview[];
    /** Focus the reply composer on open (the row's Reply action). */
    focusReply?: boolean;
}

/** Keys that never step reviews: typing, and composite widgets that own the arrows. */
const KEY_IGNORE = 'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"], [role="tablist"]';

/**
 * Everything about one review, outside the table: the table row stays one line (reviewer, product,
 * stars, a one-line excerpt, status, votes, date) and the full text, pros / cons, reviewer, votes,
 * timeline, reply thread and moderation actions live here. ↑ / ↓ (or J / K) step through the list's
 * page with a history *replace*, so a moderator can work a queue without leaving the sheet.
 *
 * Content of the page-scoped `?sheets=reviews.detail~<id>` layer: the reviews list mounts its host
 * with its rows and moderation handlers. A review that is not on the page on screen (a link, a
 * reload) is fetched by id. The product opens its quick edit sheet stacked on top.
 */
export function ReviewDetailSheet({ rows, ...props }: ReviewDetailSheetProps): ReactNode {
    const id = reviewDetailSheet.useParams()?.id ?? null;
    const row = rows.find((candidate) => candidate.id === id);
    const fetched = useReview(id, row);
    const review = row ?? fetched.data;
    if (review === null || (review === undefined && fetched.isError)) return <SheetNotFound />;
    if (review === undefined) return <SheetLoading />;
    return <ReviewDetail review={review} rows={rows} {...props} />;
}

function ReviewDetail({ review, rows, focusReply = false, ...actions }: ReviewDetailSheetProps & { review: AdminReview }) {
    const t = useTranslations("Reviews.list");
    const d = useTranslations("Reviews.list.detail");
    const statusT = useTranslations("ReviewStatus");
    const locale = useLocale() as Locale;
    const isTop = useIsTopSheet();
    const step = reviewDetailSheet.useOpen();
    const onNavigate = useCallback((target: AdminReview) => step({ id: target.id }, { mode: "replace" }), [step]);
    const close = useCloseSheet();

    const index = rows.findIndex((row) => row.id === review.id);
    const prev = index > 0 ? rows[index - 1] : undefined;
    const next = index !== -1 && index < rows.length - 1 ? rows[index + 1] : undefined;

    useEffect(() => {
        /** Only the top layer listens: the product sheet stacked above owns the keys. */
        if (!isTop) return;
        const handler = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.target instanceof HTMLElement && event.target.closest(KEY_IGNORE) !== null) return;
            const up = event.key === "ArrowUp" || event.key === "k";
            const down = event.key === "ArrowDown" || event.key === "j";
            if (!up && !down) return;
            event.preventDefault();
            const target = up ? prev : next;
            if (target !== undefined) onNavigate(target);
        };
        /** Capture phase: the dialog popup stops keydown propagation before it reaches `window`. */
        window.addEventListener("keydown", handler, true);
        return () => window.removeEventListener("keydown", handler, true);
    }, [isTop, prev, next, onNavigate]);

    const product = productLabel(review, locale);
    const isTrashed = review.status === "trash";
    /** Bumped by the footer's «پاسخ» to open and focus the reply composer. */
    const [replySignal, setReplySignal] = useState(0);

    return (
        <>
            <header className="flex shrink-0 flex-col gap-1.5 border-border border-b px-5 pt-4 pb-3.5">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                        <SheetBackButton />
                        <SheetTitle render={<span />} className="truncate font-semibold text-heading leading-none" dir="auto">
                            {review.reviewerName}
                        </SheetTitle>
                        {review.verified ? (
                            <BadgeCheck className="size-4 shrink-0 text-success" aria-label={t("verifiedPurchase")} />
                        ) : null}
                        <StatusBadge tone={reviewStatusTone[review.status]}>{statusT(review.status)}</StatusBadge>
                    </div>
                    <div className="-me-1.5 flex shrink-0 items-center">
                        <IconButton
                            variant="ghost"
                            size="sm"
                            // oxlint-disable-next-line raayti/disabled-says-why -- already on the first review
                            disabled={prev === undefined}
                            onClick={() => prev !== undefined && onNavigate(prev)}
                            aria-label={d("previous")}
                            title={d("previousHint")}
                        >
                            <ChevronUp className="size-4" aria-hidden="true" />
                        </IconButton>
                        <IconButton
                            variant="ghost"
                            size="sm"
                            // oxlint-disable-next-line raayti/disabled-says-why -- already on the last review
                            disabled={next === undefined}
                            onClick={() => next !== undefined && onNavigate(next)}
                            aria-label={d("next")}
                            title={d("nextHint")}
                        >
                            <ChevronDown className="size-4" aria-hidden="true" />
                        </IconButton>
                        <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
                        <IconButton variant="ghost" size="sm" aria-label={d("close")} onClick={() => close()}>
                            <X className="size-4" aria-hidden="true" />
                        </IconButton>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ui">
                    <SheetLink
                        to={quickEditSheet.entry({ id: review.productId })}
                        mode="push"
                        title={d("openProduct")}
                        className="inline-flex min-w-0 max-w-full items-center gap-2 hover:text-link hover:underline"
                    >
                        <ProductThumb src={review.productImage} />
                        <bdi className="max-w-[14rem] truncate">{product}</bdi>
                    </SheetLink>
                    <span aria-hidden="true" className="text-muted-foreground">
                        ·
                    </span>
                    <Stars rating={review.rating} />
                    <span aria-hidden="true" className="text-muted-foreground">
                        ·
                    </span>
                    <time dateTime={review.createdAt} className="text-muted-foreground">
                        {formatRelativeTime(review.createdAt, locale)}
                    </time>
                    <span className="text-faint text-meta tabular-nums">{formatDateTime(review.createdAt, locale)}</span>
                </div>
            </header>

            <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
                <section className="flex flex-col gap-2">
                    {review.title !== null && review.title.length > 0 ? (
                        <h3 dir="auto" className="text-start font-semibold text-body">
                            {review.title}
                        </h3>
                    ) : null}
                    <p dir="auto" className="whitespace-pre-line text-start text-ui leading-relaxed">
                        {review.body}
                    </p>
                    {review.recommended !== null ? (
                        <p className={cn("text-meta", review.recommended ? "text-positive" : "text-muted-foreground")}>
                            {review.recommended ? d("recommends") : d("doesNotRecommend")}
                        </p>
                    ) : null}
                </section>

                {review.pros.length > 0 || review.cons.length > 0 ? (
                    <section className="grid gap-3 sm:grid-cols-2">
                        <PointList title={d("pros")} items={review.pros} sign="+" className="text-positive" />
                        <PointList title={d("cons")} items={review.cons} sign="−" className="text-negative" />
                    </section>
                ) : null}

                <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-lg border border-border p-3.5 text-ui">
                    <Fact label={t("columns.reviewer")}>
                        <div className="flex min-w-0 flex-col">
                            {review.customerId !== null ? (
                                <Link
                                    prefetch={false}
                                    href={routes.customers.detail.generate({ id: review.customerId }) as never}
                                    className="w-fit max-w-full truncate hover:text-link hover:underline"
                                >
                                    <bdi>{review.reviewerName}</bdi>
                                </Link>
                            ) : (
                                <span className="truncate">
                                    <bdi>{review.reviewerName}</bdi>
                                    <span className="ms-1.5 text-muted-foreground text-meta">({d("guest")})</span>
                                </span>
                            )}
                            {review.reviewerEmail.length > 0 ? (
                                <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => {
                                        void navigator.clipboard?.writeText(review.reviewerEmail);
                                        toast.add({ title: t("emailCopied"), timeout: 2000, data: { tone: "success" } });
                                    }}
                                    title={t("copyEmail")}
                                    className="inline-flex w-fit max-w-full items-center gap-1 truncate text-muted-foreground text-meta hover:text-foreground"
                                >
                                    {review.reviewerEmail}
                                    <Copy className="size-3 shrink-0" aria-hidden="true" />
                                </button>
                            ) : null}
                        </div>
                    </Fact>
                    <Fact label={t("columns.votes")}>
                        <span className="inline-flex items-center gap-3 text-muted-foreground tabular-nums">
                            <span className="inline-flex items-center gap-1">
                                <ThumbsUp className="size-3.5" aria-hidden="true" />
                                {formatNumber(review.likesCount, locale)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <ThumbsDown className="size-3.5" aria-hidden="true" />
                                {formatNumber(review.dislikesCount, locale)}
                            </span>
                            <span className="sr-only">
                                {t("columns.votesLabel", {
                                    likes: formatNumber(review.likesCount, locale),
                                    dislikes: formatNumber(review.dislikesCount, locale),
                                })}
                            </span>
                        </span>
                    </Fact>
                </dl>

                <section className="flex flex-col gap-2">
                    <h4 className="font-medium text-muted-foreground text-meta">{d("timeline")}</h4>
                    <ol className="flex flex-col gap-1.5 text-ui">
                        <TimelineItem label={d("submitted")} at={review.createdAt} locale={locale} />
                        {review.updatedAt !== null && review.updatedAt !== review.createdAt ? (
                            <TimelineItem
                                label={d("lastStatus", { status: statusT(review.status) })}
                                at={review.updatedAt}
                                locale={locale}
                            />
                        ) : null}
                        {review.repliedAt !== null ? (
                            <TimelineItem label={d("replied")} at={review.repliedAt} locale={locale} />
                        ) : null}
                    </ol>
                </section>

                <ReplyThread key={review.id} review={review} autoFocus={focusReply} focusSignal={replySignal} />
            </div>

            <footer className="flex shrink-0 flex-wrap items-center gap-2 border-border border-t px-5 py-3">
                {isTrashed ? (
                    <>
                        <ActionButton icon={Undo2} onClick={() => actions.onRestore?.(review)}>
                            {t("actions.restore")}
                        </ActionButton>
                        <ActionButton icon={Trash2} tone="danger" onClick={() => actions.onDelete?.(review)}>
                            {t("actions.delete")}
                        </ActionButton>
                    </>
                ) : (
                    <>
                        {review.status === "approved" ? (
                            <>
                                <ActionButton icon={CornerDownRight} primary onClick={() => setReplySignal((n) => n + 1)}>
                                    {d("reply")}
                                </ActionButton>
                                <ActionButton icon={XCircle} onClick={() => actions.onUnapprove?.(review)}>
                                    {t("actions.unapprove")}
                                </ActionButton>
                            </>
                        ) : (
                            <ActionButton icon={CheckCircle2} primary onClick={() => actions.onApprove?.(review)}>
                                {t("actions.approve")}
                            </ActionButton>
                        )}
                        {review.status === "spam" ? (
                            <ActionButton icon={Undo2} onClick={() => actions.onUnspam?.(review)}>
                                {t("actions.unspam")}
                            </ActionButton>
                        ) : (
                            <ActionButton icon={ShieldAlert} onClick={() => actions.onMarkSpam?.(review)}>
                                {t("actions.spam")}
                            </ActionButton>
                        )}
                        <ActionButton icon={Trash2} tone="danger" onClick={() => actions.onTrash?.(review)}>
                            {t("actions.trash")}
                        </ActionButton>
                    </>
                )}
                <span className="ms-auto hidden text-muted-foreground text-meta sm:inline">{d("keyboardHint")}</span>
            </footer>
        </>
    );
}

function Stars({ rating }: { rating: number }) {
    return <RatingStars value={rating} size="md" label={`${rating} / 5`} />;
}

function PointList({ title, items, sign, className }: { title: string; items: string[]; sign: string; className: string }) {
    if (items.length === 0) return <div />;
    return (
        <div className="flex flex-col gap-1">
            <h4 className="font-medium text-muted-foreground text-meta">{title}</h4>
            <ul className="flex flex-col gap-0.5 text-ui">
                {items.map((item) => (
                    <li key={item} dir="auto" className={cn("text-start", className)}>
                        {sign} {item}
                    </li>
                ))}
            </ul>
        </div>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="contents">
            <dt className="text-muted-foreground text-meta">{label}</dt>
            <dd className="min-w-0">{children}</dd>
        </div>
    );
}

function TimelineItem({ label, at, locale }: { label: string; at: string; locale: Locale }) {
    return (
        <li className="flex items-baseline justify-between gap-3">
            <span>{label}</span>
            <time dateTime={at} className="shrink-0 text-muted-foreground text-meta tabular-nums">
                {formatDateTime(at, locale)}
            </time>
        </li>
    );
}

interface ActionButtonProps {
    icon: typeof Star;
    onClick: () => void;
    tone?: "danger";
    primary?: boolean;
    children: ReactNode;
}

function ActionButton({ icon: Icon, onClick, tone, primary = false, children }: ActionButtonProps) {
    return (
        <Button
            size="sm"
            variant={primary ? "primary" : "outline"}
            onClick={onClick}
            className={cn(tone === "danger" && "text-danger hover:text-danger")}
        >
            <Icon className="size-3.5" aria-hidden="true" />
            {children}
        </Button>
    );
}

/**
 * The shop's public reply: shown as a thread entry, editable in place, or a composer when there is
 * none. An AI app's reply is a draft shoppers do not see (`docs/mcp.md` §3.4): it carries a draft
 * pill and a «انتشار» button, the one way it goes public.
 */
function ReplyThread({ review, autoFocus, focusSignal }: { review: AdminReview; autoFocus: boolean; focusSignal: number }) {
    const t = useTranslations("Reviews.list");
    const reasons = useTranslations("Common.reasons");
    const d = useTranslations("Reviews.list.detail");
    const locale = useLocale() as Locale;
    const saveReply = useSaveReviewReply();
    const publishReply = usePublishReviewReply();
    const hasReply = review.reply !== null && review.reply.length > 0;
    const [editing, setEditing] = useState(!hasReply);
    const [draft, setDraft] = useState(review.reply ?? "");
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    /** The footer's «پاسخ»: open the composer (editing an existing reply), then put the caret in it. */
    const [seenSignal, setSeenSignal] = useState(focusSignal);
    if (focusSignal !== seenSignal) {
        setSeenSignal(focusSignal);
        setEditing(true);
    }
    useEffect(() => {
        if (focusSignal === 0) return;
        const frame = requestAnimationFrame(() => {
            textareaRef.current?.scrollIntoView({ block: "center" });
            textareaRef.current?.focus();
        });
        return () => cancelAnimationFrame(frame);
    }, [focusSignal]);

    const save = useCallback(async () => {
        try {
            await saveReply.mutateAsync({ id: review.id, body: draft, previous: review.reply });
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            if (draft.trim().length > 0) setEditing(false);
        } catch {
            toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
        }
    }, [draft, review.id, review.reply, saveReply, t]);

    const publish = useCallback(async () => {
        try {
            await publishReply.mutateAsync({ id: review.id });
            toast.add({ title: d("draftPublished"), timeout: 2500, data: { tone: "success" } });
        } catch (failure) {
            toast.add({ title: proxyErrorMessage(failure) ?? t("saveFailed"), timeout: 4000, data: { tone: "error" } });
        }
    }, [d, publishReply, review.id, t]);

    return (
        <section className="flex flex-col gap-2">
            <h4 className="font-medium text-muted-foreground text-meta">{t("quickEdit.reply")}</h4>
            {hasReply && !editing ? (
                <div
                    className={cn(
                        "flex items-start gap-2 rounded-md border-s-2 bg-inset px-3 py-2",
                        review.replyDraft ? "border-warning-border" : "border-accent-subtle-border",
                    )}
                >
                    <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                        {review.replyDraft ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge tone="warning" dot={false}>
                                    {d("draftReply")}
                                </StatusBadge>
                                <span className="text-muted-foreground text-meta">{d("draftHint")}</span>
                            </div>
                        ) : null}
                        <p dir="auto" className="whitespace-pre-line text-start text-ui leading-relaxed">
                            {review.reply}
                        </p>
                        <div className="flex items-center gap-3 text-muted-foreground text-meta">
                            {review.repliedAt !== null ? <span>{formatRelativeTime(review.repliedAt, locale)}</span> : null}
                            <button
                                type="button"
                                className="hover:text-foreground hover:underline"
                                onClick={() => setEditing(true)}
                            >
                                {d("editReply")}
                            </button>
                            {review.replyDraft ? (
                                <Button
                                    size="xs"
                                    className="ms-auto"
                                    isLoading={publishReply.isPending}
                                    disabled={publishReply.isPending}
                                    onClick={() => void publish()}
                                    data-testid="review-reply-publish"
                                >
                                    {d("publishDraft")}
                                </Button>
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="flex flex-col gap-2">
                    <Textarea
                        ref={textareaRef}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        placeholder={t("quickEdit.replyPlaceholder")}
                        rows={4}
                        dir={draft.length > 0 ? "auto" : undefined}
                        autoFocus={autoFocus}
                        aria-label={t("quickEdit.reply")}
                        className="text-ui"
                    />
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-muted-foreground text-meta">{t("quickEdit.replyHint")}</p>
                        <div className="flex items-center gap-2">
                            {hasReply ? (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setDraft(review.reply ?? "");
                                        setEditing(false);
                                    }}
                                >
                                    {t("cancel")}
                                </Button>
                            ) : null}
                            <Button
                                size="sm"
                                onClick={() => void save()}
                                disabled={saveReply.isPending}
                                disabledReason={
                                    draft.trim() !== (review.reply ?? "").trim()
                                        ? undefined
                                        : reasons(draft.trim() === "" ? "textRequired" : "nothingChanged")
                                }
                            >
                                {saveReply.isPending ? t("saving") : d("sendReply")}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}
