"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { ProviderLogo } from "#/components/ui/provider-logo";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";

export interface ClientTab {
    /** The client's provider-logo code (`claude`, `cursor`, …). */
    id: string;
    /** The client's product name (never translated). */
    name: string;
    panel: ReactNode;
}

/**
 * The guide's app picker: one tab per MCP client, each with the app's official logo, over a panel
 * of server-rendered steps. Only the selection lives here; the steps and snippets are rendered on
 * the server (shiki never reaches the browser).
 */
export function ClientTabs({ tabs, initial }: { tabs: ClientTab[]; initial?: string }) {
    const t = useTranslations("ai.connect");
    const [value, setValue] = useState(initial ?? tabs[0]?.id ?? "");
    return (
        <Tabs value={value} onValueChange={(next) => setValue(String(next))} className="gap-5">
            <div className="-mx-1 overflow-x-auto px-1 pb-1">
                <TabsList aria-label={t("clientsLabel")} className="w-max">
                    {tabs.map((tab) => (
                        <TabsTrigger key={tab.id} value={tab.id} className="gap-2 px-3" data-testid={`ai-client-${tab.id}`}>
                            <ProviderLogo code={tab.id} size="sm" />
                            <span dir="ltr">{tab.name}</span>
                        </TabsTrigger>
                    ))}
                </TabsList>
            </div>
            {tabs.map((tab) => (
                <TabsContent key={tab.id} value={tab.id}>
                    {tab.panel}
                </TabsContent>
            ))}
        </Tabs>
    );
}
