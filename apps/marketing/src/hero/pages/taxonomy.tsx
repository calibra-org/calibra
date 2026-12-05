import type { ReactNode } from "react";

import { Checkbox, Icon, RowIcons } from "./kit";

/**
 * The plain workbench table tags, brands and attributes share (`tags-list.tsx` and its siblings):
 * the 44px rows, the checkbox column, the name, and the hover-only row icons at the inline end.
 */

const TH = "hx-th h-10 whitespace-nowrap px-3 text-start align-middle font-medium text-meta text-muted-foreground";

export interface TaxColumn {
    label: string;
    end?: boolean;
    sort?: boolean;
    width?: number;
}

export function TaxTable({
    columns,
    rows,
    icons,
}: {
    columns: readonly TaxColumn[];
    rows: readonly (readonly ReactNode[])[];
    icons?: Parameters<typeof RowIcons>[0]["icons"];
}) {
    return (
        <div className="min-h-0 flex-1 overflow-hidden">
            <table className="w-full table-fixed text-ui">
                <colgroup>
                    <col style={{ width: 40 }} />
                    {columns.map((column) => (
                        <col key={column.label} style={column.width === undefined ? undefined : { width: column.width }} />
                    ))}
                    <col style={{ width: icons !== undefined && icons.length > 2 ? 104 : 80 }} />
                </colgroup>
                <thead>
                    <tr>
                        <th className={`${TH} ps-4 pe-2`}>
                            <Checkbox />
                        </th>
                        {columns.map((column) => (
                            <th key={column.label} className={`${TH} ${column.end === true ? "text-end" : ""}`}>
                                <span
                                    className={`inline-flex items-center gap-1 ${column.sort === true ? "text-foreground" : ""}`}
                                >
                                    {column.label}
                                    {column.sort === true && <Icon name="arrowDown" className="size-3.5 rotate-180" />}
                                </span>
                            </th>
                        ))}
                        <th className={`${TH} pe-4`}>
                            <span className="sr-only">عملیات</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((cells, index) => (
                        <tr
                            key={index}
                            className="group/row h-11 border-border-subtle border-b transition-colors duration-150 last:border-b-0 hover:bg-accent hover:duration-0"
                        >
                            <td className="ps-4 pe-2 align-middle">
                                <Checkbox />
                            </td>
                            {cells.map((cell, column) => (
                                <td
                                    key={column}
                                    className={`overflow-hidden whitespace-nowrap px-3 align-middle ${columns[column]?.end === true ? "text-end" : ""}`}
                                >
                                    {cell}
                                </td>
                            ))}
                            <td className="whitespace-nowrap ps-2 pe-4 text-end align-middle">
                                <RowIcons icons={icons} />
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** `workbenchNameButtonClass`: the medium, truncated name. */
export const TaxName = ({ children }: { children: ReactNode }) => (
    <span className="block max-w-full truncate text-start font-medium text-foreground hover:underline">{children}</span>
);
