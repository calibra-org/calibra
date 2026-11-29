import { NotFoundView } from "#/templates/bazaar/views/system";

/** 404 thrown above the route groups (e.g. an unknown locale segment): no chrome, still a way home. */
export default function RootNotFound() {
    return <NotFoundView />;
}
