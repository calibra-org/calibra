"use client";

import { CircleCheck, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { submitReview } from "#/actions/account";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button, ButtonLink } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";

/** Labels under the star picker, 1…5. */
const STAR_WORDS = ["veryBad", "bad", "ok", "good", "excellent"] as const;

/**
 * The review form: a 1–5 star picker (radio group with a word for the chosen score), name, a
 * private email and the review text. Posts through the shared `submitReview` action; reviews go to
 * moderation, so success shows a thank-you instead of the review. `onDone` lets a dialog close.
 */
export function ReviewForm({
    productId,
    defaultName,
    defaultEmail,
    onDone,
    doneHref,
}: {
    productId: number;
    defaultName?: string | null;
    defaultEmail?: string | null;
    /** Closes the surrounding dialog from the thank-you state. */
    onDone?: () => void;
    /** Where the thank-you state links back to (the full-page form: the product). */
    doneHref?: string;
}) {
    const t = useTranslations("reviews");
    const tp = useTranslations("bazaar.pdp");
    const run = useActionRunner();
    const [rating, setRating] = useState(0);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);

    if (done) {
        return (
            <output className="flex flex-col items-center gap-3 py-8 text-center" data-testid="review-thanks">
                <span className="grid size-16 place-items-center rounded-full bg-success-soft text-success-ink">
                    <CircleCheck aria-hidden="true" className="size-8" strokeWidth={1.6} />
                </span>
                <p className="max-w-sm text-body text-foreground">{t("thanks")}</p>
                {onDone ? (
                    <Button variant="outline" onClick={onDone}>
                        {tp("close")}
                    </Button>
                ) : null}
                {doneHref ? (
                    <ButtonLink href={doneHref} variant="outline">
                        {tp("backToProduct")}
                    </ButtonLink>
                ) : null}
            </output>
        );
    }

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (rating === 0) {
            setError(tp("pickRating"));
            return;
        }
        const data = new FormData(event.currentTarget);
        setError(null);
        startTransition(async () => {
            const result = await run(() =>
                submitReview({
                    productId,
                    name: String(data.get("name") ?? ""),
                    email: String(data.get("email") ?? ""),
                    body: String(data.get("body") ?? ""),
                    rating,
                }),
            );
            if (result.ok) setDone(true);
            else setError(result.error);
        });
    };

    const shown = rating;
    return (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" data-testid="review-form">
            <fieldset className="flex flex-col items-center gap-1 rounded-tile bg-muted px-3 py-4">
                <legend className="sr-only">{t("rating")}</legend>
                <p aria-hidden="true" className="text-body-sm font-bold text-foreground">
                    {tp("rateIt")}
                </p>
                <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                        <label key={n} className="cursor-pointer p-0.5">
                            <input
                                type="radio"
                                name="rating"
                                value={n}
                                checked={rating === n}
                                onChange={() => setRating(n)}
                                className="peer sr-only"
                            />
                            <span className="sr-only">{t("ratingStar", { count: n })}</span>
                            <Star
                                aria-hidden="true"
                                strokeWidth={1.5}
                                className={cn(
                                    "size-9 rounded transition-transform peer-focus-visible:outline-2 peer-focus-visible:outline-accent motion-safe:hover:scale-110",
                                    n <= shown ? "fill-star text-star" : "fill-surface text-border-strong",
                                )}
                            />
                        </label>
                    ))}
                </div>
                <p className="h-6 text-body-sm font-medium text-muted-foreground" aria-live="polite">
                    {shown > 0 ? tp(`stars.${STAR_WORDS[shown - 1]}`) : ""}
                </p>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("name")} htmlFor="bz-review-name">
                    <Input
                        id="bz-review-name"
                        name="name"
                        required
                        maxLength={100}
                        defaultValue={defaultName ?? undefined}
                        autoComplete="name"
                    />
                </Field>
                <Field label={t("email")} htmlFor="bz-review-email" hint={t("emailHint")}>
                    <Input
                        id="bz-review-email"
                        name="email"
                        type="email"
                        required
                        dir="ltr"
                        autoComplete="email"
                        defaultValue={defaultEmail ?? undefined}
                        aria-describedby="bz-review-email-message"
                        className="text-start"
                    />
                </Field>
            </div>
            <Field label={t("body")} htmlFor="bz-review-body" hint={tp("bodyHint")}>
                <Textarea
                    id="bz-review-body"
                    name="body"
                    required
                    minLength={3}
                    maxLength={2000}
                    rows={5}
                    aria-describedby="bz-review-body-message"
                />
            </Field>
            {error ? (
                <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            <Button type="submit" size="lg" block loading={pending}>
                {pending ? t("submitting") : t("submit")}
            </Button>
        </form>
    );
}
