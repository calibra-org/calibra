import { PdpViewerSeed } from "#/lib/client/use-pdp-viewer";
import { loadProductViewer } from "#/lib/page-models/product";

/**
 * The product page's viewer as a `<Suspense>` hole of the cached page (docs/performance.md §3.6):
 * who is looking (signed in, name and email for the review and alert forms), their alerts on this
 * product and their review votes. It reads the session cookie, so it renders per request and seeds
 * the query cache the buy box, the alert sheet and the reviews read (`usePdpViewer`). A guest costs
 * no API call.
 */
export async function PdpViewerHole({ productId, votes = true }: { productId: number; votes?: boolean }) {
    const viewer = await loadProductViewer(productId, { votes });
    return <PdpViewerSeed productId={productId} viewer={viewer} />;
}
