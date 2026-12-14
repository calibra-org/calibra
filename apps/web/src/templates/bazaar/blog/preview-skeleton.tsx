import { Container } from "../ui/layout";

/** The post preview's place while its draft loads: the head, cover and first lines in their final geometry. */
export function PostPreviewSkeleton() {
    return (
        <Container className="flex flex-col gap-6 py-4 lg:py-6" aria-busy="true">
            <div className="mx-auto flex w-full max-w-[68ch] flex-col gap-3">
                <div className="h-6 w-20 animate-pulse rounded-pill bg-muted" />
                <div className="h-9 w-4/5 animate-pulse rounded-control bg-muted" />
                <div className="h-5 w-3/5 animate-pulse rounded-control bg-muted" />
            </div>
            <div className="mx-auto aspect-[16/9] w-full max-w-4xl animate-pulse rounded-card bg-muted" />
            <div className="mx-auto flex w-full max-w-[68ch] flex-col gap-3">
                {[0, 1, 2, 3].map((line) => (
                    <div key={line} className="h-5 w-full animate-pulse rounded-control bg-muted" />
                ))}
            </div>
        </Container>
    );
}
