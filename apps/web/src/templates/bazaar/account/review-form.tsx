"use client";

import { Minus, Pencil, Plus, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState, useTransition } from "react";

import { createAccountReview, deleteAccountReview, type ReviewInput, updateAccountReview } from "#/actions/account-area";
import { useRouter } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { StarPicker } from "../product/stars";
import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { Notice } from "../ui/notice";
import { useOverlay } from "../ui/overlay";
import { Sheet } from "../ui/sheet";
import { iconButtonClasses } from "../ui/styles";
import { useToast } from "../ui/toast";

/** An editable list of short points (strengths or weaknesses), up to ten. */
function PointList({
    label,
    values,
    onChange,
    tone,
}: {
    label: string;
    values: string[];
    onChange: (v: string[]) => void;
    tone: "pro" | "con";
}) {
    const t = useTranslations("myReviews");
    const id = useId();
    return (
        <div className="flex flex-col gap-2">
            <p className={cn("text-body-sm font-bold", tone === "pro" ? "text-success-ink" : "text-danger-ink")}>{label}</p>
            {values.map((value, index) => (
                <div key={index} className="flex gap-2">
                    <Input
                        id={`${id}-${index}`}
                        aria-label={`${label} ${index + 1}`}
                        value={value}
                        maxLength={120}
                        onChange={(e) => onChange(values.map((v, i) => (i === index ? e.target.value : v)))}
                    />
                    <button
                        type="button"
                        aria-label={t("removePoint")}
                        onClick={() => onChange(values.filter((_, i) => i !== index))}
                        className={iconButtonClasses({ size: "lg", className: "rounded-control text-muted-foreground" })}
                    >
                        <Minus aria-hidden="true" className="size-4" />
                    </button>
                </div>
            ))}
            {values.length < 10 ? (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start text-accent-ink"
                    onClick={() => onChange([...values, ""])}
                    iconStart={<Plus aria-hidden="true" className="size-4" />}
                >
                    {t("addPoint")}
                </Button>
            ) : null}
        </div>
    );
}

/**
 * Write (for a delivered product) or edit (while pending) a review: stars, title, body, strengths /
 * weaknesses and "I recommend it". Reviews go to moderation; submitting refreshes the list. Renders
 * inside a {@link Sheet} (bottom sheet on phones, centred dialog from `md`), with the actions in the
 * sheet's sticky footer through the `form` attribute.
 */
