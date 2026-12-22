"use client";

import type { Locale } from "@raayti/shared/i18n";
import { absoluteHref } from "@raayti/shared/routes";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { CheckCircle2, ExternalLink, ShieldAlert, Store, ThumbsDown, ThumbsUp, Trash2, XCircle } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import {
    type AdminPostComment,
    type AdminPostCommentDetail,
    type AdminPostCommentStatus,
    COMMENT_STATUS_TONE,
    SHOP_REPLY_MAX,
    threadOrder,
} from "#/lib/posts/comments";
import { useModeratePostComment, usePostComment, useReplyToPostComment } from "#/lib/queries/post-comments";
import { routes } from "#/lib/routes";
import { SheetFrame, SheetLoading, SheetNotFound } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";

import { postCommentSheet } from "./comment-sheet-definition";

export interface PostCommentSheetProps {
    /** Asks the page to confirm and delete (the confirm dialog lives on the list). */
    onDelete?: (comment: AdminPostComment) => void;
    /** Focus the reply box on open (the row menu's «پاسخ»). */
    focusReply?: boolean;
}

/**
 * Content of `?sheets=posts.comment~<id>`: the comment's post (the editor and the live post), its
 * whole thread with the opened comment marked, the moderation actions and the shop's public reply
 * «پاسخ فروشگاه» (published at once; a waiting thread is approved with it).
 */
export function PostCommentSheet(props: PostCommentSheetProps): ReactNode {
    const params = postCommentSheet.useParams();
    const query = usePostComment(params?.id ?? null);
    if (params === null) return <SheetNotFound />;
    if (query.data === undefined) return query.isError ? <SheetNotFound /> : <SheetLoading />;
    return <CommentDetail key={query.data.id} comment={query.data} {...props} />;
}

