/**
 * shadcn CLI expects a `cn` export at `@/lib/utils`. We re-export the operator panels' composer from
 * `@raayti/panel-kit/cn` (`@raayti/shared`'s `cn` taught the panel type scale, so `text-ui
 * text-muted-foreground` keeps both classes). Defining `cn` here would silently diverge.
 */
export { cn } from "@raayti/panel-kit/cn";
