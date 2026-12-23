"use client";

import { useTranslations } from "next-intl";

import { RecordBanner } from "#/components/record/next-step";
import { Button } from "#/components/ui/button";
import { useSamples } from "#/lib/queries/samples";

import { RemoveSamples } from "./remove-samples";
import { type SampleKind, showsSampleNotice } from "./samples-model";

interface SampleNoticeProps {
    kind: SampleKind;
    /** The rows on screen. */
    rows: readonly { isSample?: boolean }[];
}

/**
 * One quiet line above a list that still holds samples: what they are, what turns them into the shop's
 * own (or retires them), and «حذف نمونه‌ها» for a member who may.
 */
export function SampleNotice({ kind, rows }: SampleNoticeProps) {
    const t = useTranslations("Samples");
    const samples = useSamples();
    if (!showsSampleNotice(samples.data, kind, rows)) return null;
    return (
        <div data-testid="sample-notice">
            <RecordBanner tone="neutral" action={<RemoveSamplesButton />}>
                {t(`notice.${kind}`)}
            </RecordBanner>
        </div>
    );
}

/** The one-line way to {@link RemoveSamples}, as a link-like button. */
export function RemoveSamplesButton({ onRemoved }: { onRemoved?: () => void }) {
    const t = useTranslations("Samples");
    return (
        <RemoveSamples onRemoved={onRemoved}>
            {(open) => (
                <Button type="button" variant="link" size="sm" className="px-0" onClick={open} data-testid="remove-samples">
                    {t("remove.trigger")}
                </Button>
            )}
        </RemoveSamples>
    );
}