function CommentDetail({ comment, onDelete, focusReply = false }: PostCommentSheetProps & { comment: AdminPostCommentDetail }) {
    const t = useTranslations("PostComments");
    const reasons = useTranslations("Common.reasons");
    const locale = useLocale() as Locale;
    const shop = useShopInfo();
    const moderate = useModeratePostComment();
    const reply = useReplyToPostComment();
    const [text, setText] = useState("");
    const replyId = useId();
    const replyRef = useRef<HTMLTextAreaElement>(null);
    /** The row menu's «پاسخ» opens the sheet with the reply box focused. */
    useEffect(() => {
        if (focusReply) replyRef.current?.focus();
    }, [focusReply]);
    const thread = threadOrder(comment.thread);
    const post = comment.post;
    const liveHref = post !== null && shop?.storefrontUrl ? absoluteHref(shop.storefrontUrl, post.url_path) : null;

    const setStatus = async (status: AdminPostCommentStatus) => {
        try {
            await moderate.mutateAsync({ id: comment.id, status });
            toast.add({ title: t(`toast.${status}`), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            toast.add({ title: apiErrorMessage(error) ?? t("toast.failed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    const sendReply = async () => {
        const body = text.trim();
        if (body.length === 0) return;
        try {
            await reply.mutateAsync({ id: comment.id, body });
            setText("");
            toast.add({ title: t("sheet.replied"), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            toast.add({ title: apiErrorMessage(error) ?? t("toast.failed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    return (
        <SheetGuard when={text.trim().length > 0 && !reply.isPending}>
            <SheetFrame
                title={<bdi>{comment.author_name}</bdi>}
                description={
                    <span className="inline-flex flex-wrap items-center gap-2">
                        <StatusBadge tone={COMMENT_STATUS_TONE[comment.status]}>{t(`status.${comment.status}`)}</StatusBadge>
                        <time dateTime={comment.created_at} title={formatDateTime(comment.created_at, locale)}>
                            {formatRelativeTime(comment.created_at, locale)}
                        </time>
                    </span>
                }
                footer={
                    <>
                        {onDelete === undefined ? null : (
                            <Button type="button" variant="ghost" tone="danger" size="sm" onClick={() => onDelete(comment)}>
                                <Trash2 aria-hidden="true" />
                                {t("actions.delete")}
                            </Button>
                        )}
                        <span className="flex-1" />
                        {comment.status === "spam" ? null : (
                            <Button type="button" size="sm" variant="outline" onClick={() => void setStatus("spam")}>
                                <ShieldAlert aria-hidden="true" />
                                {t("actions.spam")}
                            </Button>
                        )}
                        {comment.status === "rejected" ? null : (
                            <Button type="button" size="sm" variant="outline" onClick={() => void setStatus("rejected")}>
                                <XCircle aria-hidden="true" />
                                {t("actions.reject")}
                            </Button>
                        )}
                        {comment.status === "approved" ? null : (
                            <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                isLoading={moderate.isPending}
                                onClick={() => void setStatus("approved")}
                                data-testid="post-comment-approve"
                            >
                                <CheckCircle2 aria-hidden="true" />
                                {t("actions.approve")}
                            </Button>
                        )}
                    </>
                }
            >
                <div className="flex flex-col gap-5">
                    {post === null ? (
                        <p className="text-meta text-muted-foreground">{t("table.postGone")}</p>
                    ) : (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-inset px-3 py-2 text-meta">
                            <span className="text-muted-foreground">{t("sheet.on")}</span>
                            <Link
                                prefetch={false}
                                href={routes.posts.detail.generate({ id: post.id }) as never}
                                className="min-w-0 truncate font-medium text-link hover:underline"
                            >
                                <bdi>{post.title}</bdi>
                            </Link>
                            {liveHref === null ? null : (
                                <a
                                    href={liveHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
                                >
                                    {t("sheet.viewLive")}
                                    <ExternalLink className="size-3" aria-hidden="true" />
                                </a>
                            )}
                            {post.comments_enabled ? null : <span className="text-warning">{t("sheet.commentsClosed")}</span>}
                        </div>
                    )}

                    <section aria-label={t("sheet.thread")} className="flex flex-col gap-3">
                        {thread.map((item) => (
                            <ThreadItem key={item.id} item={item} current={item.id === comment.id} locale={locale} t={t} />
                        ))}
                    </section>

                    <div className="flex flex-col gap-2 border-border border-t pt-4">
                        <label htmlFor={replyId} className="font-medium text-ui">
                            {t("sheet.replyLabel")}
                        </label>
                        <Textarea
                            ref={replyRef}
                            id={replyId}
                            value={text}
                            rows={4}
                            maxLength={SHOP_REPLY_MAX}
                            placeholder={t("sheet.replyPlaceholder")}
                            onChange={(event) => setText(event.target.value)}
                        />
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-meta text-muted-foreground">{t("sheet.replyHint")}</span>
                            <Button
                                type="button"
                                size="sm"
                                isLoading={reply.isPending}
                                disabledReason={text.trim().length === 0 ? reasons("textRequired") : undefined}
                                onClick={() => void sendReply()}
                                data-testid="post-comment-reply-send"
                            >
                                {t("sheet.send")}
                            </Button>
                        </div>
                    </div>
                </div>
            </SheetFrame>
        </SheetGuard>
    );
}

/** One comment of the thread: author (the shop glyph on a shop reply), status, date, the text and its votes. */
function ThreadItem({
    item,
    current,
    locale,
    t,
}: {
    item: AdminPostComment;
    current: boolean;
    locale: Locale;
    t: ReturnType<typeof useTranslations<"PostComments">>;
}) {
    return (
        <article
            aria-current={current ? "true" : undefined}
            data-testid="post-comment-thread-item"
            className={cn(
                "flex flex-col gap-1.5 rounded-md border border-border p-3",
                item.parent_id !== null && "ms-6",
                current && "bg-selected",
            )}
        >
            <header className="flex flex-wrap items-center gap-2 text-meta">
                {item.is_shop_reply ? <Store className="size-3.5 text-link" aria-hidden="true" /> : null}
                <bdi className="font-medium text-foreground text-ui">{item.author_name}</bdi>
                {item.is_shop_reply ? <span className="text-link">{t("table.shopReply")}</span> : null}
                {item.status === "approved" ? null : (
                    <StatusBadge tone={COMMENT_STATUS_TONE[item.status]}>{t(`status.${item.status}`)}</StatusBadge>
                )}
                <time
                    dateTime={item.created_at}
                    title={formatDateTime(item.created_at, locale)}
                    className="text-muted-foreground"
                >
                    {formatRelativeTime(item.created_at, locale)}
                </time>
                {item.edited_at === null ? null : <span className="text-muted-foreground">· {t("sheet.edited")}</span>}
            </header>
            <p dir="auto" className="whitespace-pre-line break-words text-start text-body">
                {item.body}
            </p>
            <div className="flex items-center gap-3 text-meta text-muted-foreground tabular-nums">
                <span className="inline-flex items-center gap-1" title={t("table.likes")}>
                    <ThumbsUp className="size-3.5" aria-hidden="true" />
                    {formatNumber(item.likes_count, locale)}
                </span>
                <span className="inline-flex items-center gap-1" title={t("table.dislikes")}>
                    <ThumbsDown className="size-3.5" aria-hidden="true" />
                    {formatNumber(item.dislikes_count, locale)}
                </span>
            </div>
        </article>
    );
}
