"use client";

import { Camera, Check, Minus, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { cancelReturn, createReturn, uploadReturnPhoto } from "#/actions/account-area";
import {
    RETURN_REASONS,
    type ReturnReason,
    returnProgress,
    type ReturnStatus,
    validateReturnSelection,
} from "#/lib/account-orders";
import { downscaleImage } from "#/lib/downscale-image";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button } from "../ui/button";
import { Field, Textarea } from "../ui/field";
import { Notice } from "../ui/notice";
import { Select } from "../ui/select";
import { Sheet } from "../ui/sheet";
import { iconButtonClasses } from "../ui/styles";
import { useToast } from "../ui/toast";

/** requested → approved → received → refunded as a step bar; a rejected / withdrawn request stops after step one. */
export function ReturnSteps({ status }: { status: string }) {
    const t = useTranslations("returns");
    const locale = useLocale();
    const { steps, reached, ended } = returnProgress(status as ReturnStatus);
    return (
        <ol className="grid grid-cols-4">
            {steps.map((step, index) => {
                const done = index <= reached;
                const stopped = ended !== null && index === 1;
                return (
                    <li key={step} className="relative flex flex-col items-center gap-1.5 text-center">
                        {index > 0 ? (
                            <span
                                aria-hidden="true"
                                className={cn(
                                    "absolute top-4 -start-1/2 h-0.5 w-full -translate-y-1/2",
                                    done && !stopped ? "bg-accent" : "bg-divider",
                                )}
                            />
                        ) : null}
                        <span
                            className={cn(
                                "relative grid size-8 place-items-center rounded-full border-2 text-body-sm font-bold",
                                stopped && "border-danger bg-danger-soft text-danger-ink",
                                !stopped && done && "border-accent bg-accent text-accent-foreground",
                                !stopped && !done && "border-border-strong bg-surface text-muted-foreground",
                            )}
                        >
                            {stopped ? <X aria-hidden="true" className="size-4" /> : null}
                            {!stopped && done ? <Check aria-hidden="true" className="size-4" /> : null}
                            {!stopped && !done ? formatNumber(index + 1, locale) : null}
                        </span>
                        <span
                            className={cn(
                                "text-body-sm",
                                done || stopped ? "font-bold text-foreground" : "text-muted-foreground",
                            )}
                        >
                            {stopped ? t(`status.${ended}`) : t(`steps.${step}`)}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}

/** Withdraw a request the shop has not decided on yet (confirmed in a sheet). */
export function CancelReturnButton({ returnId }: { returnId: number }) {
    const t = useTranslations("returns");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const go = () =>
        startTransition(async () => {
            const res = await run(() => cancelReturn(returnId));
            if (res.ok) {
                setOpen(false);
                toast({ tone: "success", title: t("cancelled") });
                router.refresh();
            } else setError(res.error);
        });
    return (
        <>
            <Button variant="danger-ghost" size="sm" onClick={() => setOpen(true)}>
                {t("cancel")}
            </Button>
            <Sheet
                open={open}
                onOpenChange={setOpen}
                title={t("cancel")}
                footer={
                    <div className="flex gap-2">
                        <Button variant="danger" block onClick={go} loading={pending}>
                            {t("cancelYes")}
                        </Button>
                        <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                            {t("cancelNo")}
                        </Button>
                    </div>
                }
            >
                <p className="text-body leading-7 text-muted-foreground">{t("cancelConfirm")}</p>
                {error ? (
                    <Notice tone="danger" className="mt-3">
                        {error}
                    </Notice>
                ) : null}
            </Sheet>
        </>
    );
}

export interface ReturnableLine {
    id: number;
    name: string;
    imageUrl: string | null;
    attributes: string;
    returnable: number;
}

const MAX_PHOTOS = 4;

/**
 * The return request form: items and how many of each (capped by what the API says is still
 * returnable), a reason, a description and up to four photos (downscaled in the browser, stored by
 * the API under a random key). Validation is the shared `validateReturnSelection`; submitting opens
 * the new request.
 */
export function ReturnForm({ orderId, lines }: { orderId: number; lines: ReturnableLine[] }) {
    const t = useTranslations("returns");
    const tc = useTranslations("common");
    const locale = useLocale();
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const [quantities, setQuantities] = useState<Record<number, number>>(() =>
        Object.fromEntries(lines.map((line) => [line.id, lines.length === 1 ? Math.min(1, line.returnable) : 0])),
    );
    const [reason, setReason] = useState<ReturnReason | null>(null);
    const [description, setDescription] = useState("");
    const [photos, setPhotos] = useState<Array<{ key: string; url: string }>>([]);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const setQty = (id: number, next: number, max: number) =>
        setQuantities((q) => ({ ...q, [id]: Math.max(0, Math.min(max, next)) }));

    const addPhotos = async (files: FileList | null) => {
        if (!files || files.length === 0) return;
        setError(null);
        setUploading(true);
        try {
            for (const file of Array.from(files).slice(0, MAX_PHOTOS - photos.length)) {
                let blob: Blob;
                try {
                    blob = await downscaleImage(file);
                } catch {
                    setError(t("photoUnreadable"));
                    continue;
                }
                const form = new FormData();
                form.append("photo", blob, "photo.jpg");
                const res = await run(() => uploadReturnPhoto(form));
                if (res.ok) setPhotos((list) => [...list, res.data]);
                else setError(res.error);
            }
        } finally {
            setUploading(false);
        }
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        const selection = lines.map((line) => ({ lineId: line.id, quantity: quantities[line.id] ?? 0 }));
        const problem = validateReturnSelection(selection, new Map(lines.map((line) => [line.id, line.returnable])));
        if (problem) return setError(t(`errors.${problem}`));
        if (!reason) return setError(t("errors.noReason"));
        startTransition(async () => {
            const res = await run(() =>
                createReturn({ orderId, items: selection, reason, description, photos: photos.map((p) => p.key) }),
            );
            if (res.ok) {
                toast({ tone: "success", title: t("submitted") });
                router.push(`/account/returns/${res.data.id}`);
            } else setError(res.error);
        });
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-title-sm font-bold text-foreground">{t("pickItems")}</legend>
                <ul className="divide-y divide-divider rounded-tile border border-divider">
                    {lines.map((line) => {
                        const qty = quantities[line.id] ?? 0;
                        const disabled = line.returnable === 0;
                        return (
                            <li key={line.id} className={cn("flex items-center gap-3 p-3", disabled && "opacity-55")}>
                                <span className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-card border border-divider bg-surface">
                                    {line.imageUrl ? (
                                        /* oxlint-disable-next-line nextjs/no-img-element -- small thumbnail inside a form; next/image adds nothing here */
                                        <img src={line.imageUrl} alt="" className="size-full object-contain p-1" />
                                    ) : null}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="line-clamp-2 text-body font-medium text-foreground">{line.name}</p>
                                    {line.attributes ? (
                                        <p className="truncate text-body-sm text-muted-foreground">{line.attributes}</p>
                                    ) : null}
                                    <p className="text-body-sm text-muted-foreground">
                                        {disabled
                                            ? t("nothingLeft")
                                            : t("returnable", { count: formatNumber(line.returnable, locale) })}
                                    </p>
                                </div>
                                <fieldset className="flex h-10 items-center rounded-control border border-border-strong">
                                    <legend className="sr-only">{t("quantityFor", { name: line.name })}</legend>
                                    <button
                                        type="button"
                                        aria-label={t("more")}
                                        disabled={disabled || qty >= line.returnable}
                                        onClick={() => setQty(line.id, qty + 1, line.returnable)}
                                        className={iconButtonClasses({ size: "sm", className: "text-accent-ink" })}
                                    >
                                        <Plus aria-hidden="true" className="size-4" />
                                    </button>
                                    <span className="w-7 text-center text-body font-bold tabular-nums" aria-live="polite">
                                        {formatNumber(qty, locale)}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={t("less")}
                                        disabled={disabled || qty === 0}
                                        onClick={() => setQty(line.id, qty - 1, line.returnable)}
                                        className={iconButtonClasses({ size: "sm", className: "text-accent-ink" })}
                                    >
                                        <Minus aria-hidden="true" className="size-4" />
                                    </button>
                                </fieldset>
                            </li>
                        );
                    })}
                </ul>
            </fieldset>

            <Field label={t("reason")} htmlFor="return-reason">
                <Select
                    id="return-reason"
                    value={reason}
                    onValueChange={(value) => setReason(value as ReturnReason | null)}
                    placeholder={t("chooseReason")}
                    options={RETURN_REASONS.map((value) => ({ value, label: t(`reasons.${value}`) }))}
                />
            </Field>

            <Field label={t("description")} htmlFor="return-description" optional={tc("optional")} hint={t("descriptionHint")}>
                <Textarea
                    id="return-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={2000}
                />
            </Field>

            <div className="flex flex-col gap-2">
                <p className="text-body-sm font-bold text-foreground">
                    {t("photos")} <span className="font-normal text-muted-foreground">{tc("optional")}</span>
                </p>
                <ul className="flex flex-wrap gap-2">
                    {photos.map((photo) => (
                        <li key={photo.key} className="relative size-20 overflow-hidden rounded-card border border-divider">
                            {/* oxlint-disable-next-line nextjs/no-img-element -- preview of the shopper's own upload */}
                            <img src={photo.url} alt="" className="size-full object-cover" />
                            <button
                                type="button"
                                aria-label={t("removePhoto")}
                                onClick={() => setPhotos((list) => list.filter((p) => p.key !== photo.key))}
                                className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-foreground/75 text-surface"
                            >
                                <X aria-hidden="true" className="size-3.5" />
                            </button>
                        </li>
                    ))}
                    {photos.length < MAX_PHOTOS ? (
                        <li>
                            <label
                                className={cn(
                                    "flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-card border border-dashed border-border-strong text-body-sm text-muted-foreground transition-colors hover:border-accent-ink hover:text-accent-ink has-focus-visible:ring-2 has-focus-visible:ring-ring",
                                    uploading && "pointer-events-none opacity-60",
                                )}
                            >
                                <Camera aria-hidden="true" className="size-5" />
                                {uploading ? t("uploading") : t("addPhoto")}
                                <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp,image/heic"
                                    multiple
                                    className="sr-only"
                                    onChange={(e) => {
                                        void addPhotos(e.target.files);
                                        e.target.value = "";
                                    }}
                                />
                            </label>
                        </li>
                    ) : null}
                </ul>
                <p className="text-body-sm text-muted-foreground">{t("photoHint", { max: formatNumber(MAX_PHOTOS, locale) })}</p>
            </div>

            {error ? <Notice tone="danger">{error}</Notice> : null}
            <Button type="submit" size="lg" loading={pending} disabled={uploading} className="w-full sm:w-auto sm:self-start">
                {t("submit")}
            </Button>
        </form>
    );
}
