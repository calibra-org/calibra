"use client";

import { cn } from "@calibra/shared";
import { Minus, Plus, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState, useTransition } from "react";

import { createAccountReview, deleteAccountReview, type ReviewInput, updateAccountReview } from "#/actions/account-area";
import { Button } from "#/components/ui/button";
import { Field, Input, Textarea } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { useActionRunner } from "#/lib/use-action";

function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
    const t = useTranslations("reviews");
    const name = useId();
    const shown = value;
    return (
        <fieldset>
            <legend className="mb-2 text-sm font-medium text-foreground">{t("rating")}</legend>
            <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} className="cursor-pointer">
                        <input
                            type="radio"
                            name={name}
                            value={n}
                            checked={value === n}
                            onChange={() => onChange(n)}
                            className="peer sr-only"
                        />
                        <span className="sr-only">{t("ratingStar", { count: n })}</span>
                        <Star
                            aria-hidden="true"
                            className={cn(
                                "size-7 rounded transition peer-focus-visible:outline-2 peer-focus-visible:outline-accent",
                                n <= shown ? "fill-star text-star" : "text-border-strong",
                            )}
                        />
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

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
        <div className="space-y-2">
            <p className={cn("text-sm font-medium", tone === "pro" ? "text-success-ink" : "text-danger-ink")}>{label}</p>
            {values.map((value, index) => (
                <div key={index} className="flex gap-2">
                    <Input
                        id={`${id}-${index}`}
                        aria-label={`${label} ${index + 1}`}
                        value={value}
                        maxLength={120}
                        onChange={(e) => onChange(values.map((v, i) => (i === index ? e.target.value : v)))}
                    />
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("removePoint")}
                        onClick={() => onChange(values.filter((_, i) => i !== index))}
                    >
                        <Minus aria-hidden="true" className="size-4" />
                    </Button>
                </div>
            ))}
            {values.length < 10 ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange([...values, ""])}>
                    <Plus aria-hidden="true" className="size-4" />
                    {t("addPoint")}
                </Button>
            ) : null}
        </div>
    );
}

/**
 * Write (for a delivered product) or edit (while pending) a review with title, strengths /
 * weaknesses and "I recommend it". Reviews go to moderation; the list shows their status.
 */
export function AccountReviewForm({
    productId,
    reviewId,
    initial,
    onDone,
}: {
    productId?: number;
    reviewId?: number;
    initial?: Partial<ReviewInput>;
    onDone?: () => void;
}) {
    const t = useTranslations("myReviews");
    const tr = useTranslations("reviews");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const toast = useToast();
    const id = useId();
    const [rating, setRating] = useState(initial?.rating ?? 5);
    const [title, setTitle] = useState(initial?.title ?? "");
    const [body, setBody] = useState(initial?.body ?? "");
    const [pros, setPros] = useState<string[]>(initial?.pros?.length ? initial.pros : [""]);
    const [cons, setCons] = useState<string[]>(initial?.cons?.length ? initial.cons : [""]);
    const [recommended, setRecommended] = useState<boolean | null>(initial?.recommended ?? null);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const submit = (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        if (body.trim().length < 10) {
            setError(t("bodyTooShort"));
            return;
        }
        const input: ReviewInput = { rating, title, body, pros, cons, recommended };
        startTransition(async () => {
            const res = await run(() =>
                reviewId ? updateAccountReview(reviewId, input) : createAccountReview(productId!, input),
            );
            if (res.ok) {
                toast({ tone: "success", title: reviewId ? t("updated") : t("submitted") });
                onDone?.();
            } else {
                setError(res.error);
            }
        });
    };

    return (
        <form onSubmit={submit} noValidate className="space-y-4">
            <StarPicker value={rating} onChange={setRating} />
            <Field label={t("titleField")} htmlFor={`${id}-title`} optionalLabel={tc("optional")}>
                <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </Field>
            <Field label={tr("body")} htmlFor={`${id}-body`} hint={t("bodyHint")}>
                <Textarea id={`${id}-body`} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
                <PointList label={t("pros")} values={pros} onChange={setPros} tone="pro" />
                <PointList label={t("cons")} values={cons} onChange={setCons} tone="con" />
            </div>
            <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-foreground">{t("recommend")}</legend>
                <div className="flex gap-2">
                    {([true, false] as const).map((value) => (
                        <button
                            key={String(value)}
                            type="button"
                            aria-pressed={recommended === value}
                            onClick={() => setRecommended(recommended === value ? null : value)}
                            className={cn(
                                "rounded-lg border px-4 py-2 text-sm font-semibold transition",
                                recommended === value
                                    ? value
                                        ? "border-success bg-success-soft text-success-ink"
                                        : "border-danger bg-danger-soft text-danger-ink"
                                    : "border-border-strong text-foreground hover:bg-muted",
                            )}
                        >
                            {value ? t("recommendYes") : t("recommendNo")}
                        </button>
                    ))}
                </div>
            </fieldset>
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <div className="flex gap-2">
                <Button type="submit" loading={pending}>
                    {reviewId ? tc("save") : t("submit")}
                </Button>
                {onDone ? (
                    <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
                        {tc("cancel")}
                    </Button>
                ) : null}
            </div>
        </form>
    );
}

/** Edit / delete controls for a pending review (delete asks once). */
export function PendingReviewControls({ reviewId, initial }: { reviewId: number; initial: ReviewInput }) {
    const t = useTranslations("myReviews");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const toast = useToast();
    const [mode, setMode] = useState<"idle" | "edit" | "delete">("idle");
    const [pending, startTransition] = useTransition();
    const remove = () =>
        startTransition(async () => {
            const res = await run(() => deleteAccountReview(reviewId));
            if (res.ok) toast({ tone: "success", title: t("deleted") });
            else toast({ tone: "error", title: res.error });
        });
    if (mode === "edit") {
        return (
            <div className="mt-4 rounded-xl border border-border p-4">
                <AccountReviewForm reviewId={reviewId} initial={initial} onDone={() => setMode("idle")} />
            </div>
        );
    }
    return (
        <div className="mt-3 flex flex-wrap items-center gap-2">
            {mode === "delete" ? (
                <>
                    <span className="text-sm text-foreground">{t("deleteConfirm")}</span>
                    <Button size="sm" variant="danger" onClick={remove} loading={pending}>
                        {tc("delete")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setMode("idle")} disabled={pending}>
                        {tc("cancel")}
                    </Button>
                </>
            ) : (
                <>
                    <Button size="sm" variant="outline" onClick={() => setMode("edit")}>
                        {tc("edit")}
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger-ink hover:bg-danger-soft"
                        onClick={() => setMode("delete")}
                    >
                        {tc("delete")}
                    </Button>
                </>
            )}
        </div>
    );
}

/** "Write a review" toggle on an awaiting-review product card. */
export function QuickReview({ productId }: { productId: number }) {
    const t = useTranslations("myReviews");
    const [open, setOpen] = useState(false);
    if (!open) {
        return (
            <Button size="sm" variant="soft" onClick={() => setOpen(true)}>
                {t("writeReview")}
            </Button>
        );
    }
    return (
        <div className="mt-3 w-full rounded-xl border border-border p-4">
            <AccountReviewForm productId={productId} onDone={() => setOpen(false)} />
        </div>
    );
}
