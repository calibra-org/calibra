"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTranslations } from "next-intl";
import { parseAsStringEnum, useQueryState } from "nuqs";
import { type ReactNode, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Button, IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { AlertTriangle, MoreHorizontal, Plus } from "#/icons";
import { type AiConnectionScope, useAiPolicy } from "#/lib/queries/ai";
import { useCan, useShop } from "#/lib/shop/shop-context";
import { AiSectionTabs } from "#/views/ai/ai-section-tabs";
import { GuideCard, GuideDisclosure } from "#/views/ai/connect/guide-card";
import { CreateTokenDialog } from "#/views/ai/tokens/create-token-dialog";
import { tokenAccessOptions } from "#/views/ai/tokens/token-model";

import { ConnectionsList } from "./connections-list";
import { DisconnectAllDialog } from "./disconnect-all-dialog";

const TABS = ["apps", "tokens"] as const;
type AiTab = (typeof TABS)[number];

const tabParser = parseAsStringEnum<AiTab>([...TABS]).withDefault("apps");

/**
 * The shop's AI page (`docs/mcp.md` §2.4, §4.3): connected apps and personal tokens, each a tab
 * (`?tab=tokens` links straight to tokens) in a segmented switch under the section's link tabs. Every member sees their own; `ai.manage` switches to
 * everyone's. The one primary creates a personal token; the owner (`ai.policy`) can disconnect
 * everything from the overflow menu, behind a re-auth. Each tab leads with its guide (per-client
 * steps and snippets, server-rendered by the page) while it is empty, and folds it under the list
 * once something is connected.
 */
export function AiConnectionsView({ connectGuide, tokenGuide }: { connectGuide: ReactNode; tokenGuide: ReactNode }) {
    const t = useTranslations("ai.connections");
    const connect = useTranslations("ai.connect");
    const { membership } = useShop();
    const canManage = useCan("ai.manage");
    const canDisconnectAll = useCan("ai.policy");
    const policy = useAiPolicy();
    const [tab, setTab] = useQueryState("tab", tabParser);
    const [scope, setScope] = useState<AiConnectionScope>("mine");
    const [creating, setCreating] = useState<"new" | null>(null);
    const [disconnectingAll, setDisconnectingAll] = useState<"all" | null>(null);

    const accessOptions = tokenAccessOptions(membership.role, policy.data);
    const canCreate = accessOptions.length > 0;
    const listScope: AiConnectionScope = canManage ? scope : "mine";

    const createButton = (
        <Button
            variant="primary"
            size="sm"
            disabled={!canCreate}
            onClick={() => setCreating("new")}
            data-testid="ai-token-create"
        >
            <Plus aria-hidden="true" />
            {t("tokens.create")}
        </Button>
    );

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                overflow={
                    canDisconnectAll ? (
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <IconButton variant="ghost" size="sm" aria-label={t("more")}>
                                        <MoreHorizontal aria-hidden="true" />
                                    </IconButton>
                                }
                            />
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem variant="danger" onClick={() => setDisconnectingAll("all")}>
                                    {t("disconnectAll.action")}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    ) : undefined
                }
                primaryAction={createButton}
            />
            <AiSectionTabs />
            {policy.data?.enabled === false && (
                <p className="flex items-start gap-2 rounded-md bg-warning-subtle px-3 py-2 text-ui text-warning">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>{t("aiOff")}</span>
                </p>
            )}
            <Tabs value={tab} onValueChange={(value) => void setTab(value as AiTab)} className="gap-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <TabsList>
                        {TABS.map((key) => (
                            <TabsTrigger key={key} value={key}>
                                {t(`tabs.${key}`)}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                    {canManage && (
                        <SegmentedControl<AiConnectionScope>
                            size="sm"
                            value={scope}
                            onValueChange={setScope}
                            aria-label={t("scope.label")}
                        >
                            <SegmentedControlItem value="mine">{t("scope.mine")}</SegmentedControlItem>
                            <SegmentedControlItem value="all">{t("scope.all")}</SegmentedControlItem>
                        </SegmentedControl>
                    )}
                </div>
                <TabsContent value="apps">
                    <ConnectionsList
                        kind="oauth"
                        scope={listScope}
                        whenEmpty={
                            <GuideCard
                                kind="apps"
                                title={connect("title")}
                                description={connect("description")}
                                note={listScope === "all" ? t("apps.empty.all") : undefined}
                            >
                                {connectGuide}
                            </GuideCard>
                        }
                        after={<GuideDisclosure label={connect("titleMore")}>{connectGuide}</GuideDisclosure>}
                    />
                </TabsContent>
                <TabsContent value="tokens">
                    <ConnectionsList
                        kind="personal"
                        scope={listScope}
                        whenEmpty={
                            <GuideCard
                                kind="tokens"
                                title={connect("tokens.title")}
                                description={connect("tokens.description")}
                                note={listScope === "all" ? t("tokens.empty.all") : undefined}
                            >
                                {tokenGuide}
                            </GuideCard>
                        }
                        after={<GuideDisclosure label={connect("tokens.title")}>{tokenGuide}</GuideDisclosure>}
                    />
                </TabsContent>
            </Tabs>
            <OverlayTarget target={creating}>
                {(_, { open }) => (
                    <CreateTokenDialog open={open} accessOptions={accessOptions} onClose={() => setCreating(null)} />
                )}
            </OverlayTarget>
            <OverlayTarget target={disconnectingAll}>
                {(_, { open }) => <DisconnectAllDialog open={open} onClose={() => setDisconnectingAll(null)} />}
            </OverlayTarget>
        </div>
    );
}
