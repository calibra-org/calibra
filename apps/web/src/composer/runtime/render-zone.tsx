import "server-only";
import { type SectionInstance, SITE_SCOPE, zoneSections } from "@raayti/composer";
import { Suspense, type ReactNode } from "react";

import { renderPlan } from "./plan";
import { SectionBoundary } from "./section-boundary";
import type { PageContext, RendererRegistry, ResolvedDesign, SectionRenderer, TemplateKit } from "./types";

/**
 * What a section shows while its data is on the way. A page that wants loading states drawn from its
 * real design gives the zone one entry per section type ({@link ZoneLoading}).
 */
export interface SectionLoading<Shell = unknown, Data = unknown, Shape = unknown> {
    /**
     * Whether this section waits for its loader at all (default: whenever its renderer has one). A
     * banner section whose slides are in the design has everything it shows: it renders at once.
     */
    waits?: (settings: Record<string, unknown>, context: PageContext<Shell>) => boolean;
    /**
     * The few plain facts that decide the section's size and wording (how many cards, which rows
     * they carry, its title), read from the same data the section renders. `null` = it renders nothing.
     */
    shape?: (args: Omit<LoadingArgs<Shell>, "announce"> & { data: Data }) => Shape | null;
    /** The placeholder, in the section's exact geometry. `shape` is `undefined` while it is not known. */
    Skeleton: (props: LoadingArgs<Shell> & { shape: Shape | undefined }) => ReactNode;
}

interface LoadingArgs<Shell> {
    section: SectionInstance;
    settings: Record<string, unknown>;
    context: PageContext<Shell>;
    ordinal: number;
    zone: SectionInstance[];
    /** The page's first placeholder: it carries the one "loading" text for screen readers. */
    announce: boolean;
}

/** Section id → its shape (`null`: renders nothing). A missing id is a shape nobody knows yet. */
export type ZoneShapes = Readonly<Record<string, unknown>>;

export interface ZoneLoading<Shell = unknown> {
    /** Keyed by section type. */
    sections: Readonly<Record<string, SectionLoading<Shell>>>;
    shapes: ZoneShapes | null;
}

/** Whether a section's content depends on its loader. */
function waitsForData<Shell>(
    section: SectionInstance,
    renderer: SectionRenderer<Record<string, unknown>, Shell> | undefined,
    loading: SectionLoading<Shell> | undefined,
    context: PageContext<Shell>,
): boolean {
    if (!renderer?.load) return false;
    return loading?.waits?.(section.settings, context) ?? true;
}

/**
 * The shape of every section of a zone that waits for data, from that data. Serializable, so a page
 * can cache it per shop and draw exact placeholders before the data itself is read.
 */
export async function zoneShapes<Shell>({
    sections,
    context,
    renderers,
    loading,
}: {
    sections: SectionInstance[];
    context: PageContext<Shell>;
    renderers: RendererRegistry<Shell>;
    loading: ZoneLoading<Shell>["sections"];
}): Promise<ZoneShapes> {
    const plan = renderPlan(sections, { eager: 0, edit: false, known: (type) => Object.hasOwn(renderers, type) });
    const shapes: Record<string, unknown> = {};
    await Promise.all(
        plan.map(async ({ section, ordinal }) => {
            const renderer = renderers[section.type];
            const own = loading[section.type];
            if (!renderer?.load || !own?.shape || !waitsForData(section, renderer, own, context)) return;
            const data = await renderer.load(context, section.settings, section).catch(() => undefined);
            if (data === undefined) return;
            shapes[section.id] = own.shape({ data, section, settings: section.settings, context, ordinal, zone: sections });
        }),
    );
    return shapes;
}

/**
 * Renders one dynamic zone of a page from its composition (`page` = `SITE_SCOPE` renders a
 * site-wide zone, e.g. the footer the shop chrome draws on every page). Every section's `load()` starts before
 * anything renders (nothing waterfalls); the first `eager` visible sections are awaited (in the
 * first HTML, like the hand-written pages' above-the-fold part), every later one streams behind
 * its own Suspense boundary with the renderer's skeleton. Each section renders inside a
 * {@link SectionFrame} and a {@link SectionBoundary}.
 *
 * With `loading` the page is never held back and never shows a placeholder it does not need: a
 * section that waits for nothing renders in place, every other one streams behind the skeleton
 * drawn from its own settings and shape, and one known to be empty reserves nothing. `eager` does
 * not apply then.
 */
