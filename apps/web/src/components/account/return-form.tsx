"use client";

import { cn } from "@raayti/shared";
import { Camera, Minus, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { createReturn, uploadReturnPhoto } from "#/actions/account-area";
import { Button } from "#/components/ui/button";
import { Field, Select, Textarea } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { RETURN_REASONS, type ReturnReason, validateReturnSelection } from "#/lib/account-orders";
import { downscaleImage } from "#/lib/downscale-image";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

export interface ReturnableLine {
    id: number;
    name: string;
    imageUrl: string | null;
    attributes: string;
    returnable: number;
}

const MAX_PHOTOS = 4;

/**
 * The return request form: pick items and how many of each (capped by what the API says is still
 * returnable), a reason, a description, and up to four photos (downscaled in the browser, then
 * stored by the API under a random key). Submits one request and opens it.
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
    const [reason, setReason] = useState<ReturnReason | "">("");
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
        if (problem) {
            setError(t(`errors.${problem}`));
            return;
        }
        if (!reason) {
            setError(t("errors.noReason"));
            return;
        }
        startTransition(async () => {
            const res = await run(() =>
                createReturn({ orderId, items: selection, reason, description, photos: photos.map((p) => p.key) }),
            );
            if (res.ok) {
                toast({ tone: "success", title: t("submitted") });
                router.push(routes.account.return.generate({ id: res.data.id }));
            } else {
                setError(res.error);
            }
        });
    };

    return (
        <form onSubmit={submit} noValidate className="space-y-6">
            <fieldset className="space-y-3">
                <legend className="mb-2 text-base font-bold text-foreground">{t("pickItems")}</legend>
                <ul className="divide-y divide-border rounded-xl border border-border">
                    {lines.map((line) => {
                        const qty = quantities[line.id] ?? 0;
                        const disabled = line.returnable === 0;
                        return (
                            <li key={line.id} className={cn("flex items-center gap-3 p-3 sm:p-4", disabled && "opacity-55")}>
                                <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                                    {line.imageUrl ? (
                                        /* oxlint-disable-next-line nextjs/no-img-element -- small thumbnail inside a form; next/image adds nothing here */
                                        <img src={line.imageUrl} alt="" className="size-full object-contain p-1" />
                                    ) : null}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-foreground">{line.name}</p>
                                    {line.attributes ? (
                                        <p className="truncate text-xs text-muted-foreground">{line.attributes}</p>
                                    ) : null}
                                    <p className="text-xs text-muted-foreground">
                                        {disabled
                                            ? t("nothingLeft")
                                            : t("returnable", { count: formatNumber(line.returnable, locale) })}
                                    </p>
                                </div>
                                <fieldset className="flex items-center gap-1">
                                    <legend className="sr-only">{t("quantityFor", { name: line.name })}</legend>
                                    <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="outline"
                                        aria-label={t("less")}
                                        disabled={disabled || qty === 0}
                                        onClick={() => setQty(line.id, qty - 1, line.returnable)}
                                    >
                                        <Minus aria-hidden="true" className="size-4" />
                                    </Button>
                                    <span className="w-8 text-center text-sm font-bold tabular-nums" aria-live="polite">
                                        {formatNumber(qty, locale)}
                                    </span>
                                    <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="outline"
                                        aria-label={t("more")}
                                        disabled={disabled || qty >= line.returnable}
                                        onClick={() => setQty(line.id, qty + 1, line.returnable)}
                                    >
                                        <Plus aria-hidden="true" className="size-4" />
                                    </Button>
                                </fieldset>
                            </li>
                        );
                    })}
                </ul>
            </fieldset>

            <Field label={t("reason")} htmlFor="return-reason">
                <Select id="return-reason" value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)} required>
                    <option value="" disabled>
                        {t("chooseReason")}
                    </option>
                    {RETURN_REASONS.map((value) => (
                        <option key={value} value={value}>
                            {t(`reasons.${value}`)}
                        </option>
                    ))}
                </Select>
            </Field>

            <Field
                label={t("description")}
                htmlFor="return-description"
                optionalLabel={tc("optional")}
                hint={t("descriptionHint")}
            >
                <Textarea
                    id="return-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={2000}
                />
            </Field>

            <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">
                    {t("photos")} <span className="text-xs font-normal text-muted-foreground">{tc("optional")}</span>
                </p>
                <ul className="flex flex-wrap gap-2">
                    {photos.map((photo) => (
                        <li key={photo.key} className="relative size-20 overflow-hidden rounded-lg border border-border">
                            {/* oxlint-disable-next-line nextjs/no-img-element -- preview of the shopper's own upload */}
                            <img src={photo.url} alt="" className="size-full object-cover" />
                            <button
                                type="button"
                                aria-label={t("removePhoto")}
                                onClick={() => setPhotos((list) => list.filter((p) => p.key !== photo.key))}
                                className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-foreground/75 text-background"
                            >
                                <X aria-hidden="true" className="size-3.5" />
                            </button>
                        </li>
                    ))}
                    {photos.length < MAX_PHOTOS ? (
                        <li>
                            <label
                                className={cn(
                                    "flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border-strong text-xs text-muted-foreground transition hover:border-accent-ink hover:text-accent-ink",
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
                <p className="text-xs text-muted-foreground">{t("photoHint", { max: formatNumber(MAX_PHOTOS, locale) })}</p>
            </div>

            {error ? <Notice tone="danger">{error}</Notice> : null}
            <Button type="submit" loading={pending} disabled={uploading} className="w-full sm:w-auto">
                {t("submit")}
            </Button>
        </form>
    );
}
