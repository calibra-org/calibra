/** Miniatures for a choice shown as picture cards (`look: "cards"`), by the option's `drawing` key. */
export function OptionDrawing({ name }: { name: string | undefined }) {
    if (name === "login_split") {
        return (
            <span
                aria-hidden="true"
                className="grid h-20 grid-cols-2 gap-2 rounded-control border border-border bg-surface p-1.5"
            >
                <span className="flex flex-col justify-center gap-1.5 px-1">
                    <FormLines />
                </span>
                <span className="rounded-sm bg-accent" />
            </span>
        );
    }
    if (name === "login_centered") {
        return (
            <span aria-hidden="true" className="grid h-20 place-items-center rounded-control bg-accent-soft">
                <span className="flex w-16 flex-col gap-1.5 rounded-sm bg-surface p-2 shadow-xs">
                    <FormLines />
                </span>
            </span>
        );
    }
    return null;
}

/** A sign-in form's heading, field and button. */
function FormLines() {
    return (
        <>
            <span className="h-1.5 w-2/3 rounded-full bg-foreground/60" />
            <span className="h-2.5 rounded-sm border border-border-strong" />
            <span className="h-2.5 rounded-sm bg-accent" />
        </>
    );
}
