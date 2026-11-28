"use client";

/**
 * A composable, schemaless filter panel modelled on Noctis's `Filters`: a rail of facet categories
 * beside a detail pane of their controls, over a headless serializable state core.
 *
 * `Filters.Root` renders no DOM — it owns the draft/applied state and shares it with the composed
 * parts. Everything visible is composed, so adding a facet is a `RailItem` plus a `Facet`, never a
 * schema edit.
 *
 * @example
 * ```tsx
 * <Filters.Root value={rules} onValueChange={setRules}>
 *   <Filters.Menu defaultFacet="type">
 *     <Filters.MenuTrigger>
 *       <Filters.TriggerIcon />
 *       <Filters.TriggerLabel>Filter</Filters.TriggerLabel>
 *       <Filters.Count />
 *     </Filters.MenuTrigger>
 *     <Filters.MenuPanel label="Filters">
 *       <div className="flex">
 *         <Filters.Rail label="Categories">
 *           <Filters.RailItem facet="type">
 *             <Filters.RailItem.Label>Type</Filters.RailItem.Label>
 *             <Filters.RailItem.Count />
 *           </Filters.RailItem>
 *         </Filters.Rail>
 *         <Filters.Detail label="Options">
 *           <Filters.Facet facet="type">
 *             <Filters.CheckboxOptions>
 *               <Filters.Option value="simple" label="Simple" />
 *             </Filters.CheckboxOptions>
 *           </Filters.Facet>
 *         </Filters.Detail>
 *       </div>
 *     </Filters.MenuPanel>
 *   </Filters.Menu>
 * </Filters.Root>
 * ```
 */
import { type ReactElement, type ReactNode, type Ref, useImperativeHandle, useMemo } from "react";

import { FiltersBoolean } from "./facets/boolean";
import { FiltersFacet } from "./facets/facet";
import { FiltersCheckboxOptions, FiltersEmpty, FiltersOptionCompound, FiltersRadioOptions } from "./facets/options";
import { FiltersSearch } from "./facets/search";
import { useFacet } from "./facets/use-facet";
import { FiltersConfigProvider, FiltersStateProvider } from "./filters.context";
import type { FilterState } from "./filters.model";
import { type ApplyMode, type ChangeDetails, type FiltersHandle, useFiltersStore } from "./filters.state";
import { FiltersDetail } from "./shell/detail";
import { FiltersApply, FiltersClear, FiltersFooter, FiltersRevert, FiltersSpacer, FiltersSummary } from "./shell/footer";
import {
    FiltersCount,
    FiltersMenu,
    FiltersMenuPanel,
    FiltersMenuTrigger,
    FiltersTriggerIcon,
    FiltersTriggerLabel,
} from "./shell/menu";
import { FiltersRail, FiltersRailItemCompound } from "./shell/rail";

/** Props for `Filters.Root`. */
export interface FiltersRootProps {
    /** Controlled applied state. Mutually exclusive with `defaultValue`. */
    value?: FilterState;
    /** Initial applied state for the uncontrolled path. */
    defaultValue?: FilterState;
    /** Fires when the applied state commits — the controlled-value callback. */
    onValueChange?: (next: FilterState, details: ChangeDetails) => void;
    /** Fires whenever the draft changes (live edit notifications). */
    onFiltersChange?: (draft: FilterState, details: ChangeDetails) => void;
    /** Fires when `apply()` commits the draft. */
    onApply?: (applied: FilterState) => void;
    /** Whether every edit commits immediately, or only an explicit `apply()` does. @default "immediate" */
    applyMode?: ApplyMode;
    children?: ReactNode;
    /** Imperative handle for read-now / apply / reset / clear. */
    ref?: Ref<FiltersHandle>;
}

/** The headless provider that owns the state and shares it with the composed parts. Renders no DOM. */
function FiltersRoot({
    value,
    defaultValue,
    onValueChange,
    onFiltersChange,
    onApply,
    applyMode,
    ref,
    children,
}: FiltersRootProps): ReactElement {
    const store = useFiltersStore({ value, defaultValue, onValueChange, onFiltersChange, onApply, applyMode });
    const config = useMemo(() => ({ actions: store.actions, meta: store.meta }), [store.actions, store.meta]);

    const { getSnapshot, actions } = store;
    useImperativeHandle(
        ref,
        (): FiltersHandle => ({
            getState: getSnapshot,
            apply: actions.apply,
            reset: actions.reset,
            clear: actions.clear,
        }),
        [getSnapshot, actions],
    );

    return (
        <FiltersConfigProvider value={config}>
            <FiltersStateProvider value={store.state}>{children}</FiltersStateProvider>
        </FiltersConfigProvider>
    );
}

export const Filters = {
    Root: FiltersRoot,
    // Shell.
    Menu: FiltersMenu,
    MenuTrigger: FiltersMenuTrigger,
    TriggerIcon: FiltersTriggerIcon,
    TriggerLabel: FiltersTriggerLabel,
    Count: FiltersCount,
    MenuPanel: FiltersMenuPanel,
    Rail: FiltersRail,
    RailItem: FiltersRailItemCompound,
    Detail: FiltersDetail,
    Facet: FiltersFacet,
    Footer: FiltersFooter,
    Spacer: FiltersSpacer,
    Summary: FiltersSummary,
    Clear: FiltersClear,
    Revert: FiltersRevert,
    Apply: FiltersApply,
    // Controls.
    CheckboxOptions: FiltersCheckboxOptions,
    RadioOptions: FiltersRadioOptions,
    Option: FiltersOptionCompound,
    Search: FiltersSearch,
    Boolean: FiltersBoolean,
    Empty: FiltersEmpty,
};

export { useFacet };
