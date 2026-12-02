"use client";

import { CheckCircle2, MessageSquareReply, Star, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { useModerateReview, useSaveReviewReply } from "#/lib/reviews/mutations";
import type { AdminReview, ReviewStatus } from "#/lib/types";
import { cn } from "#/lib/utils";

import { MarkupToolbar } from "./markup-toolbar";

interface ReplyPanelProps {
    review: AdminReview;
    onClose: () => void;
    /** When `reply`, the reply textarea autofocuses on mount. When `edit`, the body editor is focused. */
    intent?: "reply" | "edit";
}

const EDITABLE_STATUSES: ReviewStatus[] = ["pending", "approved", "spam"];

/**
 * WordPress merges Reply and Quick Edit into the same inline form — so do we. The panel exposes a
 * star rating control, the reviewer identity (name / email / URL), the review body, a status
 * select, and the admin reply textarea, each editor sitting under a small markup toolbar.
 *
 * Saving fans out into two mutations: `PATCH /admin/reviews/{id}` for status / rating / body and
 * `POST` / `DELETE /admin/reviews/{id}/reply` for the shop's public reply. Both fire in parallel and the panel closes
 * only when neither errored.
 */
export function ReplyPanel({ review, onClose, intent = "reply" }: ReplyPanelProps) {
    const t = useTranslations("Reviews.list");
    const statusT = useTranslations("ReviewStatus");

    const [rating, setRating] = useState(review.rating);
    const [body, setBody] = useState(review.body);
    const [reply, setReply] = useState(review.reply ?? "");
    const [status, setStatus] = useState<ReviewStatus>(review.status === "trash" ? "pending" : review.status);
    const [reviewerName, setReviewerName] = useState(review.reviewerName);
    const [reviewerEmail, setReviewerEmail] = useState(review.reviewerEmail);
    const [reviewerUrl, setReviewerUrl] = useState("");

    const bodyRef = useRef<HTMLTextAreaElement | null>(null);
    const replyRef = useRef<HTMLTextAreaElement | null>(null);

    const moderate = useModerateReview();
    const saveReply = useSaveReviewReply();

    useEffect(() => {
        const node = intent === "reply" ? replyRef.current : bodyRef.current;
        node?.focus();
    }, [intent]);

    const onSave = async () => {
        try {
            await Promise.all([
                moderate.mutateAsync({ id: review.id, status, rating, body }),
                saveReply.mutateAsync({ id: review.id, body: reply, previous: review.reply }),
            ]);
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            onClose();
        } catch {
            toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const isPending = moderate.isPending || saveReply.isPending;

    return (
        <div className="flex flex-col gap-4 border-selected-border border-y bg-inset p-5">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <MessageSquareReply className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span className="font-medium text-ui">{t("quickEdit.title")}</span>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={onClose} disabled={isPending}>
                        {t("cancel")}
                    </Button>
                    <Button size="sm" onClick={onSave} disabled={isPending}>
                        {isPending ? t("saving") : t("save")}
                    </Button>
                </div>
            </header>

            <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
                {/** Left column — review body, rating, status, reviewer identity. */}
                <div className="flex flex-col gap-4">
                    <section className="grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-end">
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-meta">{t("quickEdit.rating")}</Label>
                            <RatingPicker value={rating} onChange={setRating} label={t("quickEdit.rating")} />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="review-status" className="text-meta">
                                {t("quickEdit.status")}
                            </Label>
                            <Select value={status} onValueChange={(value) => setStatus(value as ReviewStatus)}>
                                <SelectTrigger id="review-status">
                                    <SelectValue>{statusT(status)}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {EDITABLE_STATUSES.map((value) => (
                                        <SelectItem key={value} value={value}>
                                            <span className="flex items-center gap-2">
                                                {value === "approved" && <CheckCircle2 className="size-3.5 text-success" />}
                                                {value === "pending" && <Star className="size-3.5 text-warning" />}
                                                {value === "spam" && <XCircle className="size-3.5 text-danger" />}
                                                {statusT(value)}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </section>

                    <section className="grid gap-3 sm:grid-cols-3">
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="review-reviewer-name" className="text-meta">
                                {t("quickEdit.reviewerName")}
                            </Label>
                            <Input
                                id="review-reviewer-name"
                                value={reviewerName}
                                onChange={(event) => setReviewerName(event.target.value)}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="review-reviewer-email" className="text-meta">
                                {t("quickEdit.reviewerEmail")}
                            </Label>
                            <Input
                                id="review-reviewer-email"
                                type="email"
                                dir="ltr"
                                value={reviewerEmail}
                                onChange={(event) => setReviewerEmail(event.target.value)}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="review-reviewer-url" className="text-meta">
                                {t("quickEdit.reviewerUrl")}
                            </Label>
                            <Input
                                id="review-reviewer-url"
                                type="url"
                                dir="ltr"
                                placeholder="https://"
                                value={reviewerUrl}
                                onChange={(event) => setReviewerUrl(event.target.value)}
                            />
                        </div>
                    </section>

                    <section className="flex flex-col gap-1.5">
                        <Label htmlFor="review-body-textarea" className="text-meta">
                            {t("quickEdit.body")}
                        </Label>
                        <MarkupToolbar textareaRef={bodyRef} onChange={setBody} />
                        <Textarea
                            id="review-body-textarea"
                            ref={bodyRef}
                            value={body}
                            onChange={(event) => setBody(event.target.value)}
                            rows={8}
                            dir={textDir(body)}
                            className="min-h-44 rounded-t-none text-ui"
                        />
                    </section>
                </div>

                {/** Right column — admin reply with the same toolbar treatment. */}
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="review-reply-textarea" className="flex items-center justify-between text-meta">
                        <span>{t("quickEdit.reply")}</span>
                        {review.repliedAt !== null && (
                            <span className="text-muted-foreground">{t("quickEdit.repliedAlready")}</span>
                        )}
                    </Label>
                    <MarkupToolbar textareaRef={replyRef} onChange={setReply} />
                    <Textarea
                        id="review-reply-textarea"
                        ref={replyRef}
                        value={reply}
                        onChange={(event) => setReply(event.target.value)}
                        placeholder={t("quickEdit.replyPlaceholder")}
                        rows={14}
                        dir={textDir(reply)}
                        className="min-h-64 rounded-t-none text-ui"
                    />
                    <p className="text-muted-foreground text-meta">{t("quickEdit.replyHint")}</p>
                </div>
            </div>
        </div>
    );
}

interface RatingPickerProps {
    value: number;
    onChange: (value: 1 | 2 | 3 | 4 | 5) => void;
    label: string;
}

/** Five-button star picker built on native radio inputs so the keyboard story is browser-default. */
function RatingPicker({ value, onChange, label }: RatingPickerProps) {
    return (
        <fieldset className="inline-flex items-center gap-1 border-0 p-0">
            <legend className="sr-only">{label}</legend>
            {[1, 2, 3, 4, 5].map((index) => (
                <label
                    key={index}
                    className={cn(
                        "grid size-7 cursor-pointer place-items-center rounded-md text-warning transition-colors hover:bg-warning-subtle",
                        index === value && "bg-warning-subtle",
                    )}
                >
                    <input
                        type="radio"
                        name="review-rating"
                        value={index}
                        checked={index === value}
                        onChange={() => onChange(index as 1 | 2 | 3 | 4 | 5)}
                        className="sr-only"
                    />
                    <Star
                        className={cn("size-4", index <= value ? "fill-current" : "stroke-current opacity-25")}
                        aria-hidden="true"
                    />
                </label>
            ))}
        </fieldset>
    );
}

/**
 * `dir="auto"` only once there is text: an empty `auto` textarea resolves to LTR, which flips the
 * Persian placeholder to the wrong edge. Empty fields inherit the page direction instead.
 */
function textDir(value: string): "auto" | undefined {
    return value.length > 0 ? "auto" : undefined;
}
