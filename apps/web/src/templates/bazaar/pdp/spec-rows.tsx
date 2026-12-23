import { useLocale } from "next-intl";

import { localizeTextDigits } from "#/lib/format";
import type { SpecGroup } from "#/lib/page-models/product";

/** Rows shown before "all specifications". */
export const SPEC_PREVIEW = 8;

/**
 * The groups' rows. A group named like the section's own `heading` does not repeat it: its name's
 * column stays empty on desktop while other groups are named, so every row still lines up.
 */
export function SpecRows({ groups, heading, aligned }: { groups: SpecGroup[]; heading: string; aligned: boolean }) {
    const locale = useLocale();
    return (
        <div className="flex flex-col gap-6">
            {groups.map((group, index) => (
                <div key={`${group.title ?? "-"}-${index}`} className="flex flex-col gap-1 lg:flex-row lg:gap-6">
                    {group.title && group.title !== heading ? (
                        <h3 className="shrink-0 py-2 text-body font-bold text-foreground lg:w-40 xl:w-48">{group.title}</h3>
                    ) : null}
                    {aligned && group.title === heading ? (
                        <div aria-hidden="true" className="hidden shrink-0 lg:block lg:w-40 xl:w-48" />
                    ) : null}
                    <dl className="flex min-w-0 flex-1 flex-col">
                        {group.rows.map((row, rowIndex) => (
                            <div
                                key={`${row.label}-${rowIndex}`}
                                className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 border-b border-divider py-3 last:border-b-0"
                            >
                                <dt className="text-body-sm text-muted-foreground">{row.label}</dt>
                                <dd className="text-body-sm font-medium whitespace-pre-line text-foreground">
                                    <bdi>{localizeTextDigits(row.value, locale)}</bdi>
                                </dd>
                            </div>
                        ))}
                    </dl>
                </div>
            ))}
        </div>
    );
}
