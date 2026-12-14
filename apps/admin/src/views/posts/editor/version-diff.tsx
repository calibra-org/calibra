"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { formatNumber } from "#/lib/format";
import { type BlockSummary, diffRows, diffTally } from "#/lib/posts/version-diff";
import type { AdminPostBlockDiff } from "#/lib/queries/posts";
import { cn } from "#/lib/utils";

/**
 * The block diff (blog spec §5.3): added blocks carry a green strip at their logical start, removed
 * blocks a red one with struck-through text, a changed block shows the old above the new, and runs of
 * unchanged blocks fold into one quiet line. No word-level diff in v1.
 */
export function VersionDiff({ steps }: { steps: readonly AdminPostBlockDiff[] }) {
    const t = useTranslations("PostEditor.versions.diff");
    const locale = useLocale() as Locale;
    const rows = useMemo(() => diffRows(steps), [steps]);
    const tally = useMemo(() => diffTally(steps), [steps]);

    if (tally.added + tally.removed + tally.changed === 0) {
        return (
            <p className="rounded-md bg-inset px-3 py-2 text-muted-foreground text-ui" data-testid="post-version-diff-same">
                {t("identical")}
            </p>
        );
    }
    return (
        <div className="flex flex-col gap-2" data-testid="post-version-diff">
            <p className="text-muted-foreground text-meta">
                {t("tally", {
                    added: formatNumber(tally.added, locale),
                    removed: formatNumber(tally.removed, locale),
                    changed: formatNumber(tally.changed, locale),
                })}
            </p>
            <ol className="flex flex-col gap-1.5">
                {rows.map((row, index) => {
                    const key = `${row.kind}-${index}`;
                    if (row.kind === "same") {
                        return (
                            <li key={key} className="px-3 py-1 text-faint text-meta">
                                {t("unchanged", { count: row.count, shown: formatNumber(row.count, locale) })}
                            </li>
                        );
                    }
                    if (row.kind === "changed") {
                        return (
                            <li key={key} className="flex flex-col gap-1">
                                <DiffBlock block={row.before} tone="removed" label={t("before")} />
                                <DiffBlock block={row.after} tone="added" label={t("after")} />
                            </li>
                        );
                    }
                    return (
                        <li key={key}>
                            <DiffBlock
                                block={row.block}
                                tone={row.kind}
                                label={row.kind === "added" ? t("added") : t("removed")}
                            />
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

function DiffBlock({ block, tone, label }: { block: BlockSummary; tone: "added" | "removed"; label: string }) {
    const t = useTranslations("PostEditor.versions.diff");
    const locale = useLocale() as Locale;
    const kind =
        block.kind === "heading"
            ? t("kinds.heading", { level: formatNumber(block.level ?? 2, locale) })
            : t(`kinds.${block.kind}`);
    const count = block.count === undefined ? null : t("items", { count: block.count, shown: formatNumber(block.count, locale) });
    return (
        <div
            className={cn(
                "flex flex-col gap-0.5 rounded-md border-s-[3px] px-3 py-2",
                tone === "added" ? "border-success bg-success-subtle" : "border-danger bg-danger-subtle",
            )}
            data-diff={tone}
        >
            <span className="flex items-center gap-2 text-meta">
                <span className="font-medium">{label}</span>
                <span className="text-muted-foreground">
                    {kind}
                    {count === null ? null : ` · ${count}`}
                </span>
            </span>
            {block.text === "" ? null : (
                <p className={cn("text-ui", tone === "removed" && "text-muted-foreground line-through")}>
                    <bdi>{block.text}</bdi>
                </p>
            )}
        </div>
    );
}
