import type { ReactNode } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

export interface RecordStat {
    label: ReactNode;
    value: ReactNode;
    /** The third line, always present: «۳۰ روز اخیر», «فقط پرداخت‌شده‌ها», «حراج تا ۱۰ آذر». */
    context: ReactNode;
    /** Tints the value (stock at zero is `danger`, low stock `warning`). */
    tone?: "danger" | "warning" | "success";
    /** Links the stat to the filtered list it summarises (locale-free path). */
    href?: string;
}

const VALUE_TONE: Record<NonNullable<RecordStat["tone"]>, string> = {
    danger: "text-danger",
    warning: "text-warning",
    success: "text-success",
};

const CELL = "flex min-w-0 flex-col gap-0.5 bg-card px-4 py-3";

/**
 * The record's performance numbers (`docs/detail-pages.md` §1.10): one card at the top of the main
 * column with 3–4 inline stats, separated by hairlines (a 2×2 grid on phones). Each stat is three
 * lines: the label, the value (`text-heading` 600, `tabular-nums`) and a faint context line. No icons,
 * no chips. Hidden on `/new`; the loading strip has the same height.
 */
export function RecordStats({
    items,
    isLoading = false,
    className,
}: {
    items: RecordStat[];
    isLoading?: boolean;
    className?: string;
}) {
    const odd = items.length % 2 === 1;
    return (
        <section
            data-slot="record-stats"
            aria-busy={isLoading || undefined}
            className={cn(
                "grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle",
                "md:auto-cols-fr md:grid-flow-col md:grid-cols-none",
                className,
            )}
        >
            {items.map((item, index) => {
                const last = index === items.length - 1;
                const spanClass = odd && last ? "col-span-2 md:col-span-1" : undefined;
                const body = (
                    <>
                        <span className="truncate text-meta text-muted-foreground">{item.label}</span>
                        {isLoading ? (
                            <Skeleton className="my-0.5 h-5 w-20" />
                        ) : (
                            <span
                                className={cn(
                                    "truncate font-semibold text-foreground-heading text-heading tabular-nums",
                                    item.tone !== undefined && VALUE_TONE[item.tone],
                                )}
                            >
                                {item.value}
                            </span>
                        )}
                        <span className="truncate text-faint text-meta">{item.context}</span>
                    </>
                );
                if (item.href !== undefined && !isLoading) {
                    return (
                        <Link
                            key={index}
                            href={item.href as never}
                            className={cn(
                                CELL,
                                spanClass,
                                "outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
                            )}
                        >
                            {body}
                        </Link>
                    );
                }
                return (
                    <div key={index} className={cn(CELL, spanClass)}>
                        {body}
                    </div>
                );
            })}
        </section>
    );
}
