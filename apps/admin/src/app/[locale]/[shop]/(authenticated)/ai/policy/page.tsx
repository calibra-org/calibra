import { notFound } from "next/navigation";

/**
 * Placeholder until WP-9 builds this page (`docs/mcp.md` §2.4, §9.3). The route exists now so the
 * route table (`routes.ai.*`) and the AI notifications can link here; until then it is the shop's
 * plain "page not found".
 */
export default function Page(): never {
    notFound();
}
