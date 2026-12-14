# FollowThrough Design System

## Visual direction

- **Primary style:** Minimalism / Swiss. Typography, alignment, whitespace, flat surfaces, and a
  single teal accent provide the hierarchy. Zero decorative motifs — use rules, type, and spacing
  instead of shadows or illustration. Preserve the existing semantic olive-neutral light and dark
  themes.
- **Paper, not screen white:** light-mode `--background`, `--card`, and `--popover` sit on the
  stone hue rather than pure white, and `--sidebar` is held a step below them so the rail stays a
  distinct surface. Dark mode is unchanged.
- **Surface rule — list before card:** A scannable collection of homogeneous rows is a borderless
  divided list (hairline dividers plus the `row-interactive` hover wash), never a bordered card
  wrapping bordered rows. Reserve a card for heterogeneous content or a surface with its own
  actions. Nesting same-weight rectangles is the failure mode this rule exists to prevent.
  **The exception is the widget gallery**: a widget is recognised by what it looks like, not by
  its name, so its gallery shows each one whole as a tile (see "Widget gallery" below). A list of
  names was tried and rejected because nothing could be seen. The tile itself draws no frame: the
  widget's body, in its embed frame without the header band, sits on a `--muted` mat, and the
  title and meta line sit under it.
- **One fill per surface:** Light-mode fields and field-like triggers (`Input`, `Textarea`,
  `InputGroup`, `Select` trigger, `Button variant="outline"`) fill with `bg-background`; the
  `bg-input/30` fill is dark-mode-only. The border, not a fill contrast, marks the control in
  light mode.
- **Product mark:** a flat teal tile with a continuous white F-to-check path, rendered via
  `brand-mark.svelte` (semantic tokens, both color modes). Always present at the top of the
  sidebar's icon rail and on the offline page. Never decorated, recolored
  per-context, or repeated inside content surfaces.
- **Accent discipline:** Teal marks the live thing; olive-neutral is everything at rest. Active
  sidebar navigation, the selected segment of tabs/toggle groups, and provenance chips carry
  `--brand`. Data values, metadata, and resting chrome use neutral ink on neutral surfaces.
  On colored surfaces, secondary ink follows the surface hue (see below). `--brand` equals `--primary`
  in light mode and lifts to the sidebar teal in dark mode for AA contrast on washes.
