"use client";

import type { LinkValue } from "@calibra/links";

import type { FieldControlProps } from "../registries";

import { FieldShell, fieldId } from "./kit";
import { LinkField } from "./link-picker/link-field";

/**
 * The `link` field kind: the link picker (`link-picker/`). The merchant picks a product, category,
 * brand, tag, collection or page by name (or pastes an address); the section stores a structured
 * link the shop resolves to the target's current URL. Validation (safe addresses, targets owned by
 * this shop) is the package's and the API's.
 */
export function LinkControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LinkValue | string | null>) {
    const id = fieldId(sectionId, field);
    return (
        <FieldShell id={id} field={field}>
            <LinkField id={id} value={value} onChange={onChange} disabled={disabled} describedBy={`${id}-message`} />
        </FieldShell>
    );
}
