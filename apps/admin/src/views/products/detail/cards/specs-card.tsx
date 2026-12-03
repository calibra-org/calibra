"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useWatch } from "react-hook-form";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { Pencil, Plus } from "#/icons";
import { useGlobalAttributes } from "#/lib/products/queries";

import { SpecsBody } from "../sections/specs-card";
import { useTermIndex } from "../use-term-index";

import { useProductForm } from "./shared";

/** One spec row of the read view. */
interface SpecRow {
    key: string;
    name: string;
    value: string;
}

/**
 * «مشخصات» (`docs/detail-pages.md` §2.2 item 6): a read view of every spec (name beside its values,
 * two columns from `lg`), and «ویرایش» to swap in the specs editor. Shows the specs that are not
 * customer choices: taxonomy attributes not used for versions, then the free-form rows.
 */
export function SpecsCard({ onRequestVariableType }: { onRequestVariableType: () => void }) {
    const t = useTranslations("Products.record.specs");
    const { control } = useProductForm();
    const [links, custom] = useWatch({ control, name: ["attributeLinks", "customAttributes"] });
    const [editing, setEditing] = useState(false);
    const attributes = useGlobalAttributes();
    const specLinks = useMemo(() => links.filter((link) => !link.usedForVariation && link.termIds.length > 0), [links]);
    const attributeIds = useMemo(() => specLinks.map((link) => link.attributeId), [specLinks]);
    const terms = useTermIndex(attributeIds);

    const rows: SpecRow[] = [
        ...specLinks.map((link) => ({
            key: `a:${link.attributeId}`,
            name: attributes.data?.find((attribute) => attribute.id === link.attributeId)?.name ?? `#${link.attributeId}`,
            value: link.termIds.map((id) => terms.terms[id]?.name ?? "…").join("، "),
        })),
        ...custom
            .filter((row) => row.name.trim() !== "")
            .map((row, index) => ({ key: `c:${row.id ?? index}`, name: row.name, value: row.values.join("، ") })),
    ];

    const action = editing ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
            {t("done")}
        </Button>
    ) : (
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
            {rows.length === 0 ? <Plus aria-hidden="true" /> : <Pencil aria-hidden="true" />}
            {rows.length === 0 ? t("add") : t("edit")}
        </Button>
    );

    return (
        <RecordCard title={t("title")} action={action}>
            {editing ? (
                <SpecsBody onRequestVariableType={onRequestVariableType} />
            ) : rows.length === 0 ? (
                <p className="text-muted-foreground text-ui">{t("empty")}</p>
            ) : (attributes.isPending || terms.isLoading) && specLinks.length > 0 ? (
                <Skeleton className="h-16 w-full" />
            ) : (
                <KeyValueList columns={2}>
                    {rows.map((row) => (
                        <KeyValue key={row.key} label={row.name} value={<span dir="auto">{row.value}</span>} />
                    ))}
                </KeyValueList>
            )}
        </RecordCard>
    );
}
