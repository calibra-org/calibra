"use client";

import { Monitor, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";

import { useEditor, useEditorStore } from "../state/context";
import type { Device } from "../state/store";
import { Toggle, ToggleGroup } from "../ui";

/**
 * Phone / desktop preview. Same order on both (the composition has one order); the canvas narrows
 * to a 390px phone frame, and sections hidden on the previewed device show collapsed and striped.
 */
export function DeviceToggle() {
    const t = useTranslations("composer.editor.topbar");
    const store = useEditorStore();
    const device = useEditor((s) => s.device);
    return (
        <ToggleGroup
            value={device}
            onValueChange={(next: Device | null) => next && store.setDevice(next)}
            label={t("device")}
            className="hidden rounded-control bg-muted p-0.5 md:inline-flex"
        >
            <Toggle
                value="desktop"
                label={t("desktop")}
                className="h-7 min-w-9 data-[pressed]:bg-surface data-[pressed]:text-foreground data-[pressed]:shadow-xs"
            >
                <Monitor aria-hidden="true" className="size-4" />
            </Toggle>
            <Toggle
                value="mobile"
                label={t("mobile")}
                className="h-7 min-w-9 data-[pressed]:bg-surface data-[pressed]:text-foreground data-[pressed]:shadow-xs"
            >
                <Smartphone aria-hidden="true" className="size-4" />
            </Toggle>
        </ToggleGroup>
    );
}
