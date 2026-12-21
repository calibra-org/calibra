/** Three dots that pulse while the agent types (still under reduced motion). */
export function TypingDots() {
    return (
        <span aria-hidden="true" className="inline-flex gap-0.5">
            {[0, 1, 2].map((dot) => (
                <span
                    key={dot}
                    className="size-1 rounded-full bg-current motion-safe:animate-pulse"
                    style={{ animationDelay: `${dot * 160}ms` }}
                />
            ))}
        </span>
    );
}
