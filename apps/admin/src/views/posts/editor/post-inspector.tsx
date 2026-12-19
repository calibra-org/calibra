"use client";

import type { PostDocument } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { useCallback, useRef } from "react";

import { useEditingLocale } from "#/components/localized";
import { findFieldElement, revealField } from "#/components/record/record-form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { FileText, Search } from "#/icons";
import type { SlugState } from "#/lib/pages/page-helpers";
import { outlineHeadings, postStats } from "#/lib/posts/post-text";
import type { PublishBlockerCode, PublishWarning, PublishWarningCode } from "#/lib/posts/publish-warnings";
import type { SeoCheckId } from "#/lib/posts/seo-checks";
import type { AdminPost } from "#/lib/queries/posts";
import type { TeamMember } from "#/lib/queries/team";
import { cn } from "#/lib/utils";

import { INSPECTOR_PANEL } from "./inspector-section";
import type { InspectorAccess } from "./inspector/access";
import { AdvancedGroup } from "./inspector/advanced-group";
import { CoverSlot } from "./inspector/cover-slot";
import { ExcerptGroup } from "./inspector/excerpt-group";
import { LinkedFrom } from "./inspector/linked-from";
import { OrganizeGroup } from "./inspector/organize-group";
import { PostHealth } from "./inspector/post-health";
import { PostProducts } from "./inspector/post-products";
import { PublishZone } from "./inspector/publish-zone";
import { ShareTab, usePostSeoChecks } from "./inspector/share-tab";
import type { PublishChoice } from "./publish-dialog";

export type { InspectorAccess } from "./inspector/access";

/** The inspector's two tabs: the post's own settings, and how it shows in search and when shared. */
export type InspectorTab = "post" | "share";

/** Where each readiness item is fixed: its tab and the form field to reveal (in the editing language). */
const FIX_TARGETS: Partial<Record<PublishWarningCode, { tab: InspectorTab; field: (locale: string) => string }>> = {
    noCover: { tab: "post", field: () => "cover" },
    shortExcerpt: { tab: "post", field: (locale) => `excerpt.${locale}` },
    noCategory: { tab: "post", field: () => "categoryIds" },
    noSeoDescription: { tab: "share", field: (locale) => `seoDescription.${locale}` },
};

/** Where each fixable SEO check is fixed (the body's checks jump to a block instead). */
const SEO_FIELDS: Partial<Record<SeoCheckId, { tab: InspectorTab; field: (locale: string) => string }>> = {
    keywordSet: { tab: "share", field: (locale) => `focusKeyword.${locale}` },
    keywordInTitle: { tab: "share", field: (locale) => `seoTitle.${locale}` },
    metaDescription: { tab: "share", field: (locale) => `seoDescription.${locale}` },
    keywordInSlug: { tab: "share", field: () => "slug" },
};

/** How many frames a fix waits for its tab to render the field before it gives up. */
const FIX_ATTEMPTS = 10;

export interface PostInspectorProps {
    post: AdminPost;
    access: InspectorAccess;
    /** The shop's team (admin and up); `undefined` for staff, who cannot list it. */
    members: TeamMember[] | undefined;
    errors: Record<string, string>;
    slugState: SlugState;
    onSlugState: (state: SlugState) => void;
    tab: InspectorTab;
    onTabChange: (tab: InspectorTab) => void;
    /** The body as of the last pause in typing. */
    document: PostDocument;
    /** The post title in the editing language, as typed. */
    title: string;
    /** Scroll the body to the top-level block at this index (the outline, the readiness items). */
    onJump: (block: number) => void;
    /** Run the Persian typography fixer over the body (the checklist's «اصلاح»). */
    onFixTypography: () => void;
    /** The readiness checks over the form as typed and the body (the publish dialog lists the same). */
    warnings: readonly PublishWarning[];
    /** What the API refuses to publish (no title, an empty body), listed first in red. */
    blockers: readonly PublishBlockerCode[];
    /** Goes to what fixes a blocker (the title, the body). */
    onFixBlocker: (code: PublishBlockerCode) => void;
    pendingPublish: PublishChoice | null;
    onPendingPublishChange: (choice: PublishChoice | null) => void;
    onOpenPublish: () => void;
    addressUrl: string | null;
    liveUrl: string | null;
}

/**
 * The post editor's inspector (blog spec §5.3): the publish zone on top («انتشار»: status, when it
 * goes live, visibility, pin, address, author, readiness), then two sticky tabs. «نوشته»: the
 * featured image, the excerpt, categories and tags, the products the body shows, the places that
 * link here, and «پیشرفته» (the draft's numbers and outline). «جست‌وجو و اشتراک»: the search
 * preview and fields, the link card, indexing and the SEO checklist. Its fields belong to the page's
 * meta form; the body and title autosave separately. Staff editing a live or scheduled post see
 * every field but the focus keyword read-only. `document` is the body as of the last pause in
 * typing, so the previews and checks never serialize per keystroke.
 */
