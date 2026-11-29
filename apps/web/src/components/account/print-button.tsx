"use client";

import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";

/** Opens the browser's print dialog — "Save as PDF" there is the invoice download (no PDF library). */
export function PrintButton() {
    const t = useTranslations("invoice");
    return (
        <Button size="sm" onClick={() => window.print()}>
            <Printer aria-hidden="true" className="size-4" />
            {t("print")}
        </Button>
    );
}