export async function Zone<Shell>({
    page,
    zone,
    design,
    context,
    renderers,
    kit,
    eager = 3,
    loading,
}: {
    page: string;
    zone: string;
    design: ResolvedDesign;
    context: PageContext<Shell>;
    renderers: RendererRegistry<Shell>;
    kit: TemplateKit;
    eager?: number;
    loading?: ZoneLoading<Shell>;
}) {
    const sections = page === SITE_SCOPE ? (design.document.site?.zones[zone] ?? []) : zoneSections(design.document, page, zone);
    const plan = renderPlan(sections, { eager, edit: design.edit !== null, known: (type) => Object.hasOwn(renderers, type) });
    const waits = plan.map(({ section }) =>
        waitsForData(section, renderers[section.type], loading?.sections[section.type], context),
    );
    const loads = plan.map(({ section }, index) => {
        const renderer = renderers[section.type] as SectionRenderer<Record<string, unknown>, Shell> | undefined;
        return renderer?.load && waits[index]
            ? renderer.load(context, section.settings, section).catch(() => undefined)
            : Promise.resolve(undefined);
    });
    /** With `loading` nothing is awaited here: whatever has no data to wait for is already in place. */
    const inPlace = (index: number) => (loading ? !waits[index] : plan[index]!.eager);
    if (!loading) await Promise.all(loads.filter((_, index) => plan[index]!.eager));
    const firstStreamed = plan.findIndex((_, index) => !inPlace(index));

    return (
        <>
            {plan.map((item, index) => {
                const { section, ordinal } = item;
                const renderer = renderers[section.type] as SectionRenderer<Record<string, unknown>, Shell>;
                const body = (
                    <SectionBody
                        renderer={renderer}
                        section={section}
                        context={context}
                        data={waits[index] ? loads[index]! : undefined}
                        ordinal={ordinal}
                        zone={sections}
                    />
                );
                return (
                    <SectionFrame
                        key={section.id}
                        section={section}
                        zone={zone}
                        kit={kit}
                        edit={design.edit !== null}
                        hideMobile={item.hideMobile}
                        hideDesktop={item.hideDesktop}
                    >
                        <SectionBoundary fallback={design.edit ? <kit.ErrorPlaceholder type={section.type} /> : null}>
                            {inPlace(index) ? (
                                body
                            ) : (
                                <Suspense
                                    fallback={
                                        <SectionPlaceholder
                                            renderer={renderer}
                                            loading={loading}
                                            section={section}
                                            settings={section.settings}
                                            context={context}
                                            ordinal={ordinal}
                                            zone={sections}
                                            announce={index === firstStreamed}
                                        />
                                    }
                                >
                                    {body}
                                </Suspense>
                            )}
                        </SectionBoundary>
                    </SectionFrame>
                );
            })}
        </>
    );
}

/** A streamed section's fallback: the page's own loading state for it, else the renderer's skeleton. */
function SectionPlaceholder<Shell>({
    renderer,
    loading,
    ...args
}: LoadingArgs<Shell> & {
    renderer: SectionRenderer<Record<string, unknown>, Shell>;
    loading: ZoneLoading<Shell> | undefined;
}) {
    const own = loading?.sections[args.section.type];
    if (own) {
        const shape = loading?.shapes?.[args.section.id];
        return shape === null ? null : <own.Skeleton {...args} shape={shape} />;
    }
    const { Skeleton } = renderer;
    return Skeleton ? <Skeleton /> : null;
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
    /** `undefined` for a section that loads nothing: it renders without waiting a tick. */
    data: Promise<unknown> | undefined;
    ordinal: number;
    zone: SectionInstance[];
}) {
    const loaded = data ? await data : undefined;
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