function ReviewFormSheet({
    open,
    onOpenChange,
    onOpenChangeComplete,
    title,
    productId,
    reviewId,
    initial,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onOpenChangeComplete?: (open: boolean) => void;
    title: string;
    productId?: number;
    reviewId?: number;
    initial?: Partial<ReviewInput>;
}) {
    const t = useTranslations("myReviews");
    const tr = useTranslations("reviews");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const id = useId();
    const [rating, setRating] = useState(initial?.rating ?? 5);
    const [reviewTitle, setTitle] = useState(initial?.title ?? "");
    const [body, setBody] = useState(initial?.body ?? "");
    const [pros, setPros] = useState<string[]>(initial?.pros?.length ? initial.pros : [""]);
    const [cons, setCons] = useState<string[]>(initial?.cons?.length ? initial.cons : [""]);
    const [recommended, setRecommended] = useState<boolean | null>(initial?.recommended ?? null);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const submit = (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        if (body.trim().length < 10) return setError(t("bodyTooShort"));
        const input: ReviewInput = { rating, title: reviewTitle, body, pros, cons, recommended };
        startTransition(async () => {
            const res = await run(() =>
                reviewId ? updateAccountReview(reviewId, input) : createAccountReview(productId!, input),
            );
            if (res.ok) {
                toast({ tone: "success", title: reviewId ? t("updated") : t("submitted") });
                onOpenChange(false);
                router.refresh();
            } else setError(res.error);
        });
    };

    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            onOpenChangeComplete={onOpenChangeComplete}
            title={title}
            footer={
                <Button type="submit" form={`${id}-form`} block size="lg" loading={pending}>
                    {reviewId ? tc("save") : t("submit")}
                </Button>
            }
        >
            <form id={`${id}-form`} onSubmit={submit} noValidate className="flex flex-col gap-4">
                <StarPicker value={rating} onChange={setRating} />
                <Field label={t("titleField")} htmlFor={`${id}-title`} optional={tc("optional")}>
                    <Input id={`${id}-title`} value={reviewTitle} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
                </Field>
                <Field label={tr("body")} htmlFor={`${id}-body`} hint={t("bodyHint")}>
                    <Textarea
                        id={`${id}-body`}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        maxLength={5000}
                        required
                    />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                    <PointList label={t("pros")} values={pros} onChange={setPros} tone="pro" />
                    <PointList label={t("cons")} values={cons} onChange={setCons} tone="con" />
                </div>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 text-body-sm font-bold text-foreground">{t("recommend")}</legend>
                    <div className="grid grid-cols-2 gap-2">
                        {([true, false] as const).map((value) => {
                            const Icon = value ? ThumbsUp : ThumbsDown;
                            const active = recommended === value;
                            return (
                                <button
                                    key={String(value)}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setRecommended(active ? null : value)}
                                    className={cn(
                                        "inline-flex h-11 items-center justify-center gap-2 rounded-control border text-body font-medium transition-colors",
                                        !active && "border-border-strong text-foreground hover:bg-muted",
                                        active && value && "border-success bg-success-soft text-success-ink",
                                        active && !value && "border-danger bg-danger-soft text-danger-ink",
                                    )}
                                >
                                    <Icon aria-hidden="true" className="size-4" />
                                    {value ? t("recommendYes") : t("recommendNo")}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>
                {error ? <Notice tone="danger">{error}</Notice> : null}
            </form>
        </Sheet>
    );
}

/** "Write a review" on a product waiting for the shopper's opinion. */
export function WriteReviewButton({ productId, productName }: { productId: number; productName: string }) {
    const t = useTranslations("myReviews");
    const form = useOverlay<number>();
    return (
        <>
            <Button size="sm" variant="secondary" onClick={() => form.open(productId)}>
                {t("writeReview")}
            </Button>
            {form.payload !== null ? (
                <ReviewFormSheet key={form.session} {...form.props} title={productName} productId={form.payload} />
            ) : null}
        </>
    );
}

/** Edit / delete for a review still waiting for moderation (delete asks once, in a sheet). */
export function PendingReviewControls({
    reviewId,
    initial,
    productName,
}: {
    reviewId: number;
    initial: ReviewInput;
    productName: string;
}) {
    const t = useTranslations("myReviews");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const editor = useOverlay<number>();
    const [confirming, setConfirming] = useState(false);
    const [pending, startTransition] = useTransition();
    const remove = () =>
        startTransition(async () => {
            const res = await run(() => deleteAccountReview(reviewId));
            if (res.ok) {
                setConfirming(false);
                toast({ tone: "success", title: t("deleted") });
                router.refresh();
            } else toast({ tone: "error", title: res.error });
        });
    return (
        <div className="flex flex-wrap items-center gap-2">
            <Button
                size="sm"
                variant="outline"
                onClick={() => editor.open(reviewId)}
                iconStart={<Pencil aria-hidden="true" className="size-4" />}
            >
                {tc("edit")}
            </Button>
            <Button
                size="sm"
                variant="danger-ghost"
                onClick={() => setConfirming(true)}
                iconStart={<Trash2 aria-hidden="true" className="size-4" />}
            >
                {tc("delete")}
            </Button>
            {editor.payload !== null ? (
                <ReviewFormSheet
                    key={editor.session}
                    {...editor.props}
                    title={productName}
                    reviewId={editor.payload}
                    initial={initial}
                />
            ) : null}
            <Sheet
                open={confirming}
                onOpenChange={setConfirming}
                title={t("deleteConfirm")}
                footer={
                    <div className="flex gap-2">
                        <Button variant="danger" block onClick={remove} loading={pending}>
                            {tc("delete")}
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
                            {tc("cancel")}
                        </Button>
                    </div>
                }
            >
                <p className="text-body text-muted-foreground">{productName}</p>
            </Sheet>
        </div>
    );
}
