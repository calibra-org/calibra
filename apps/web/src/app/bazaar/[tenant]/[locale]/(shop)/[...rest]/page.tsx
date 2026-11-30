import { notFound } from "next/navigation";

/** Any unmatched path (and the reserved internal-tree guard) renders the shop's own 404 inside the chrome. */
export default function CatchAll() {
    notFound();
}
