import type { ReactNode } from "react";

import { Grip, RowIcons, SettingRow } from "./kit";

/**
 * `components/DataTable.tsx`, the lite table deals and collections use: the drag-grip column first
 * (row order is the shop's display order), two-line rows, and the hover-only edit and delete at the
 * inline end.
 */

const TH =
    "hx-th sticky top-0 h-10 whitespace-nowrap px-3 text-start align-middle font-medium text-meta text-muted-foreground last:pe-4";

export function LiteTable({
    columns,
    rows,
}: {
    columns: readonly { label: string; end?: boolean }[];
    rows: readonly (readonly ReactNode[])[];
}) {
    return (
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-card">
            <table className="w-full text-ui">
                <thead>
                    <tr>
                        <th className={`${TH} w-10 ps-2 pe-0`}>
                            <span className="sr-only">جابه‌جایی</span>
                        </th>
                        {columns.map((column) => (
                            <th key={column.label} className={`${TH} ${column.end === true ? "text-end" : ""}`}>
                                {column.label}
                            </th>
                        ))}
                        <th className={`${TH} w-20 text-end`}>
                            <span className="sr-only">عملیات</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((cells, index) => (
                        <tr
                            key={index}
                            className="group group/row h-14 border-border-subtle border-b bg-card transition-colors duration-150 last:border-b-0 hover:bg-accent hover:duration-0"
                        >
                            <td className="w-10 py-1 ps-2 pe-0 align-middle">
                                <Grip />
                            </td>
                            {cells.map((cell, column) => (
                                <td
                                    key={column}
                                    className={`px-3 py-1 align-middle ${columns[column]?.end === true ? "text-end" : ""}`}
                                >
                                    {cell}
                                </td>
                            ))}
                            <td className="w-20 px-3 py-1 pe-4 text-end align-middle">
                                <RowIcons />
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** The auto-fill switch card above the table (`SettingRow` in a bordered card). */
export const FallbackCard = ({ label, hint }: { label: string; hint: string }) => (
    <div className="shrink-0 rounded-lg border border-border bg-card px-4 py-3">
        <SettingRow label={label} hint={hint} />
    </div>
);
