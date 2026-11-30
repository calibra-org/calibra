# packages/composer

`@calibra/composer`: the template-agnostic rules of the storefront **Composer** (the on-site customizer) plus each composable template's manifest. Spec: [`apps/web/docs/composer.md`](../../apps/web/docs/composer.md).

- **Consumers:** `apps/api` (authoritative validation on every editor write, normalization of what it serves) and `apps/web` (the rendering runtime in server components, and the lazy editor). Built to `dist/` with tsdown because the API runs compiled JS and cannot load TypeScript from `node_modules`; after a change run `pnpm --filter @calibra/composer build` (turbo's `^build` does it before `build` / `typecheck`).
- **No users or permissions here.** The package never decides who may edit; the API does (any owner of the shop, re-checked on every editor request).
- **Pure only:** no React, no Next, no DOM, no Node-only APIs. No copy either: only message keys (`composer.*`) the web resolves.
- **Exports:**
  - `@calibra/composer` — types (`DesignDocument`, `SectionInstance`, `TemplateManifest`, `FieldDefinition`, …), `validateDocument` (sync: structure, settings, constraints, text + link rules) and `validateDesign` (async: plus tenant references through a `RefResolver`), `normalizeDesign` (read path: never throws, drops what it cannot use), the command set (`applyCommand` / `canApply` and the named wrappers `moveSection`, `insertSection`, …), `runHints`, `checkPlainText`, `normalizeLink`, `newSectionId`, `canonicalJson`, `defaultDesign`.
  - `@calibra/composer/bazaar` — the bazaar manifest (`BAZAAR_MANIFEST`): theme options, pages (`home`, `product`, `listing`), section definitions, default compositions.
  - `@calibra/composer/registry` — `TEMPLATE_MANIFESTS`, `manifestFor(key)`.
- **Adding a section type:** a `SectionDefinition` in the template's page file (`src/templates/<key>/*.ts`), its key in the zone's `accepts`, and a renderer in the web's `templates/<key>/composer/registry.ts` (a web test fails until both exist for every rendered page). Settings are plain `FieldDefinition` data: validation, defaults and the editor's form derive from them.
- **Links:** the `link` field kind and slide links store a structured link from [`@calibra/links`](../links) (legacy strings are read into one by `coerceLink`). The validator collects every referenced row in `refs.links`; `validateDesign` asks `RefResolver.links` which exist in the shop (`link_not_found` error) and which shoppers can open (`link_unpublished` warning). Renderers resolve them with `resolveHref` from the design's `refs.links`.
- **Errors vs warnings:** an error rejects a write (422 `E_COMPOSER_INVALID` with `{ code, path }` issues); a warning is saved and surfaces as a hint. Unknown setting keys are dropped, never rejected.
- **Tests:** `pnpm --filter @calibra/composer test` (vitest, next to the source).
