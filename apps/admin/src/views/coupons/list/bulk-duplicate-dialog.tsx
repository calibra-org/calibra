"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { toast } from "#/components/ui/toast";
import { toAdminCoupon } from "#/lib/adapters/coupons";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";
import { buildDuplicatePayload, generateDuplicateCodes, normalizeCodePrefix } from "#/views/coupons/shared/duplicate-payload";

interface BulkDuplicateDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ids: number[];
    onDone: () => void;
    t: (key: string, values?: Record<string, string | number>) => string;
}

interface BatchCreateResult {
    created: number[];
}

/**
 * Duplicates every selected coupon in one `POST /coupons/batch` `create[]` call. Each source is
 * read in full (`GET /coupons/:id`, so constraints and restrictions carry over), gets a fresh code
 * — the typed prefix (or its own code) plus a random suffix — and ships `disabled`, the API's
 * draft state, so nothing goes live before review. A code collision with an existing coupon fails
 * the batch atomically; it is retried once with newly generated codes.
 */
export function BulkDuplicateDialog({ open, onOpenChange, ids, onDone, t }: BulkDuplicateDialogProps) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    const [prefix, setPrefix] = useState("");

    const mutation = useMutation<BatchCreateResult, Error, { ids: number[]; prefix: string }>({
        mutationFn: async ({ ids: sourceIds, prefix: rawPrefix }) => {
            const sources = await Promise.all(
                sourceIds.map((id) =>
                    apiGet<{ data: AdminSchemas["schemas"]["AdminCoupon"] }>(`coupons/${id}`, { locale }).then((payload) =>
                        toAdminCoupon(payload.data),
                    ),
                ),
            );
            const attempt = () => {
                const codes = generateDuplicateCodes(
                    sources.map((s) => s.code),
                    rawPrefix,
                    { taken: sources.map((s) => s.code) },
                );
                return apiMutate<BatchCreateResult>("POST", "coupons/batch", {
                    shop,
                    locale,
                    body: {
                        create: sources.map((source, index) => ({
                            ...buildDuplicatePayload(source),
                            code: codes[index],
                            status: "disabled",
                        })),
                    },
                });
            };
            try {
                return await attempt();
            } catch {
                return attempt();
            }
        },
        onSettled: () => {
            void qc.invalidateQueries({ queryKey: ["admin", "coupons"] });
        },
    });

    const close = (next: boolean) => {
        onOpenChange(next);
        if (!next) setPrefix("");
    };

    const submit = async () => {
        try {
            const result = await mutation.mutateAsync({ ids, prefix });
            toast.add({
                title: t("bulk.duplicateDone", { count: result.created.length }),
                timeout: 3500,
                data: { tone: "success" },
            });
            close(false);
            onDone();
        } catch {
            toast.add({ title: t("bulk.duplicateFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const normalized = normalizeCodePrefix(prefix);
    const example = `${normalized.length > 0 ? normalized : t("bulk.duplicateExampleSource")}-7KQ4MX`;

    return (
        <Dialog
            open={open}
            onOpenChange={close}
            title={t("bulk.duplicateTitle")}
            description={t("bulk.duplicateDescription", { count: ids.length })}
            footer={
                <>
                    <Button variant="outline" onClick={() => close(false)}>
                        {t("bulk.cancel")}
                    </Button>
                    <Button variant="primary" onClick={submit} isLoading={mutation.isPending} disabled={mutation.isPending}>
                        {t("bulk.duplicate")}
                    </Button>
                </>
            }
        >
            <div className="grid gap-2">
                <Label htmlFor="bulk-duplicate-prefix">{t("bulk.duplicatePrefix")}</Label>
                <Input
                    id="bulk-duplicate-prefix"
                    value={prefix}
                    onChange={(event) => setPrefix(event.target.value)}
                    placeholder={t("bulk.duplicatePrefixPlaceholder")}
                    dir="ltr"
                    maxLength={40}
                    className="font-mono"
                />
                <p className="text-muted-foreground text-meta">
                    {t("bulk.duplicateExample")}{" "}
                    <span className="font-mono" dir="ltr">
                        {example}
                    </span>
                </p>
            </div>
        </Dialog>
    );
}
