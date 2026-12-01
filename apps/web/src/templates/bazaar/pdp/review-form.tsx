"use client";

import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { submitReview } from "#/actions/account";
import { usePdpViewer } from "#/lib/client/use-pdp-viewer";
import { useActionRunner } from "#/lib/use-action";

import { StarPicker } from "../product/stars";
import { Button, ButtonLink } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { Notice } from "../ui/notice";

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

    return (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" data-testid="review-form">
            <StarPicker value={rating} onChange={setRating} prompt={tp("rateIt")} />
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
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <Button type="submit" size="lg" block loading={pending}>
                {pending ? t("submitting") : t("submit")}
            </Button>
        </form>
    );
}

/**
 * The full-page review form (`/product/[slug]/review`), prefilled from the page's viewer hole
 * (`PdpViewerHole` → `usePdpViewer`): the page itself is cached, so the shopper's name and email
 * stream in after it. Re-keyed when they land, so the fields take them as their defaults.
 */
export function ViewerReviewForm({ productId, doneHref }: { productId: number; doneHref?: string }) {
    const viewer = usePdpViewer(productId);
    return (
        <ReviewForm
            key={viewer.signedIn ? "viewer" : "guest"}
            productId={productId}
            defaultName={viewer.name}
            defaultEmail={viewer.email}
            doneHref={doneHref}
        />
    );
}
