"use client";

import { cn } from "@calibra/shared";
import { Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { submitReview } from "#/actions/account";
import { Button } from "#/components/ui/button";
import { Field, Input, Textarea } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";

/** Review form: name, email (private), 1–5 star rating (radio group), body. Reviews go to moderation. */
export function ReviewForm({ productId, defaultName }: { productId: number; defaultName?: string }) {
    const t = useTranslations("reviews");
    const [rating, setRating] = useState(5);
    const [hover, setHover] = useState<number | null>(null);
    const [pending, startTransition] = useTransition();
    const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        startTransition(async () => {
            const res = await submitReview({
                productId,
                name: String(data.get("name") ?? ""),
                email: String(data.get("email") ?? ""),
                body: String(data.get("body") ?? ""),
                rating,
            });
            if (res.ok) {
                form.reset();
                setResult({ ok: true, message: t("thanks") });
            } else {
                setResult({ ok: false, message: res.error });
            }
        });
    };

    const shown = hover ?? rating;
    return (
        <form onSubmit={onSubmit} className="space-y-4">
            <h3 className="text-lg font-bold text-foreground">{t("write")}</h3>
            <fieldset>
                <legend className="mb-2 text-sm font-medium text-foreground">{t("rating")}</legend>
                <div className="flex gap-1" onMouseLeave={() => setHover(null)}>
                    {[1, 2, 3, 4, 5].map((n) => (
                        <label key={n} className="cursor-pointer" onMouseEnter={() => setHover(n)}>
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
                                className={cn(
                                    "size-8 rounded transition peer-focus-visible:outline-2 peer-focus-visible:outline-accent",
                                    n <= shown ? "fill-star text-star" : "text-border",
                                )}
                            />
                        </label>
                    ))}
                </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("name")} htmlFor="review-name">
                    <Input id="review-name" name="name" required maxLength={100} defaultValue={defaultName} autoComplete="name" />
                </Field>
                <Field label={t("email")} htmlFor="review-email" hint={t("emailHint")}>
                    <Input id="review-email" name="email" type="email" required autoComplete="email" dir="ltr" />
                </Field>
            </div>
            <Field label={t("body")} htmlFor="review-body">
                <Textarea id="review-body" name="body" required minLength={3} maxLength={2000} />
            </Field>
            {result ? <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice> : null}
            <Button type="submit" loading={pending}>
                {pending ? t("submitting") : t("submit")}
            </Button>
        </form>
    );
}
