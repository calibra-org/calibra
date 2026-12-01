import "server-only";
import { type SectionInstance, SITE_SCOPE, zoneSections } from "@calibra/composer";
import { Suspense, type ReactNode } from "react";

import { renderPlan } from "./plan";
import { SectionBoundary } from "./section-boundary";
import type { PageContext, RendererRegistry, ResolvedDesign, SectionRenderer, TemplateKit } from "./types";

/**
 * Renders one dynamic zone of a page from its composition (`page` = `SITE_SCOPE` renders a
 * site-wide zone, e.g. the footer the shop chrome draws on every page). Every section's `load()` starts before
 * anything renders (nothing waterfalls); the first `eager` visible sections are awaited (in the
 * first HTML, like the hand-written pages' above-the-fold part), every later one streams behind
 * its own Suspense boundary with the renderer's skeleton. Each section renders inside a
 * {@link SectionFrame} and a {@link SectionBoundary}.
 */
export async function Zone<Shell>({
    page,
    zone,
    design,
    context,
    renderers,
    kit,
    eager = 3,
}: {
    page: string;
    zone: string;
    design: ResolvedDesign;
    context: PageContext<Shell>;
    renderers: RendererRegistry<Shell>;
    kit: TemplateKit;
    eager?: number;
}) {
    const sections = page === SITE_SCOPE ? (design.document.site?.zones[zone] ?? []) : zoneSections(design.document, page, zone);
    const plan = renderPlan(sections, { eager, edit: design.edit !== null, known: (type) => Object.hasOwn(renderers, type) });
    const loads = plan.map(({ section }) => {
        const renderer = renderers[section.type] as SectionRenderer<Record<string, unknown>, Shell> | undefined;
        return renderer?.load
            ? renderer.load(context, section.settings, section).catch(() => undefined)
            : Promise.resolve(undefined);
    });
    await Promise.all(loads.filter((_, index) => plan[index]!.eager));

    return (
        <>
            {plan.map((item, index) => {
                const renderer = renderers[item.section.type] as SectionRenderer<Record<string, unknown>, Shell>;
                const body = (
                    <SectionBody
                        renderer={renderer}
                        section={item.section}
                        context={context}
                        data={loads[index]!}
                        ordinal={item.ordinal}
                        zone={sections}
                    />
                );
                const Skeleton = renderer.Skeleton;
                return (
                    <SectionFrame
                        key={item.section.id}
                        section={item.section}
                        zone={zone}
                        kit={kit}
                        edit={design.edit !== null}
                        hideMobile={item.hideMobile}
                        hideDesktop={item.hideDesktop}
                    >
                        <SectionBoundary fallback={design.edit ? <kit.ErrorPlaceholder type={item.section.type} /> : null}>
                            {item.eager ? body : <Suspense fallback={Skeleton ? <Skeleton /> : null}>{body}</Suspense>}
                        </SectionBoundary>
                    </SectionFrame>
                );
            })}
        </>
    );
}

async function SectionBody<Shell>({
    renderer,
    section,
    context,
    data,
    ordinal,
    zone,
}: {
    renderer: SectionRenderer<Record<string, unknown>, Shell>;
    section: SectionInstance;
    context: PageContext<Shell>;
    data: Promise<unknown>;
    ordinal: number;
    zone: SectionInstance[];
}) {
    const loaded = await data;
    const Section = renderer.Component;
    return (
        <Section section={section} settings={section.settings} context={context} data={loaded} ordinal={ordinal} zone={zone} />
    );
}

/**
 * The wrapper every section renders in. Its class is the template's `frameClass` (`contents`: no box,
 * so the page's flex gaps are exactly the hand-written page's), plus per-device hiding. The
 * `divider_before` / `divider_after` bands render inside it. In the editor's frame it also carries
 * `data-cmp-id` / `data-cmp-zone` (the frame agent measures and selects by them) and never hides:
 * a hidden section stays selectable (the agent dims it).
 */
export function SectionFrame({
    section,
    zone,
    kit,
    edit,
    hideMobile,
    hideDesktop,
    children,
}: {
    section: SectionInstance;
    zone: string;
    kit: TemplateKit;
    edit: boolean;
    hideMobile: boolean;
    hideDesktop: boolean;
    children: ReactNode;
}) {
    const classes = [kit.frameClass];
    if (!edit && hideMobile) classes.push(kit.hiddenClass.mobile);
    if (!edit && hideDesktop) classes.push(kit.hiddenClass.desktop);
    const editAttrs = edit
        ? {
              "data-cmp-id": section.id,
              "data-cmp-zone": zone,
              "data-cmp-hidden":
                  [hideMobile ? "mobile" : "", hideDesktop ? "desktop" : ""].filter(Boolean).join(" ") || undefined,
          }
        : {};
    return (
        <div className={classes.join(" ")} data-section={section.type} {...editAttrs}>
            {section.settings.divider_before === "band" ? <kit.Divider /> : null}
            {children}
            {section.settings.divider_after === "band" ? <kit.Divider /> : null}
        </div>
    );
}

/**
 * Marks merchant text a renderer shows so the editor can edit it in place: spread the result on the
 * element that renders the field. Outside the editor's frame it adds nothing.
 */
export function editable(context: Pick<PageContext, "edit">, sectionId: string, field: string): { "data-cmp-text"?: string } {
    return context.edit ? { "data-cmp-text": `${sectionId}:${field}` } : {};
}