export function PostInspector({
    post,
    access,
    members,
    errors,
    slugState,
    onSlugState,
    tab,
    onTabChange,
    document,
    title,
    onJump,
    onFixTypography,
    warnings,
    blockers,
    onFixBlocker,
    pendingPublish,
    onPendingPublishChange,
    onOpenPublish,
    addressUrl,
    liveUrl,
}: PostInspectorProps) {
    const t = useTranslations("PostEditor");
    const { editingLocale } = useEditingLocale();
    const rootRef = useRef<HTMLDivElement>(null);
    const locked = access.metaLocked || access.trashed;

    const seoChecks = usePostSeoChecks(post, document, title);
    const seoSuggestions = seoChecks.filter((check) => check.status === "warn").length;

    /** Switch to `tab`, open what hides the field at `path`, scroll to it and focus it. */
    const reveal = useCallback(
        (tab: InspectorTab, path: string) => {
            onTabChange(tab);
            const attempt = (left: number) => {
                const root = rootRef.current;
                const element = root === null ? null : findFieldElement(root, path);
                if (element !== null) {
                    revealField(element);
                    return;
                }
                if (left > 0) requestAnimationFrame(() => attempt(left - 1));
            };
            requestAnimationFrame(() => attempt(FIX_ATTEMPTS));
        },
        [onTabChange],
    );

    /** The first image without alt text, or the first heading that skips a level, in the body. */
    const jumpToBodyIssue = useCallback(
        (issue: "alt" | "heading" | "firstHeading" | "intro") => {
            if (issue === "intro") return onJump(0);
            if (issue === "alt") {
                const block = postStats(document, editingLocale).firstImageWithoutAlt;
                if (block !== null) onJump(block);
                return;
            }
            const headings = outlineHeadings(document);
            const heading = issue === "heading" ? headings.find((entry) => entry.skipped) : headings[0];
            if (heading !== undefined) onJump(heading.block);
        },
        [document, editingLocale, onJump],
    );

    /** A readiness item: switch to its tab, open what hides its field, focus it; a body check jumps to the block. */
    const fix = useCallback(
        (code: PublishWarningCode) => {
            if (code === "imagesWithoutAlt") return jumpToBodyIssue("alt");
            if (code === "headingOrder") return jumpToBodyIssue("heading");
            const target = FIX_TARGETS[code];
            if (target !== undefined) reveal(target.tab, target.field(editingLocale));
        },
        [editingLocale, jumpToBodyIssue, reveal],
    );

    /** A failing SEO check: its field, or the block of the body it is about. */
    const fixSeo = useCallback(
        (id: SeoCheckId) => {
            if (id === "imageAlt") return jumpToBodyIssue("alt");
            if (id === "headingSkipped") return jumpToBodyIssue("heading");
            if (id === "headingH2First") return jumpToBodyIssue("firstHeading");
            if (id === "keywordInIntro") return jumpToBodyIssue("intro");
            const target = SEO_FIELDS[id];
            if (target !== undefined) reveal(target.tab, target.field(editingLocale));
        },
        [editingLocale, jumpToBodyIssue, reveal],
    );

    return (
        <div
            ref={rootRef}
            className={cn(
                INSPECTOR_PANEL,
                "flex flex-col",
                /** A jump (a readiness item, a failed save) lands below the sticky record header and the tabs. */
                "[&_*]:scroll-mt-[calc(var(--record-header-height,4rem)+3rem)] xl:[&_*]:scroll-mt-14",
            )}
        >
            <PublishZone
                post={post}
                access={access}
                members={members}
                errors={errors}
                slugState={slugState}
                onSlugState={onSlugState}
                pendingPublish={pendingPublish}
                onPendingPublishChange={onPendingPublishChange}
                onOpenPublish={onOpenPublish}
                addressUrl={addressUrl}
                liveUrl={liveUrl}
                health={
                    access.trashed ? undefined : (
                        <PostHealth
                            warnings={warnings}
                            blockers={blockers}
                            seoSuggestions={seoSuggestions}
                            onFix={fix}
                            onFixBlocker={onFixBlocker}
                            onOpenSeo={() => onTabChange("share")}
                        />
                    )
                }
            />
            <Tabs
                variant="line"
                value={tab}
                onValueChange={(next) => onTabChange(next as InspectorTab)}
                className="flex flex-col gap-0 [--tabs-rule:var(--sidebar-border)]"
            >
                <TabsList
                    aria-label={t("inspector.label")}
                    withBorder={{ className: "sticky top-(--record-header-height) z-10 bg-background xl:top-0" }}
                    className="w-full px-5"
                >
                    <TabsTrigger value="post" className="flex-1" data-testid="post-tab-post">
                        <FileText className="size-3.5" aria-hidden="true" />
                        {t("inspector.post")}
                    </TabsTrigger>
                    <TabsTrigger value="share" className="flex-1" data-testid="post-tab-share">
                        <Search className="size-3.5" aria-hidden="true" />
                        {t("inspector.share")}
                    </TabsTrigger>
                </TabsList>

                {/** Each panel starts with a field, so the panel itself is no extra tab stop (WAI-ARIA tabs). */}
                <TabsContent value="post" tabIndex={-1} className="flex flex-col">
                    <CoverSlot locked={locked} errors={errors} />
                    <ExcerptGroup document={document} locked={locked} errors={errors} />
                    <OrganizeGroup postId={post.id} locked={locked} errors={errors} />
                    <PostProducts document={document} />
                    <LinkedFrom postId={post.id} />
                    <AdvancedGroup post={post} document={document} onJump={onJump} />
                </TabsContent>

                <TabsContent value="share" tabIndex={-1} className="flex flex-col">
                    <ShareTab
                        post={post}
                        access={access}
                        errors={errors}
                        document={document}
                        title={title}
                        checks={seoChecks}
                        onCheck={fixSeo}
                        onFixTypography={onFixTypography}
                    />
                </TabsContent>
            </Tabs>
        </div>
    );
}
