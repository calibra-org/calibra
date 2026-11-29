"use client";

import type { SelectHTMLAttributes } from "react";

import { Select } from "#/components/ui/field";

/** A `<select>` that submits its form on change (the sort control); still a plain form field without JS. */
export function AutoSubmitSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
    return <Select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />;
}
