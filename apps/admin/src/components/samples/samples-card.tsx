"use client";

import { useTranslations } from "next-intl";

import { RecordCard } from "#/components/record/record-card";
import { useSamples } from "#/lib/queries/samples";

import { AddSamplesButton } from "./add-samples";
import { RemoveSamplesButton } from "./sample-notice";
import { hasSamples } from "./samples-model";

/** Settings → General: the lasting place to add the samples or remove them. */
export function SamplesCard() {
    const t = useTranslations("Samples.card");
    const { data } = useSamples();
    if (data === undefined) return null;
    const present = hasSamples(data);
    return (
        <RecordCard title={t("title")}>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <p className="min-w-0 flex-1 basis-72 text-pretty text-muted-foreground text-ui leading-6">
                    {present ? t("present") : t("absent")}
                </p>
                {present ? <RemoveSamplesButton /> : <AddSamplesButton />}
            </div>
        </RecordCard>
    );
}
