"use client";

import { Contact } from "lucide-react";
import { useTranslations } from "next-intl";

import { useEditorUi } from "../panels/editor-ui";
import { useEditor, useEditorStore } from "../state/context";
import { buttonClasses } from "../ui";

/**
 * Under a contact section's settings: where its details really live. Phones, email, hours and social
 * profiles are the footer's own blocks (one source of truth), so the action selects the footer's
 * contact block; the address and postcode come from the shop's General settings in the admin.
 */
export function ContactSources() {
    const t = useTranslations("composer.sections.contact_details");
    const store = useEditorStore();
    const ui = useEditorUi();
    const footerContact = useEditor(
        (s) => s.doc.site?.zones.footer?.find((section) => section.type === "bazaar.footer_contact")?.id ?? null,
    );
    return (
        <div className="flex flex-col gap-2 rounded-tile bg-muted p-3 text-body-sm">
            {footerContact ? (
                <button
                    type="button"
                    onClick={() => {
                        store.select(footerContact);
                        ui.openSettings({ kind: "section", id: footerContact });
                    }}
                    className={buttonClasses({ variant: "outline", size: "sm", className: "self-start" })}
                    data-testid="composer-contact-footer"
                >
                    <Contact aria-hidden="true" className="size-4" />
                    {t("edit_contact")}
                </button>
            ) : null}
            <p className="text-muted-foreground">{t("edit_address")}</p>
        </div>
    );
}