- **Charts:** Charts are the shadcn-svelte Chart over LayerChart (widgets and the Agent activity
  dashboard); nothing is drawn by hand. They are **one hue, the brand teal**: `--chart-1`
  (lightest) to `--chart-5` (darkest) is a teal ramp, validated as an ordered ramp in both modes
  (monotone lightness, a visible step between neighbours, the light end at 2:1 or more against the
  page). Gray read as jarring against the rest of the product and stopped a chart reading as
  ours. The first series is `--brand`, the one value the chart is about; further series take
  `--chart-2`, `--chart-5`, `--chart-3`, `--chart-1` in that fixed order, so neighbours alternate
  light and dark. Never cycled: widgets cap a chart at five series, exactly that order. The
  remainder of a part-of-whole (what is "not yet") is `--chart-1`. Prefer one series: a stack of
  shades of one hue asks the reader to tell them apart, so split a breakdown into its own chart,
  or offer it as a mode beside the single series (an `All · By kind` toggle), never as the default.
  Inside one series, emphasis is a step: the value the chart is about (this week) is `--brand`
  and the rest `--chart-2`. A chart with more than one series always shows its legend, so shade
  is never the only key. A chart states its unit in its subtitle, in everyday words ("One read is
  one time a chat opened, searched or quoted…"), and a computed sentence under it says what to
  take from it ("Busiest week: Sep 28 (185 reads). This week: 122, down 63 from last week.").
  Value-axis ticks are compact (`120K`); a count axis uses `countTick`, which leaves fractional
  ticks blank; a chart with no rows says so in muted text. No status colours (warning,
  destructive) in a chart. The series helpers (`chartConfigOf`, `layerSeriesOf`, `seriesColor`,
  `remainderColor`, `valueTick`, `countTick`) live in `components/ui/chart`.
- **Dashboards** (the project's Agent activity page) speak to someone who does not know how the
  agent works. **No cards and no boxes**, and no new colours: hierarchy comes from the named type
  scale and from teal versus gray. The page leads with one answer: a `stat-value-hero` figure (one
  per page) over the sentence that says what it is, then a meter (`Progress`, `--chart-1` track,
  `--brand` fill). Every other figure is `stat-value` with its caption on the line beneath, both on
  one left edge, figures side by side in a grid so their tops line up; a number never sits beside a
  multi-line block. Section headings are `section-title` with any count inline after the title.
  Teal is the agent's activity (charts, the meter); everything else is neutral ink — warning and
  destructive never mark a state here. What to fix sits directly under the answer as a divided
  **What to do** list, one row per thing with the action that fixes it ("Write a note", "Fix in
  Attachments", "Review"); there is no separate attention tab. Lists paginate at five with the
  shadcn `Pagination` primitive and a `provenance-caption` range ("1–5 of 18") on the left; they
  never grow with "show more". Words are everyday and whole: "times the agent read something
  here", never coined nouns ("lookups") or internal ones ("context", "tool call").
- **Node-link maps** (the Agent activity **Connections** tab) are drawn with LayerChart's SVG
  primitives over a force layout run to rest before it is shown: nothing moves on screen. Node
  fill follows the chart order by kind (note `--brand`, file `--chart-2`, skill `--chart-3`); an
  item never read is a hollow ring. Read edges are `--brand`, 1–4px by shared chats; authored
  links are 1px `--muted-foreground` under them. A map must stay readable at any size, so it
  never draws every pair it has: a threshold (offered as ≥ 1/2/3/5/8 chats, defaulting to the
  report's), each item's three strongest pairs once lines outnumber items two to one, groups laid
  out apart with the lines between groups faint, an item read in most chats drawn without its
  pairs until selected, items with no drawn pair listed beneath, and a table view that opens first
  past 150 items. Each reduction is stated in a caption with a way to undo it. Focus keeps the
  neighbourhood in colour and drops the rest to `--chart-1`.
- **Project identity:** Projects are identified by the brand teal, never per-project hues: the
  sidebar project icon, `Badge variant="brand"`, breadcrumb links, chat origin lines, artifact
  format badges, and overview resource chips use `--brand` text on the shared `bg-brand/10` wash
  (`dark:bg-brand/15`). No new wash tokens — the badge `brand` variant is the canonical recipe.
  On a divided row (a todo, a recent note) the project is plain `text-brand` text with no wash:
  the row is already a unit, and a filled chip on every row is the weight the list rule removes.
  Inside a sentence the project name is `text-brand italic font-medium` with no wash, so it reads
  as a name rather than a word. The italic is Inter's; the display face reaches the page only
  through `page-title`, so a sentence never borrows Newsreader for emphasis.
- **The workspace tab strip carries the identity wash; its tabs do not.** The strip surface is
  `bg-brand/10` (`dark:bg-brand/15`); resting tabs and run group labels paint nothing at all —
  they are labels on that surface. The only painted tiles are the tabs currently on screen:
  `bg-brand/20` for a split's second pane, `bg-brand/30` for the focused one (+5% each in dark),
  `h-9 self-end` in the 40px strip so 4px of strip shows above. Never bold the active tab.
  Hairline ticks between tabs are a short 35% brand `::after` inset 10px top and bottom,
  matching the `my-2.5` divider after the group label. See `[data-slot='workspace-tab']` in
  `layout.css`.
- **The reader's own words carry the accent:** the user's chat turn takes the same `bg-brand/10`
  (`dark:bg-brand/15`) wash; `bg-muted` is the fill of disabled notices and hover rows. The text
  stays `foreground` — a wash marks the turn, tinted prose would be reading it aloud in colour.

## Text on colored surfaces

- Secondary labels, metadata, placeholders, and control icons on brand washes use opaque
  `text-brand-muted-foreground`; error-wash explanations use `text-destructive-muted-foreground`.
  The tokens have separate light/dark values. Neutral surfaces retain `text-muted-foreground`.
- Never reduce text opacity to create hierarchy on a colored surface. Primary prose keeps
  `text-foreground`; solid buttons retain their paired foreground token. Disabled controls and
  reveal/hide transitions are distinct states, not recipes for secondary text.
- Check actual composited backgrounds, including nested tab fills, hover, focus, and selected
  states: normal text needs 4.5:1 contrast, essential control icons 3:1. A hue match alone does
  not establish legibility. Scope corrections to the surface owner; neutral nested controls and
  portalled popovers must retain their own palette.

- Find candidates without a browser using `pnpm audit:surface-text` (`--json` for structured
  output). See [the audit guide](../src/content/docs/guides/audit-surface-text.md) for review
  rules, the quick ripgrep searches, and optional rendered contrast checks.

## Tokens and composition

- Colors use the semantic OKLCH tokens in `src/routes/layout.css`; do not introduce raw Tailwind
  palette colors.
- **Shade ladders are picked up front, never derived at render time.** Every shade a component
  uses is a token chosen by eye in `layout.css`; `color-mix()`, relative color syntax, and
  `lighten()`/`darken()` at call sites are banned. The documented alpha steps
  (`bg-brand/10`–`/30`, `dark:/15`) are the only sanctioned derivation. Within a ladder, chroma
  holds — and rises — at the lightness extremes so the ends don't wash out, and the greys keep
  the single olive temperature at every step.
- **Color never carries meaning alone.** Wherever color signals state — status badges, diff
  markings, deltas — it is paired with an icon, a sign, or a label. The proofreading marks are
  the model: hue plus underline style.
- **Faces:** Inter is the body, chrome, and metadata face. Newsreader is the display face and
  reaches the page only through the `page-title` utility — never `font-serif` by hand, never on
  chrome, controls, or metadata. JetBrains Mono stays reserved for code; monospace metadata was
  considered and rejected, because it breaks mono-means-code. The base-layer `h1..h6` rule stays
  Inter so section headings, dialog titles, and settings groups do not inherit the display face.
- **Chrome legibility floor:** primary navigation never renders below `sm` — the workspace tab
  strip (40px tall, `sm` labels), the sidebar wordmark, and the empty-strip placeholder are the
  exceptions, not content captions. `xs` is reserved for eyebrows and provenance captions.
- **Type scale:** app code uses the named utilities in `layout.css` — `page-title` (one per
  page), `section-title` (content sections), `eyebrow` (uppercase muted label above a group),
  `provenance-caption` (per-item metadata), `stat-value` / `stat-value-hero` (a dashboard figure, always with a caption
  line beneath it). The ladder is
  2xs → eyebrow/caption → label → body → section-title → page-title. Form labels are small and
  muted so values lead; `Field.Title` stays at body size above its muted description.
- **Two rungs below caption, for nested chrome only.** `text-label` (13px) is a line that titles
  the block under it; `text-2xs` (11px) is quoted machine output — an excerpt, a field list, a
  matched line. They exist because one surface stacks four levels inside a 384px column, and two
  rungs could not carry that. `caption` remains the floor for anything a reader reads as text: a
  label, a control, prose, a value. `2xs` is only ever skimmed, and the surface that uses it must
  offer a full-size way to actually read the content — the chat turn's "Read all of it" dialog is
  the reference. One pixel is not a level: a 1px step may narrow a boundary that colour, weight
  or indentation is already carrying, never carry one alone.
- **Authored note scale:** rich note and skill-editor content has its own document ladder: body
  16px/24.8px at 400/600; H1 32px/38px at 800; H2 24px/32px at 700; H3 20px/28px at 600; H4
  18px/26px at 600. Full-size read-only note diffs inherit it; compact diff previews embedded in
  chat deliberately keep their smaller local scale so they stay subordinate to the conversation.
- **Hierarchy spends weight and color before size.** De-emphasize secondary text with
  `text-muted-foreground` or a weight step before touching the ladder; primary content never
  exceeds its rung just to stand out, and secondary content never drops below `sm` just to sit
  back.
- **Three text-contrast tiers per surface, no more:** `foreground` for primary,
  `muted-foreground` for secondary, one lighter tier for tertiary — plus `--brand` only where
  Accent discipline sanctions it. A component mixing more is a wall-of-content smell.
- **Labels are a last resort.** Omit the label when the value's format (date, email, count) or
  position already identifies it; fold a necessary qualifier into natural phrasing
  ("3 bedrooms"). A genuinely needed label sits one tier below its value — the value leads.
- **One primary action per view.** A page or dialog carries at most one solid default `Button`;
  secondary actions take `outline`, tertiary take `ghost`/`link`. Destructive styling follows
  importance, not severity — the full `destructive` variant belongs only inside the confirmation
  step, where the destructive act is the primary action.
- **Mixed sizes on one line align by baseline,** not center — `items-baseline` on a flex row
  pairing a title with smaller text; `items-center` is for icons and controls.
- **Line-height runs inverse to font size.** Display sizes take tight leading, body text
  taller — the note ladder models it (H1 ≈1.19 against body ≈1.55). Loose leading on `text-xl`
  or larger is a violation, and widening a measure re-derives the leading with it.
- **Long-form text is never centered.** `text-center` is for headlines and self-contained
  blocks of two or three lines — the `empty-state.svelte` hero is the canonical case.
- **Numeric table columns right-align,** header and cells, so magnitudes compare down the
  column.
- **Links in chrome emphasize by weight and foreground,** not color; the tinted-underline link
  treatment is reserved for prose. Breadcrumb and project links keep their sanctioned `--brand`.
- **Spacing is the hierarchy.** Gaps step rather than repeat, and each step is a named rung
  in `layout.css`, so a stack says what it separates instead of how many pixels:

  | Token     | Size | Separates                                        |
  | --------- | ---- | ------------------------------------------------ |
  | `bind`    | 4px  | a label from its value, a title from its caption |
  | `item`    | 8px  | items inside one group                           |
  | `row`     | 12px | one field or row from the next                   |
  | `group`   | 24px | one group from another                           |
  | `section` | 40px | a different kind of content                      |

  Every vertical stack — `space-y-*`, or a gap on a `flex-col` or `grid` — takes a rung
  (`gap-group`, `space-y-item`). No checker enforces this; review holds it, and a numeric stack
  gap is a review finding.
  Horizontal gaps inside a control (icon to label) stay on the Tailwind scale; they are
  component internals, not grouping. A value between rungs carries no level of its own, so it
  is never the fix for a crowded or loose stack — pick the rung that names the relationship.
  `PageShell` encodes the header end of the ladder — overriding its `header` snippet with a flat
  `gap-bind` stack is a regression, not a shortcut — and `project-overview.svelte` is the
  reference for the content end. A screen whose every gap is equal has no hierarchy no matter
  how well its content is grouped, and the fix is never a divider. Corners use the shadcn radii
  family; elevation stays flat. The chat turn log's 20px subject gap (`CHAT_GAP_SUBJECT`) is the
  one documented off-ladder step; see its rule below.

- **Ambiguous spacing is a violation.** Wherever spacing is the only thing grouping elements,
  within-group gaps are strictly smaller than between-group gaps; equal gaps at nested levels
  flatten the grouping, and the fix is a spacing step, never a divider.
- **The app rail is the gutter; the panel and the content are two sibling insets.** The sidebar
  is a fixed 3.5rem icon rail plus a resizable project panel. The rail sits on the shell surface
  and holds the mark, the panel toggle, destinations, jump tools, app chrome, and the account
  avatar (initials on the `bg-brand/15` wash, linking to Profile); its groups are separated by
  spacing, never dividers, and every button carries a right-side tooltip. The panel and the
  content are separate cards with the same recipe — `rounded-xl`, the outward
  `ring-foreground/10` hairline, 8px margins — split by an 8px gutter, so each keeps its own
  corners and the tab strip always tops a rounded card. The panel's wordmark row matches the
  strip's 40px. Collapsing removes the panel card and leaves the rail. `--sidebar-width` and the
  stored width preference are the panel's alone.
- **Chrome takes a fixed width; content flexes.** The sidebar, the 24rem right panel, and
  drawers are sized for their contents — never as viewport fractions or grid-column shares.
- **Centered single-purpose surfaces use `max-w-*` or a measure token,** so they shrink only
  below their optimum — never fluid column spans that render wider on medium screens than on
  large ones.
- Use the installed shadcn-svelte controls for interactive elements. Domain wrappers may encode
  stable variants, but a wrapper that fights a shadcn base class is the wrong tool — where a
  control needs to escape its base scale, write the bare element.
- **No edge accent bars.** Selection and emphasis are a wash plus brand text, never a colored
  stripe on the edge of a row, card or block — whether drawn as a border or as a thin
  `::before`/`::after`. Neutral quote and indent rules (`border-l-2 border-border`) are typography,
  not highlights, and stay.
- **Hairlines are inset rings; scroll content keeps a gutter.** A structural hairline is a
  `ring-inset ring-1` box-shadow (Card.Root, the kanban board frame), never an outward `ring-1` or
  `border` unless the element deliberately reads as in-flow. Content that can touch a
  scrollport's edge keeps an inset gutter ≥ the overlay scrollbar's width (~10px), because
  bits-ui scrollbars overlay rather than reserve space; see the `pr-3` chat-thread/right-panel
  gutters.
- Focus indicators, AA contrast, 44px touch targets for primary controls, reduced motion, and
  keyboard access are required.

### Interaction states

Every clickable surface says so: `cursor: pointer` and a 1px rise on hover and keyboard focus, at
`--duration-micro` / `--ease-standard`, settling back on `:active` so the press reads as a press.
**Motion, not elevation** — no hover shadows; the flat-surface rule still holds, and a 1px travel
is feedback rather than ornament.

Three lift exceptions, all for the same reason (a surface that moves out from under the pointer
mid-click causes mis-selection): menu/select/command rows, controls holding a nested control (a
workspace tab and its close button), and sidebar tree rows — cursor only, never the lift. A todo
row is the second kind (checkbox, title, drag handle and move menu): it takes the hover wash and
no lift.

**Structure appears during interaction, not at rest.** A resting todo row paints nothing. Held by a
drag, it takes the `bg-brand/20` wash (`dark:/25`) on an opaque paper base and `rounded-lg`,
never a shadow; the place it will land is a 2px brand line; every zone it can land in shows the
brand outline, an empty column included. The floating clone keeps the row's size and draws no
focus frame. All of it lives under `[data-slot='todo-row']` in `layout.css`.

**The cursor is not your problem.** A `@layer base` rule in `layout.css` gives `cursor: pointer`
to every `button`, `summary`, `a[href]`, file-input `label`, and ARIA interactive role. A
`cursor-*` utility on the element still wins (drag handles keep `cursor-grab`, the split resizer
`cursor-col-resize`, the editable surface `cursor-text`). **Never hand-roll `cursor-pointer`**; if
a control lacks the pointer, the fix belongs in the rule.

The lift is stated in exactly three places:

- `buttonVariants.base` (`ui/button/button.svelte`).
- `@utility row-interactive` (`layout.css`) — list rows.
- `@utility tactile` (`layout.css`) — discrete targets that are not shadcn controls: a bare
  `<button>`, or a `<label>` standing in for one.

An unlayered `prefers-reduced-motion` block opts the lift out entirely — the base guard only
collapses durations and would turn the lift into a jump.

Inside the editor, `.tiptap` sets `cursor: text` for the whole editable surface, and `editor.css`
walks it back for anything that is not text — block node views, images, media, diagrams — with
nested `[contenteditable='true']` islands taking it back again.

### Disclosure

A row that opens onto its own detail grows into it, at `--duration-disclosure` (200ms) /
`--ease-standard`, via `@utility chat-disclosure` in `layout.css` (it animates against the height
the primitive measures before the state flips, so content below is pushed rather than jumped). It
is opt-in rather than a blanket rule on the collapsible primitive — a tree whose every branch
animates open is a slower tree, not a calmer one. The base reduced-motion guard collapses the
duration and is the whole fallback needed.

## Icons and motion

Every icon is ours: `import * as Icon from '$lib/components/icons'`, then `<Icon.Search />`. There
is no icon library dependency (ADR 0044); the `no-icon-library` source rule fails any Lucide import,
including the ones the shadcn-svelte CLI writes into a newly added primitive — swap those on add.

- **Through-line.** Glyphs sit on a 24-unit grid with a 1.75 stroke, round caps and joins, and ink
  from `currentColor`. Each is named for what it means (`Icon.Skill`, `Icon.Preferences`), never
  for its shape.
- **Two tiers.** _Marks_ — places and things (Today, Todos, Folder, Memory, Skill, Diagram, Sync)
  — are one stroke that ends in a dot, after the F-to-check product mark. _Utility_ glyphs —
  verbs, arrows, and editor formatting — carry no dot, because they must read as conventions.
- **The dot is the only accent.** It is ink at rest and takes `--brand` only when an ancestor is
  live (`aria-current`, `aria-pressed`, `data-state="on"`/`"active"`, `data-active`). The rest of
  the glyph stays ink, so a selected row shows one teal point, not a teal icon.
- **Three motions, no per-component code.** Becoming live, the stroke retraces once and the dot
  lands (`ft-trace`, `ft-land`, about 630ms, timed by the `--duration-icon-*` tokens). Leaving,
  the dot fades back; nothing retraces. Ongoing work (sync saving or downloading) moves the dot in
  a loop. The contract is the `ft-stroke` / `ft-accent` classes plus the block in `layout.css`;
  reduced motion turns the animations off and every state still reads by colour and position.
- **Live state needs a live attribute.** A control that styles itself active must also set
  `aria-current` or `aria-pressed`, or its icon never animates. Styling alone is not the contract.
- **Pointing replays the motion, outside the rail and the sidebar rows.** Hovering or
  keyboard-focusing a link, button, menu item, tab or option replays the trace and the landing with
  the dot still ink. Rail icons move only when they become live. Sidebar rows (nav, project and tree
  rows) answer the pointer with the hover wash and a 1px lift instead, so their icons stay still; a
  tree of icons tracing as the pointer sweeps down it is noise.
- **Moments answer an action, never a load.** A few moments carry their own motion, each played
  once: ticking a box draws its check, completing a todo sweeps a line through its title, a copy
  button's tick draws in once the text is on the clipboard, an arrival in the bell swings it,
  and sending lifts the arrow off while the stop square draws in. Each is keyed on a change the
  user watched (`Increases` in `$lib/hooks`), so a page that loads in that state shows it still.
  No loops besides sync; one motion per moment.
- **Theme draws the mode in force.** A sun in light, a moon in dark. A switch morphs one into the
  other: the outgoing body pulls in and turns away, the incoming one turns up into place, and its
  dot lands last. Loading a page does not morph. Which glyph shows is decided by `.dark` in CSS,
  so it is right before hydration; under reduced motion the swap is instant.
- **Preferences is a switch, Settings is a gear.** The switch's knob is its dot and slides across
  when on. A skill is a repeatable workflow, so Skill takes the workflow mark and Diagram has its
  own two-box mark.
- **A relationship is a woven chain.** `Icon.Link` is two links at the chain emoji's angle, each
  passing over the other once, the upper one ending in the dot. It marks backlinks, "Connect these
  notes" and "Suggest a relationship". Its moment is the snap: asking the agent to relate two items
  slides the links into each other along the chain and lands the dot (`moment="snap"` on
  `AgentAction`, the `.ft-snap` block in `layout.css`), once per click.
- **Reading order is a circle and a dot.** The connection map's relations share one vocabulary:
  the open circle is the item in view, the dot is the other item. `Icon.ReadTogether` overlaps two
  circles with the dot in the shared ground, for items read in the same chats. `Icon.LeadsTo`
  sends an arrow from the circle to the dot, for what the item makes the agent read next, and
  `Icon.ReadAfter` mirrors it, for what the agent read first. A recorded link stays `Icon.Link`.
- **Widget is a small app, Activity is a monitor.** A widget is a tool you use inside a note, so
  its mark is an app window with a pointer clicking into it, and the dot is where the click lands.
  Agent activity is a monitor with a live trace. Neither reuses the open book, which means
  reading and references.

### Connector logos

A connected service shows its own logo, because the logo is how a user recognises whose data a
tool touches (ADR 0049, which amends ADR 0044 for this one case). Third-party logos are content,
not icons: they never enter app chrome, never take `currentColor`, and never animate.

- **One component.** `ConnectorLogo` (`components/connectors/`) is the only place a logo is
  drawn. It is a shadcn `Avatar` squared to `rounded-md`, in three sizes: `sm` (24px) beside a
  chat heading, `default` (36px) on a list row or catalog tile, `lg` (48px) on a connector's
  page.
- **The plate.** Every logo sits on `--logo-plate`, a near-white tile in both themes with a
  `--logo-plate-ring` hairline. Vendor marks are drawn for a light ground, and a plate keeps
  them legible in dark mode without recolouring anyone's brand.
- **Sources, in order.** A catalog entry uses the vendor's full-colour mark from SVG Logos
  (CC0) when it fits a square tile, else an icon the vendor publishes: in the MCP Registry or
  linked from its site, at least 96 px. `scripts/record-connector-catalog.ts` records each one
  into `static/connector-logos/` (ADR 0051); the browser never fetches a third-party origin. A
  custom server uses the icon it publishes, after the server checks its bytes, served from our
  origin under a sandboxing CSP. Anything else is a monogram: the title's first letter in
  `--logo-plate-foreground` on the same plate.
- **Chat reads the call's label.** Every call keeps its connector's label from when it was made.
  A catalog label shows the vendor's mark; a custom label shows its monogram, even when its
  slug matches a catalog id.
- **Review every new mark.** Look at each recorded logo on the plate in both themes before it
  ships. A vendor's raster can be a different brand (an engineering team's avatar), or read as
  a monogram; replace it with a mark the vendor publishes for the product.

## Voice & tone

Calm, dry, second person, present tense. One sentence, period included, no exclamation marks. The
product celebrates the absence of work rather than apologizing for empty screens.

- Canonical empty-state lines: "Nothing overdue. Well held." · "Nothing due today." ·
  "Not waiting on anyone." · "Pin a note to keep it at hand." · "Notes you touch show up here." ·
  kanban columns use `todoStatusEmptyCopy` in `labels.ts`. Dry does not mean flat: a line may
  lean toward what comes next — "Nothing done yet. The first one's the best one." — but it never
  turns into an instruction the surrounding controls already give.
- The Today page greets with the date as an eyebrow ("Tuesday · 22 July") and a time-aware
  subtitle. No user name, no weather, no emoji. Its counts are three typographic groups
  (label, `stat-value`, caption) with no container, a zero in muted ink. Composition follows
  content: a todo section with nothing in it reserves no space, so the remaining ones run full
  width, and Pinned takes a column only when it holds notes.
- Errors state what happened and the fix, specifically and without apology.

## Empty states

Empty regions are invitations to act, never dead blank space. Use `empty-state.svelte`: a quiet
icon, one voice line, an optional hint, and at most one action. The default slot size (bare muted
icon, all-muted copy) fills inline gaps; `size="large"` is the hero treatment for a region that
carries a page or a whole section — a drawn scene from `$lib/components/icons/scenes`
(`import * as Scene`), a statement in foreground, one supporting line, then the action. A scene
is a small 64-unit illustration in the icon stroke; it draws itself in when the region appears and
its dot lands last, in teal from the start, because it marks the one action the region invites.
The props are a discriminated union: the slot takes an `icon`, the hero takes a `scene` and an
optional accessible `label`; a region that changes size branches at the call site.
Kanban columns keep their drop zone and center a status scene (`size-16`, muted strokes, teal
dot) above the voice line inside it; the scene leaves as soon as the column holds a row. The icon stays near its
drawn size at every scale — the scene is how a large empty state gets presence, never a
scaled-up glyph. Controls that only operate on content (tabs, filters, sort, bulk toolbars) hide
while the region is empty; the empty state and its one action are the whole surface.

The connection map's item dialog uses the same treatment per section: an empty section keeps its
heading and centers its own scene (`size-16`) above one quiet line. Each scene is the empty form of
the section's mark: `Scene.ReadAlone` (read with), `Scene.Unlinked` (linked), `Scene.NothingNext`
(leads the agent to) and `Scene.NothingBefore` (read after).

## Surface pattern rules

- **Version history & conflict review:** a near-full-screen dialog with a two-pane side-by-side
  comparison of the same note at two points in time, each pane rendered faithfully through the
  editor's own schema in read-only mode. Changed blocks are painted by a ProseMirror node
  decoration — removed as a destructive wash with strikethrough, added as the brand teal wash,
  equal blocks unmarked; no accent bars. The note's title heads each side. The version rail is a
  borderless divided list (`row-interactive`), naming revisions by date and publication state
  (never a version number), with the change summary stated once. Panes are labelled "Previous"
  against "Current draft". Never editable.
- **Embedded interactive objects (widgets):** a widget in a note is a framed object, not more
  prose. It takes the full note measure, a `group` gap (24px) from the text above and below, and
  never inherits the note's type: `prose` and the editor's heading, list and margin rules stop at
  its edge. The frame is `rounded-xl` with a 1px inset `--border` ring, filled with the note's own
  surface (`--card`: the paper in light, the card step a dark note sits on). A filled header band
  (`--widget-band`, the muted wash, with a 1px `--border` hairline as its bottom edge) names it: `Icon.Widget` 16px muted, the widget's
  title at 14/20 weight 500, the root Card's description under it at `text-label` muted (two lines
  at most), and a ghost **Open** action. The root Card draws no box of its own; the band replaces
  it. The body pads 20px under the band and 24px at the sides and bottom (16px all round when
  the widget is narrower than 448px). Inside it, a section heading (16/24, 600) is the largest
  text and binds 8px to what follows it; body text is 14/20; a control's label sits above it at
  13/18 weight 500 muted, 4px away; footnotes are captions (12/16 muted) 4px apart. Spacing
  between blocks is the ladder: `item` inside a group, `row` between fields, `group` between
  blocks, `section` (40px) from the controls to the result they explain. A two-column table
  reads as terms and their explanations: the first column at weight 600 and 30% of the width,
  header cells at `text-label` 500 muted, rows divided by hairlines, and below 448px each row
  stacks its term over its text. A choice among four options or fewer is a row of outline toggle
  pills when they all fit on one line, otherwise the Select; a row never wraps to leave an orphan
  pill. A note is the `--muted` callout with `Icon.Info`, never an edge bar or a tinted wash. A
  part the widget cannot show states what failed and why, with a way to fix it, in place of the
  part; it never shows an empty box. On the widget's own page the page is the frame: no band and
  no ring, the root Card's description is the page's lead, and the body keeps the same recipe.
- **Widget gallery** (`/widgets`, one project at a time; `/widgets` alone opens the project in
  use): tiles that show the whole widget. Two equal columns from a 768px content width, `group`
  (24px) apart, rows a `section` (40px) apart and aligned to the top of their row, in reading order
  (no masonry); one column below. **One scale for every tile**: the widget is laid out at the width
  it has at full size, (tile width − 32px) ÷ 0.75, and drawn at 0.75, so a 14px label reads at
  10.5px; in one column the scale is 1. The preview is the widget's body in the note's embed
  frame, **without the header band**, on a `--muted` mat (`rounded-xl`, 16px padding): the
  caption under it is the tile's one title, so a band would print the name twice and spend the
  height cap on it. The root Card's description, which the band carried, is not shown on a tile;
  the widget page leads with it. It is `inert` so nothing in it takes focus or a click, with controls at
  their resting look, never the disabled one. The chooser's template preview keeps the band. Its height follows the widget up to 480px (420px in
  one column); a taller widget stops at the last boundary between two of its parts above the cap
  (a table row, a chart, a control, a block of text; a table's header stays with its first row),
  then a hairline and a 32px band say "Continues below · Open to see all of it". No fade and no
  scrolling inside a tile. A tile renders only as it nears the viewport. Under the preview, 12px:
  the title (`text-sm` 500, one line) and a `text-label` muted meta line that says what the
  widget holds, then where it is and when it changed: "4 inputs, 2 figures, a chart and a table
  · In {note} · Updated {d Mon}", "… · In {note} and {n} more · …" or "… · Not in a note · …"
  (the placement is left out while the device does not hold every note); no kind word. The meta
  line wraps rather than truncates, so the placement is never cut off. The whole tile is one link; the actions
  button (Open, Rename, Move to trash) is always visible and is the only other stop. Toolbar: a
  search that says what it searches ("Search widget names and contents") and does, then the
  project `Select`; both hide, all but the project chooser, while the project has no widget. A
  search with no match says so with **Clear search** and draws no grid. **Trash · n widgets** sits
  under the grid when the project's trash holds widgets. A widget created from the chooser
  answers with a toast that offers **Open**; focus moves to its new tile and the page stays the
  gallery.
- **Widget chooser:** one dialog from the gallery's **New widget** and from `/widget` in a note.
  It states the destination ("Saved in {project} · Not in a note yet", "Goes into {note} ·
  {project}"), leads with **Describe what you need** for the agent, then the templates as a list
  by name with one line each and the focused one previewed at true size. Arrow keys move through
  the list and the preview follows; Enter creates. A name field, filled with the template's name,
  names the widget before it is made. In a note, the project's widgets follow the templates.
- **Widget page:** the header carries the one title (`page-title`, renamed in place through a
  pencil button beside it, visible at rest), a `text-label` status line that stays ("Saved", "Saving…", "Saved on
  this device" offline, "Not saved · Try again" on failure, then where the widget is embedded),
  and the actions: **Change with agent** and a menu with Edit JSON, Copy link and Move to trash.
  At 390px the title wraps and the actions are one menu with Change with agent first. The body is
  the widget at a 640px measure. Change with agent docks the chat beside the widget while the
  content keeps the widget's 688px (its measure and gutters) after the rail, the sidebar squeezed
  to its minimum, the 384px panel and the margins: from 1352px with the sidebar open, 1160px with
  it collapsed, 1432px in a split. The shell decides; elsewhere the panel docks from 96rem. Where
  it does not fit, the chat opens as the sheet, so the widget is never replaced by the chat. A
  rename overwrites the string the root Card's title pointer names when that write lands cleanly
  (created under an object, replaced in place in an array); otherwise only the record is renamed. A widget in the trash opens read-only, in the disabled look
  of its controls and no further fade (a fade on top took muted labels below 4.5:1), under
  a `--muted` notice with **Restore** and **Delete forever**; its status line says since when and
  how many notes show a placeholder. Moving to the trash and restoring answer with a toast; the
  move offers **Undo**.
- **Widget JSON editor:** a focused mode of the widget page, not a tab: `page-title` "Edit JSON",
  an "Unsaved changes" mark once the text differs, **Cancel** and **Apply**. One document holds
  the layout and the data, in JetBrains Mono 13/21 (`leading-code`) with a right-aligned line
  gutter; a line with a problem takes the destructive wash. Beside it, each problem in plain words
  under "Line n" with **Go to line n**, and **Open the widget catalog** last.
- **Offline fallback:** a focused single-action status page — product mark, plain-language
  connection explanation, one retry action. Never imply that uncached server data or
  online-only mutations are available.
- **Todos:** Board and List are alternate URL-addressable views of the same set; the independent
  right panel is the complete master-detail editor. A todo is a divided row on Today and the
  board, never a card: the title leads, and one muted caption line carries whatever metadata is
  actually set (project, due date — "Overdue" in words when it is — priority, who it waits on,
  provenance), 8px under the title, with 10px of padding to each hairline. A row is a square band
  above its own underline, so a lone row still sits on a line: rounding a divided row bends its
  dividers into card edges, so only the lifted row rounds. The todo checkbox is round; form
  checkboxes stay square. The board sits in one inset-ring frame. Board columns are zones
  separated by hairlines, not filled trays, each with the same inset inside the frame, and each
  column's title sits above its rule — the rule separates content, not labels — and shares the
  row's inset, so the status dot stands over the checkboxes. Columns share the width equally down
  to `min-w-64`, then scroll sideways. Row controls (drag handle, move menu) form one trailing
  cluster: on pointer layouts it reserves no width at rest and overlays the row's top-right corner
  on hover, focus, or while its menu is open; on touch it stays in flow and visible. A leading
  handle is not used — it pushed the checkbox a handle's width in from the title above it.
  No second board-density toggle. Editable popovers never resize rows;
  provenance stays separate from the user-selected source. Controls use the flat shadcn Select,
  Popover, Calendar, Command, Input, and Textarea; selection commits immediately, text on
  blur/Enter (Escape restores), and saving/errors are announced without a Save button.
- **Scheduled runs:** a schedule is one sentence, and its controls are the words of it: "Every
  weekday at 08:00 Brussels time, <the prompt> and ask me first before it changes something."
  The page of a schedule is that sentence at base size with its runs under it; a new schedule is
  the same page with one button. No dialog, no labelled form, no helper text beside a control:
  the sentence is the label. Its hierarchy is ink and weight, with no icon: a word that is a
  control is `text-brand font-medium`, and the words between them ("Every", "at", "and", "before
  it changes something.") stay plain foreground at regular weight, outside any control. The
  prompt is the one field at `text-sm`, at least three lines tall. The sentence keeps `max-w-2xl`,
  narrower than the runs under it: it is read, the runs are scanned. The page title is always
  full ink, also while a new schedule has no name. Its spacing is the ladder: the rows of the
  sentence stand a `row` step apart, its captions sit an `item` step under it and a `bind` step
  from each other, the action of a new schedule stands a `group` step under that, and the runs
  stand a `section` step away. A heading sits a `row` step above its divided list and a `section`
  step under what precedes it, so it belongs to its rows; a `group` step under a heading makes it
  float between the two. The lists bleed 12px past the measure, as the project overview's does.
  What each run starts with is not in the sentence. It sits in a toolbar inside the prompt field,
  as the chat composer's does: a `+` that adds a project or skills, a chip for each one that is
  set (the project as `Badge variant="brand"`, a skill as `secondary` with the skill glyph), and
  the model at the right as its name plus a muted `· default` when the schedule has none of its
  own. No chip is drawn for a value that is not set. A project that is archived or a skill that is
  turned off keeps its chip with a muted mark (`· archived`, `· turned off`), and one caption says
  that a run fails until it is changed. The model list of a schedule has no vision tab and opens
  downward.
  One muted line under the sentence states the next run, and one more appears only for "do not
  ask me". An existing schedule saves each change at once and the prompt on blur. The list is divided rows at the reading measure: a `Switch` that pauses, the title, one
  caption (recurrence, whether it asks, the next run), and at most one brand badge, "Waiting for
  you" before "N new". A run row shows when it started and one line of what it came to; it is a
  link that opens the chat in the right panel, or as a page where the panel does not dock. The
  words are fixed: a schedule, a run, never a task.
- **One bell:** the sidebar has one bell for everything that needs the user, in the order it
  needs them: "Waiting for you" (scheduled runs parked for approval), "Finished while you were
  away" (scheduled runs not opened yet), "Memory to review". A new kind of attention is a group
  in this menu, never a second bell or a badge on a rail destination. The badge is the sum; an
  empty bell says "Nothing is waiting for you."
- **Data surfaces get their own measure:** boards and tables use `PageShell width="wide"` so the
  header keeps the reading measure while content widens; prose keeps default `prose` width.
- **Quiet at rest, control on hover:** metadata renders as text and reveals its control on hover,
  keyboard focus, or when open (`.field-quiet`). The affordance is deferred, never removed.
- **Project resources** use durable pages with a `Project > Resource` breadcrumb; the project
  name is always a link back to its overview — browser Back is never the only exit.
- **Project overview:** the five spaces group by what they do for you (produced versus what the
  agent works from), never as five equal nouns. An empty space states its purpose through a
  rotating tip instead of a zero, and every tip must describe behavior the code actually has;
  tips are chosen in the loader, never at render time.
- **Grouping is spacing and similarity, not more rules:** different kinds of thing get different
  density — spaces cluster at base size with no dividers while the documents list uses `sm` rows
  and hairlines; gaps step `item` → `group` → `section`. The page header (`PageShell`) follows it:
  the breadcrumb sits 4px above the title as its parent, the description 6px under the title, and
  the page body a `section` step (40px) below the header. Equal gaps and repeated dividers flatten
  a page into peer sections however well its content is grouped.
- **Notes:** one continuous rich-text surface at `note-measure`, preceded by a quiet utility row
  (breadcrumb, save status, actions). The title lives only in the breadcrumb's current-page
  segment, edited in place through a pencil that reveals on hover (always visible while untitled);
  Enter commits and moves the caret into the body, Escape reverts, blur commits. The document's
  own first heading reads as its visual title.
- **Split notes:** note routes occupy the shell's fixed remaining height and never make the shell
  scroll; each pane owns independent vertical and horizontal scrolling; at narrow widths one pane
  shows at a time without discarding the canonical split URL or the saved divider ratio.
- Backlinks and AI suggestions are compact context: a forgiving title-and-URL hover preview, a
  compact bottom-right status card, opened from the editable document with Cmd/Ctrl+click. No
  trailing card section. Note actions stay contextual in the overflow or selection bubble menu;
  saving is automatic with a visible status (Cmd/Ctrl+S remains).
- **Proofreading marks the word, not the paragraph:** wavy underline on the flagged span — a
  misspelling in `--destructive`, a grammar or style note in `--muted-foreground`, because the
  first is an error and the second is advice; no wash on a single word inside prose. Clicking
  opens a small menu anchored to the word (never the caret) with the explanation, the offered
  fixes, and, for a misspelling only, one "Add to dictionary". Code blocks, maths, diagram
  sources, and inline code are never underlined, and exactly one checker underlines at a time
  (ours replaces the browser's). On by default; the note's overflow menu is the way out. The
  engine is fetched by the first note that opens, never on the way to Today or a board.
- **A selection action answers where it was asked:** while one runs, the bubble menu becomes a
  single status line in the same box and the selected text holds a brand wash until the result
  settles (revealing after `--duration-micro`); the header spinner is only the fallback for a
  selection scrolled out of view.
- Workspace synchronization stays in the sidebar's icon rail, with the same compact control in
  the mobile header. Its icon and badge summarize offline access, pending saves, downloads, and
  decisions. Routine autosave does not add a strip or move the workspace geometry.
- The sync menu opens a grouped review: decisions, waiting changes, and sending changes. A detail
  view explains the action, shows product fields, and places the original version in a disclosure.
  Conflicts compare local and server versions against the same original document. The primary
  action keeps the reviewed version; discard is outlined and recovery download is quiet. Show
  dependent changes before discarding their base. Saved edits and recovery copies remain available
  while offline; uncertain sends require server confirmation before discard.
- **Diagram editing is a canvas, not a preview:** the Mermaid preview half is a fixed box that
  scrolls in both axes with its own zoom — a floating −/percentage/+ cluster, ctrl/⌘+wheel and
  trackpad pinch, the percentage as a reset. The zoom is transient and never touches the block's
  width in the document. Centring on a scrollable canvas must be `safe`: `margin: auto` on a flex
  item puts overflow past the scroll origin where no scrollbar reaches it.
- Inline Mermaid diagrams may expose a compact draw.io conversion: while review is pending the
  block stays unchanged with a restrained review row; acceptance inserts a flat draw.io preview
  immediately after it, dismissal removes only the pending state. Accepted references render a
  reserved, non-shifting image preview with title, saved status, and one "Open in draw.io"
  action. Any diagram of the note's project renders this way, wherever it was made. A reference
  without a preview says why in the same card, each with its own status and line: not
  published yet, in the trash, or unavailable (deleted, another project, or not on this
  device). Every place that draws a note's content outside its editor — version history, a
  chat approval of a note change or a new note, the sync conflict review — draws the same
  card with the same states and words, resolved by the same rule; none shows a placeholder
  in its place. In a pane with a height cap (a compact approval half, a sync review side) the
  card is its title row and the drawing scaled to at most 48px high, so it is seen whole and
  never as a clipped slice; full size is for the note, "Review in full" and the conflict
  dialog. The preview reserves the drawing's box before it decodes, from the size the stored
  SVG states (a 2:1 box when it states none). The
  note-scoped draw.io editor is a focused editing mode — quiet back, explicit Save,
  accessible loading/saving/failure announcements, leave protection — reusing the document
  visual system, not a second workbench shell.
- **Diagram paper:** a stored draw.io preview is authored against a white page, so it is never
  inverted or tinted for dark mode. It sits on a deliberate sheet in both themes: the
  `diagram-paper` utility (`--diagram-paper`, white; `rounded-md`, a 1px `--border` hairline,
  8px padding). On the light surface it reads as a page on the desk; in dark mode as the same
  page laid there on purpose, never as an unframed white slab. A gallery or picker tile of a
  draw.io diagram fills with the same paper.
- **Chat:** the contextual right panel stays inline at `2xl` and opens as a Sheet below; durable
  links use full-page `/chats/new` and `/chats/[id]` routes. No more than five recent chats in
  the panel (one line each — title and time — showing three); full history on `/chats` with
  origin visible. A submitted turn renders immediate three-dot activity then human-readable
  tool/streaming state; stop, retry, failure, and cancellation are explicit and announced
  accessibly. User messages expose copy and edit-in-composer; assistant messages copy and retry
  when eligible — retrying never duplicates the visible user turn. Conversation origin is fixed
  on its first turn and distinct from context chips added later.
- **A turn reports the subjects it touched, not the calls it made.** Running, its steps arrive in
  order, because the point is watching it work. Settled, every call folds into the subject it was
  about — one entry per note, todo, project, skill or diagram, carrying the strongest verb that
  befell it. Six calls over one note are one row. The fold is the deduplication: keyed by call,
  a list can only state the same name once per call that mentioned it, and no amount of
  filtering afterwards fixes that.

  Seven rules follow from it, and they hold everywhere on this surface:

  1. **Navigation follows naming.** A row carries a way in only when it names one subject. A
     search is not a row, so no arrow ever stands for however many results came back and opens
     none of them in particular. The entry opens where that kind of subject opens — never by
     taking over the panel it was clicked in — and something the agent just created is openable
     too, its id arriving in the result rather than the arguments.
  2. **A subject is one line.** What the agent asked it, what came back, what it changed, and the
     passages it read are all behind its own disclosure. **A failure is stated on the subject it
     befell, and nowhere else** — its row reads `· not applied` in destructive and opens onto why,
     in the reader's terms, with the run's own words under that. A banner above the list stated
     the same failure a second time, once by name at the top and again on each of those names
     below it; the row is the better of the two places, because it is the one already carrying
     the identity and the way in. A run that failed outright is the turn's own error line, which
     sits under the whole turn with its Retry — never a second copy inside the block.
     **Everything in the sources row is a row too**, including the looks that found nothing. Such a
     look has no subject to be titled by, so its row is titled by what it did — "Read project
     memory" — and the emptiness goes behind its chevron, on the same evidence wash a result
     would have used. An empty result is still a result, and it belongs where a result goes.
     Counting them instead ("3 looks came back with nothing") named a quantity where every
     neighbouring row names a thing; writing them flat put a request rung where a subject's name
     belongs and left one closing sentence speaking for every look at once.
  3. **Show the subjects; count only what you hide; word only what is absent.** `1 match` above
     one match and `1 edit` above one edit state the same fact twice. `…and 4 more` stays,
     because it counts what is not on screen; `nothing found` stays, because an absence has
     nothing to show. Results are otherwise stated in the reader's terms or not at all — an
     etag, a revision, or an internal tool name is faithful and useless.
  4. **Input and result are told apart by structure.** Inside a subject, each pass is a request
     line with what came back indented beneath it. Dot-joining the two into one string put the
     question and the answer at one size, separated by the same character that separated their
     own parts.
  5. **Three depths, one sources row.** The thread carries what changed. **One sources row per turn** — the collapsed row under each assistant reply that lists what the agent read to answer — carries
     what was only read, and it is labelled by what it holds — "Read 4 notes and your project
     memory" — rather than by how many calls it took to get there. Uploaded files are named in
     the sources row, up to two, because which file an answer stood on is the thing a reader checks
     first: "Read MSA-2026.pdf, SOW.docx and 1 note"; further files count as "N more
     attachments", and a file the fold has no name for stays in the count. A dialog, offered per subject,
     carries the passages at full width — the panel is 384px and file content is mono, so more
     than a few lines of it there is a column of fragments. That dialog is an escalation for
     raw passages only; the depths above it stay in place, and the reader never loses the
     conversation to read what was said about it.
  6. **One vertical ladder, declared once.** 4px binds a request to the evidence it introduces
     and to that evidence's own footer link; 12px separates one pass from the next; 20px
     separates one subject from another and from the sources row. Each step is at least 1.6× the
     one below it, because a 4px difference at 12px type is below the size the eye reads as a
     grouping — which is exactly what an opened row was before: two gaps, 4 and 8, so the
     excerpt sat as far from its own request as the next request sat from it. 20px and not 24
     is deliberate: the turn stack spends 24px, and a gap inside a turn must stay under the gap
     between turns. The values live in `CHAT_GAP_*` in `chat-row.ts` and are never chosen at a
     call site, because two components each picking "about a `gap-2`" is how the flatness got
     there.
  7. **Teal is what the agent did, and nothing else here.** Every action the agent took takes
     the brand teal — "Read note", "Searched for", "Read lines 130–159", "Edited note", and a
     subject's verb on its statement line. Nothing else on the surface does: the search string is
     the reader's own words, the excerpt is the note's own content, the subject's name is the
     subject, and "Read all of it" is a control the reader operates, so it gave up the `link`
     variant's `text-primary` for muted. Weight then separates the actions from each other — a
     write is medium, a look is regular — so the column answers "what did it do" and "which of
     those changed my work" in one glance. Colour carries no size of its own: size says how deep
     a line sits, this says who acted. A refusal reads as a look, because nothing was written.
     The fold carries the fact (`SubjectPass.mutating`, `isWriteVerb`); no view reads a label
     back as English to recover it.

  Mechanism (tool searches, wrapper envelopes, workspace context, preference reads) never earns
  an entry; it is named once, last, in the sources row. A failure a later call put right is a
  retry, not news — its record stays inside the subject, where a reader who opens it can see the
  agent correcting itself.

  The type hierarchy, one rung per level, declared in `chat-row.ts` and never chosen at a call
  site: a subject's statement line at `sm` (14px), level with the answer beside it rather than
  under it; a request at `text-label` (13px); what came back at `text-2xs` (11px). Nothing
  inside the block is ever larger than the answer. A search query renders italic and
  uncoloured, because it is the reader's words handed to a tool rather than our copy. Going
  deeper is smaller or equal, never larger — a request that titles an excerpt must never be set
  smaller than the excerpt.

  Evidence sits on the shared `bg-brand/10` (`dark:bg-brand/15`) wash wherever it appears —
  excerpt, field list, quoted prose — so quoted output is a surface rather than more page. Its
  ink follows the wash and not taste: the gutter takes `text-brand-muted-foreground`, the content
  takes full `text-foreground`, and neither grey nor an opacity is available here.

- **An approval is a flat block, never a card** — three same-weight rectangles nested inside a
  384px column. Marked by a pair of teal hairlines and 8px of air outside them: a pending
  approval is the live thing on screen. It leads with the action and its subject, then the
  change itself; a bundle draws one region around all of its changes, not one each. The inline
  change preview carries no frame and no pane label, and renders a step down in scale from the
  review dialog it links to. Never label content that sits directly beneath it ("Proposed
  change" over the only thing on screen; `Sent`/`Result` eyebrows over a call's own arguments).
- **The composer stays at the bottom of its chat surface:** the transcript fills the remaining
  height and owns scrolling. Drafts grow upward. Docked panels, sheets, and workbench chats use
  the same rule, including while tools run or the viewport changes.
- **A question stays where it was asked:** on send, the newest question is scrolled to the top of
  the port and its answer is written into space the thread reserves beneath it (collapsing as
  the answer fills). Auto-scroll otherwise only runs while the reader is at the latest turn;
  never scroll backwards to chase an end that sits above where they are.
- The empty thread teaches before it lists: route-aware starters name an action with a
  destination ("extract commitments into todos"), never a bare question; recent chats sit below
  them. Both groups are borderless divided rows, never filled or outlined buttons, and starters
  hold one line at panel width. The panel does not narrate its own context mechanics — the
  dismissible context chip is the explanation.
- **Agent context bar:** one plain-language sentence above the thread naming the scope, then a
  quiet row of text links with counts, including zero; every item explains itself on hover. Only
  the project name carries the brand accent; items are muted text with a plain icon, never
  chips or washes. Artifacts are deliberately absent. Navigating re-derives the row with a short
  staggered re-entry. A capability renders at zero only here — the count is the teaching moment
  — never anywhere else.
- **What the next turn will do is stated in the composer, not hidden behind a gear:** execution
  mode and model live in the composer's own toolbar, inside the field. The model reads as a name
  plus, when the chat has chosen none, a muted `· default` — both halves are load-bearing.
  Prompt preferences and workspace defaults stay on `/settings`. Chat model and vision model
  are two tabs of one picker; the vision tab is disabled when the chat model reads images
  itself, and the explanation tooltip sits _outside_ the trigger (a disabled control emits no
  pointer events). The catalogue's long tail is reached by typing, not scrolling — matches grow
  uncapped once there is a query.
- **A popover's bands own their padding, and the popover owns none.** `Popover.Content` defaults
  to `flex flex-col gap-4`; leave that in place and every divider gains 16px of air the list
  never had. Set `gap-0`, give each band the same `p-1`, and let the divider carry the
  separation — one inset for everything: a row's text, a group heading, tab labels, and a
  footer link all land on the same line.
- **User-uploaded images render in fixed, center-cropped containers** — `object-cover` inside
  an `overflow-hidden` frame, separated from the surface by an inset hairline rather than an
  outward border that can clash with the photo. Lightbox and zoom views are the declared
  `object-contain` exception.
- **Screenshots are captured to fit their slot** — at a smaller viewport or cropped to a
  partial view — never shrunk into place until the UI inside them is illegible.
- **Heterogeneous menus use structure, not flat link lists.** A dropdown mixing destinations,
  actions, and destructive operations gets groups, supporting text, or icons, inside the
  popover band-padding contract above.
- **A primary choice between few options renders as selectable cards** — title, supporting
  description, the selected card marked by the brand accent — not a bare vertical radio stack.

## Anti-patterns

- Do not wrap the note in a card, add decorative shadows, or place a permanent formatting
  toolbar above it.
- Do not introduce a second copy of the note title above the body; the breadcrumb segment is the
  only one.
- Do not leave dead space beneath an empty note; the remaining document surface must accept
  focus.
- Do not introduce arbitrary colors, widths, typography values, or raw form controls.
- Do not hand-roll `cursor-pointer`, a hover lift, or a hover shadow on a control — the contract
  is global (see Interaction states).
- Do not add Mermaid theme variables in response to an unreadable diagram — they lose to the
  diagram's own `classDef`, `style`, and `linkStyle`. **Diagram export is the exception, and only
  at export time:** a diagram leaving the app lands in a document whose background we do not
  control, so the reader picks the palette (our light and dark token sets as presets) and
  whether to paint a background at all — nothing in the editor changes.
- Do not render a chip, badge, or control for a value that is not set — an empty field shows
  nothing on a card and an em dash in the property panel. The agent context bar's zero-count is
  the one sanctioned exception.
- Do not repeat the page title as the trailing breadcrumb crumb; the breadcrumb carries
  ancestors and the exit path, the `h1` names the current page.
- Do not render reference-specific background highlights, left-border callouts, or a separate
  bibliography below notes.
- Do not accept draw.io conversions from the general Suggestions inbox, render exported SVG as
  application HTML, enable iframe autosave, or add diagram revision/history chrome to the
  current editor slice.
- Do not show raw tool identifiers as primary chat status, silently wait for a first token,
  duplicate a prompt during retry, or hide chat entirely on mobile.
- Do not give a tool call a row, a name, or a disclosure of its own. The row is the subject it
  touched; the call is a pass inside it. Do not label a sources row by how many calls it opens onto, and
  do not print a count above the items it counts. Do not echo raw payloads or version-retention
  housekeeping copy.
- Do not wrap an approval, or the change preview inside it, in a card; do not repeat the change
  awaiting approval in the turn's touched list — it is already on screen in full.

## Agent context and transition UX

Agent context is ambient and has no raw JSON UI. The chat follows the user's actual interaction
focus in split panes without reordering panes or changing the URL-primary tab. Same-project
movement is silent. An ambiguous cross-project continuation uses one concise text clarification
naming both projects and offering either the existing New chat control or continuing in the
current chat — no structured resolution card or model-controlled navigation.

## Responsive application contract

- Standard Tailwind breakpoints only (`base`, `sm`, `md`, `lg`, `xl`, `2xl`); no bespoke
  viewport breakpoints. The note editor's container queries are the intentional exception
  (they respond to pane width).
- Base layouts prioritize one readable task at a time; dense master-detail and workbench layouts
  collapse to route-backed drill-down surfaces.
- Interactive controls on compact and touch layouts have a minimum 44 × 44px target;
  desktop-only dense controls may remain smaller from `md` upward.
- The application shell owns `100dvh` and prevents document-level overflow; boards, matrices,
  code editors, and independently scrolling panes may own intentional overflow.
- Compact bottom actions and composers include safe-area padding where they meet the viewport
  edge.
- Below `2xl`: contextual chat, suggestions, and project memory use a full-width Sheet on phones
  and a constrained Sheet from `sm`; Todo details use full-page routes.
- At `2xl`: the sidebar, content, and 24rem contextual panel may appear simultaneously, with
  independent scrolling; desktop content measures are preserved.
- Responsive geometry must be identical in light and dark modes; only semantic token values
  change.

### Sync review

The review dialog follows `components/shared/sync-review.ts`: 4px binds title/status,
label/value and row/caption; 12px separates fields and rows; 24px separates content
groups and the dialog frame; 40px separates saved changes from unreadable recovery
items. The title uses `text-lg font-semibold`, group headings use `eyebrow`, values
use foreground body text and labels use muted `text-label`. Changed values use the
shared brand evidence wash. Connection state is inline. Queued changes sync without
a required action. Removing local intent requires a separate confirmation step.

### Initial workspace download

The app frame and sidebar appear while the first workspace download is in progress. Projects and
notes fill in after each committed page. Incomplete lists show loading, never empty-state creation
prompts. Tree expansion and navigation remain available; creation, moves, and reorder controls wait
for complete inventory. Record views use their own readiness; collection screens wait for the full
initial inventory before showing counts and empty states.

The content area says “Downloading your workspace…” and shows the number of downloaded items.
Use an indeterminate, reduced-motion-aware indicator: the total is not yet known. Announce status
changes politely without announcing every record. Failures and offline state keep the sidebar and
saved records visible, with retry when connected. Preserve the existing shell geometry and themes.
