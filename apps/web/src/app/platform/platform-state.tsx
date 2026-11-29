import type { ReactNode } from "react";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

type StateKey = "notFound" | "unavailable" | "misrouted";

/** One bilingual platform state card (shop not found / closed / misrouted). */
export function PlatformState({ state, icon }: { state: StateKey; icon: ReactNode }) {
    const faTitle = fa.platform[`${state}Title`];
    const faBody = fa.platform[`${state}Body`];
    const enTitle = en.platform[`${state}Title`];
    const enBody = en.platform[`${state}Body`];
    return (
        <main className="w-full max-w-lg rounded-[2rem] border border-border bg-surface p-8 text-center shadow-(--shadow-lift) sm:p-12">
            <div className="mx-auto mb-6 grid size-20 place-items-center rounded-full bg-accent-soft text-accent">{icon}</div>
            <h1 className="text-2xl font-extrabold text-foreground">{faTitle}</h1>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">{faBody}</p>
            <div lang="en" dir="ltr" className="mt-8 border-t border-border pt-6">
                <h2 className="text-lg font-bold text-foreground">{enTitle}</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{enBody}</p>
            </div>
        </main>
    );
}
