# UI/UX source map

This map records Next AI Draw.io's product routes, states and control ownership
from the current source checkout. The full route/state inventory is in
[`ui-routes.json`](ui-routes.json). Every route remains `qa=not-run` and the
overall acceptance status is `pending` until the coordinated integration gate.

## Base contract and pins

- [Base UI/UX Standard at the OpenDesign Base source pin](https://github.com/FerrPOINT/services-base/blob/bfdcd632cb593aba4a3851a38baf78ee0c9f5572/docs/platform/UI_UX_STANDARD.md)
- [Base UI/UX map template at the same pin](https://github.com/FerrPOINT/services-base/blob/bfdcd632cb593aba4a3851a38baf78ee0c9f5572/docs/templates/UI_UX_MAP_TEMPLATE.md)
- [Base route inventory JSON template at the same pin](https://github.com/FerrPOINT/services-base/blob/bfdcd632cb593aba4a3851a38baf78ee0c9f5572/docs/templates/UI_ROUTES_TEMPLATE.json)
- This product consumes the UI archive from OpenDesign commit [`4e2cf5a79e4a256ed8530386eb6167d97712df0a`](https://github.com/FerrPOINT/open-design/commit/4e2cf5a79e4a256ed8530386eb6167d97712df0a), fingerprint `d84fe5020dee900518fe13bc65fc94d90e34dab4875f0a432bb90ef9469aa72c`.

Base owns the shared `Button`, `Select`, their visual tokens and minimum hit
targets. Product state, options, permissions, model actions, saving and file
loading remain in Next AI Draw.io. The touched product files now import Base
controls through `@pdlc/ui/ui`; the unused local Button and Select copies were
removed. `IconButton` remains a product tooltip composition over Base Button;
its hit area, palette, hover and focus stay with Base, while layout and icon
artwork remain product-owned.
The workspace shell brand mark uses Base `BrandingMark size="shell"` with the
published Admin branding document and the active theme.

## Control changes

Source inspection found 32 px controls in the workspace chrome, composer,
model picker, settings, saved diagram menu, comparison actions, feedback form
and selection toolbar. Those consumers now use Base Button/Select/Input sizing:
40 px on desktop and the Base 44 px minimum on narrow screens. This covers
Settings and documentation actions, model/Add/Configure actions, send/stop,
opening a `.drawio` file, settings tab and choice controls, searchable model
rows, comparison arrows, selection actions, saved-prompt pin/edit/duplicate/
delete actions, validation-card expand/improve actions and feedback send.
Saved-prompt actions now use the pinned Base icon-button sizing; the pin exposes
`aria-pressed`, and delete uses the Base destructive outline variant. Validation
details expose `aria-expanded`. Icon artwork and product actions stay owned by
the product.

The selection toolbar reserves 44 px when placing itself around a selected
shape, matching the narrow-screen maximum hit target and keeping the actions
inside the canvas. Base component min-size remains authoritative for the
rendered controls.

## Routes and state gaps

The App Router owns localized pages under `/:lang`. `/` has no root page or
locale redirect in `app/` or `next.config.ts`, so the source-level route map
records it as not-found. Unknown localized paths go through
`app/[lang]/[...rest]/page.tsx` to the localized not-found view. The docs
catch-all resolves only known slugs and uses not-found for unknown article
paths. `/managed` requires a valid source query and PDLC Forge configuration;
invalid or unavailable inputs render not-found.

The editor has product-owned loading, empty, generation and error states. The
managed editor adds permission, save and unsaved-change states. The admin page
has password login, saved and unsaved settings, validation, and request error
states. These states are source-inventoried; no visual or interaction
acceptance was run here.

## Verification state

The accepted archive's Base CLI check passed before source edits and matched
the pinned archive fingerprint. JSON syntax, route/source path presence,
manifest uniqueness, all `qa=not-run` values and whitespace checks were
verified statically after the source edits. Tests, build, install, browser,
runtime and visual checks were not run for this source/docs slice.
