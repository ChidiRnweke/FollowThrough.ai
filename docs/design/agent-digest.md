# Design system — derived agent digest

> Machine-oriented digest of docs/design/design-system.md. Usage rules only. Values live in src/routes/layout.css. Conflict → flag, don't guess. Uncovered decision → append to docs/design/design-system.md.

## identity

- theme: stone(hue~~107) neutrals + teal(hue~~186) primary. one accent.
- light surfaces = paper, not white: bg/card/popover on stone hue, --sidebar held a step below. dark unchanged. muted-fg darkened only to clear AA vs paper
- surface rule: homogeneous scannable rows = borderless divided list (hairline + row-interactive wash). card ONLY for heterogeneous content or self-owned actions. never card-wrapping-bordered-rows
- widget gallery = the one tile exception: whole widget in its embed frame on a --muted mat, ONE scale (0.75 in 2 cols from 768px content, 1 in 1 col), cap 480/420 cut on a part boundary + "Continues below · Open to see all of it" band, inert preview, lazy render, title + meta line ("In {note} · Updated {d Mon}"), actions always visible. widget page = one title edited in place + lasting status line; Edit JSON is a focused mode with line numbers and plain-words problems; chat docks beside a widget while the content keeps 688px after rail, sidebar, 384px panel and margins (sheet otherwise).
- principles: color=information | chrome-defers-to-document | data=gray
- teal=interactive/primary + identity accents (active nav, selected segment, provenance chips, product mark). red=destructive-only. all else gray.
- brand token: --brand (=primary light, lifted teal dark) for identity accents/washes. mark=brand-mark.svelte, always at top of sidebar icon rail.
- project identity=brand teal, NEVER per-project hues. sidebar project icon, Badge variant="brand", breadcrumb links, chat origin line, artifact format badges, project-overview resource icon chips. canonical wash recipe=badge brand variant (text-brand + bg-brand/10, dark:bg-brand/15) — no separate wash tokens.
- voice: calm/dry/second-person, one sentence w/ period, no exclamations, celebrates absence of work. empty states=empty-state.svelte (icon+voice line+≤1 action), never blank space. two sizes: default slot (bare muted icon, inline gaps/panels) vs size="large" hero (drawn `Scene.*` from $lib/components/icons/scenes, draws in on mount, teal dot lands last; foreground statement, pages/whole sections). props are a union: slot=`icon`, hero=`scene`+`label`.
- icons: ONLY `import * as Icon from '$lib/components/icons'` → `<Icon.Search />`. no lucide/any icon lib (audit `no-icon-library`; swap shadcn CLI imports on add). Through-line: 24 grid, 1.75 stroke, round. marks (places/things) end in a dot `ft-accent`; utility (verbs/arrows/editor) no dot. dot=only accent, brand only under live ancestor (aria-current/aria-pressed/data-state on|active/data-active). motion is CSS-only in layout.css (retrace+land on live, ~630ms via --duration-icon-*; fade on leave; loop for sync; hover/focus outside the rail and sidebar rows replays it with an ink dot; sidebar rows wash + 1px lift instead); never animate icons per component. styling a control active ≠ live: set aria-current/aria-pressed. moments (once, keyed on a watched change via `Increases`, never on load): checkbox draws its check, todo completion sweeps a strike, copy tick draws after the clipboard write resolves, an arrival in the bell swings it (`ft-ring`), send lifts the arrow off (`ft-launch`). Theme glyph=sun in light, moon in dark, shown by .dark in CSS; a switch (not a page load) morphs one body into the other. Preferences=switch, Settings=gear, Skill=workflow mark, Diagram=two-box mark.

- connector logos (ADR 0049 amends 0044): third-party marks are content, drawn ONLY by `ConnectorLogo` (components/connectors, shadcn Avatar, rounded-md, sm/default/lg = 24/36/48px) on the near-white `--logo-plate` + `--logo-plate-ring` in both themes. never in chrome, never currentColor, never animated. sources: catalog → SVG Logos mark if square enough, else vendor-published icon ≥96px (registry or site), recorded by scripts/record-connector-catalog.ts into static/connector-logos (ADR 0051); custom → server icon served from our origin; else monogram in `--logo-plate-foreground`. chat reads the call's frozen label (catalog → mark, custom → monogram), never the slug. review every new mark in both themes.

## tokens.color (semantic only — never raw oklch/hex/tailwind palette)

- bg/fg: document surface + body text
- card/popover: light=flat+border, dark=lighter step. elevation: light=border, dark=lightness. shadows≈none
- primary: 1 primary action per view max. links, active states, focus affordances
- secondary: stone-derived (zinc RETIRED). light oklch(0.955 0.006 106.5)/fg oklch(0.228 0.013 107.4); dark oklch(0.286 0.016 107.4)/fg oklch(0.988 0.003 106.5)
- muted(-fg): metadata, timestamps, placeholders, provenance captions, inactive
- accent: hover/selected wash only (=muted)
- destructive: delete/irreversible only. never validation/emphasis
- border/input/ring: hairlines. dark=white-alpha 10–15% — never hardcode gray borders
- success: light oklch(0.55 0.09 155), dark oklch(0.68 0.11 155). completed/confirmed
- warning: light oklch(0.62 0.1 75), dark oklch(0.74 0.12 75), fg dark-stone both modes. due-soon/degraded/contradicts
- chart-1..5: TEAL ordinal ramp (hue~186, lightest→darkest, validated both modes). series order = brand, chart-2, chart-5, chart-3, chart-1 (never cycled; widgets cap 5). part-of-whole remainder = chart-1. no status colours in charts; prefer one series
- sidebar-*: nav rail only. sidebar-primary=brighter teal=active nav item

## tokens.type

- font-sans: Inter Variable — body, chrome, metadata, controls. hierarchy via size/weight/color
- font-serif: Newsreader Variable — DISPLAY ONLY, reached solely via `page-title`/`note-title` utilities. never hand-applied, never chrome/metadata. base h1..h6 stays Inter
- font-mono: JetBrains Mono. code, mermaid/drawio source, inline code, IDs, URLs. ligatures: off editable, ok read-only
- REJECTED (do not relitigate): mono metadata — reads as developer tool, breaks mono=code
- NAMED SCALE (layout.css utilities — no raw heading size classes in app code):
  - `page-title` 3xl/500/serif/tight — one per page (page-shell h1 + custom-header pages)
  - `stat-value` 2xl/600/tight/tabular — a dashboard figure, ALWAYS with a caption line beneath, left-aligned
  - `stat-value-hero` 5xl/600/tight/tabular — the ONE answer a dashboard leads with, over its sentence
  - `section-title` base/600/tight — real content sections (settings groups, skill editor sections)
  - `eyebrow` xs/500/uppercase/wide/muted-fg — labels a GROUP of items below it (list-group labels, table heads, kanban column headers)
  - `provenance-caption` xs/muted-fg — annotates ONE item (timestamps, provenance)
  - body sm (base) · `note-title` clamp/600/serif (note editor only)
- form labels: shadcn `Label` (and `Field.FieldLabel`) = xs/500/muted-fg — label recedes, value leads. `Field.Title` stays sm/500 fg over `Field.Description` xs/muted (settings rows). override per-site if a dialog label needs prominence
- ladder: eyebrow/caption (xs) → body (sm) → section-title (base) → page-title (3xl) → note-title (clamp)
- spacing ladder (layout.css `--spacing-*`): bind 4 / item 8 / row 12 / group 24 / section 40. vertical stacks (space-y, gap on flex-col/grid) use only these — not machine-checked; a numeric stack gap is a review finding. icon↔label gaps stay numeric
- todos are divided rows (todo-row.svelte), never cards; one muted meta line; project = text-brand on rows (badge wash is for chips); drag = opaque brand/20 wash + 2px brand drop line, no shadow; board columns are hairline-separated zones with titles above the rules; rows are square (rounding bends divide-y hairlines), 8px title→meta, py-4; column title shares the row inset (dot over checkbox); trailing controls overlay on hover, no reserved width; columns flex-1 min-w-64
- scheduled runs: a schedule = ONE SENTENCE whose words are the controls (Select/time Input/zone Popover/Textarea/mode Select at text-base) — no dialog, no labelled form, no helper text, no icons; control words = text-brand font-medium, connecting words plain foreground OUTSIDE the controls ("Every [weekday] at [08:00] [Brussels time],"); prompt text-sm min 3 lines; sentence max-w-2xl (narrower than its runs); page title always full ink; run start = toolbar INSIDE the prompt field (InputGroup block-end addon, like the composer): `+` adds project/skills, chips only for what is set (project Badge brand, skill Badge secondary + skill glyph), model at right as name + muted `· default`; stale chip keeps its name + muted mark (`· archived`/`· turned off`) + one caption; schedule model list: no vision tab, opens downward; spacing: sentence rows gap-row, captions gap-item under it + gap-bind apart, new-schedule action gap-group, runs gap-section; heading gap-row above its divided list (NEVER gap-group: it floats), lists bleed -mx-3; new schedule = same page + one button; existing saves each change at once (prompt on blur). list = divided rows at reading measure: Switch (pause) + title + one caption + max one brand badge ("Waiting for you" before "N new"). run row = when + one line, a link that opens the chat in the right panel. vocabulary: schedule, run — never task.
- ONE bell (components/shell/attention): groups in order "Waiting for you" / "Finished while you were away" / "Memory to review"; badge = sum. new attention = a group here, never a second bell or a rail badge.
- project-overview resource rows sit at base/500 — one step above the sm documents list, because a space outranks a document
- exceptions: right-panel + drawio chrome-bar titles, sidebar brand = chrome, not content scale
- chrome legibility floor: primary nav never below sm — workspace tab strip (h-10, sm labels), sidebar wordmark (base/semibold), empty-strip placeholder. xs=eyebrow/provenance only
- prose(editor): 16px, lh~1.7, @tailwindcss/typography mapped to tokens (links→primary, quotes→border, code-bg→muted)
- headings: w600 (Inter); display titles w500/w600 serif; tracking −0.01/−0.02em ≥20px

## tokens.shape+density

- radius base 0.625rem: md=buttons/inputs/chips, lg=cards/popovers/suggestion-cards, xl+=modals, full=avatars/dots
- density: compact. controls 32–36px chrome. roomy only in editor/reading
- sidebar = fixed 3.5rem icon rail (gutter: mark, panel toggle, destinations, jump tools, chrome, initials avatar→/profile; groups by spacing, tips side=right) + resizable project panel. panel + content = two sibling insets (rounded-xl, outward ring-foreground/10, 8px margins, 8px gutter); panel wordmark row h-10 = strip height. collapse hides panel, rail stays. --sidebar-width = panel only
- layout: 3 zones sidebar|document|right-panel(chat/review/todo, collapsible). boundaries=border hairlines, no shadows/blocks

## components

- base: shadcn-svelte, extend don't fork. edra shadcn flavor shares tokens — verify after edra customization
- icons: lucide-svelte. size-4 chrome, size-3.5 chips/captions. currentColor only
- buttons: default(teal)=single primary/view. else secondary/ghost/outline. destructive=click destroys
- interaction contract: every clickable surface = cursor:pointer + 1px hover/focus lift @ --duration-micro/--ease-standard, returns to 0 on :active. motion NOT elevation — no hover shadows. exceptions (cursor only, no lift): menu/select/command rows, a control holding a nested control, sidebar tree rows
- stated in exactly 3 places: buttonVariants.base (ui/button/button.svelte), @utility row-interactive, @utility tactile (bare <button>/<label>). cursor comes from the @layer base tag+role rule in layout.css — NEVER hand-roll cursor-pointer. a cursor-* utility still wins (cursor-grab handles, cursor-col-resize, cursor-text)
- focus ring visible on everything interactive. keyboard-first
- dark mode: class .dark, first-class. test every component both themes
- charts: shadcn Chart over LayerChart; helpers in ui/chart (chartConfigOf, layerSeriesOf, seriesColor, remainderColor, valueTick, countTick for count axes)
- dashboards: plain-language, NO cards/boxes, NO new colours. hierarchy = one stat-value-hero answer + meter, then stat-value figures over captions, section-title headings w/ inline count + teal vs gray. teal=agent activity; warning/destructive never a state. fixes = "What to do" divided list right under the answer, each row with its fixing action; no attention tab. lists paginate at 5 (shadcn Pagination + "1–5 of 18" provenance-caption). charts: unit in subtitle + computed conclusion sentence beneath; stacked by-kind only as a toggle mode w/ legend; emphasis within one series = --brand current, --chart-2 rest. project name in a sentence = text-brand italic font-medium, no wash (Inter italic, never display face). whole everyday words, no coined nouns ("lookups")
- node-link maps: LayerChart SVG primitives over a force layout settled before drawing (no motion). fill by kind in chart order, never-read = hollow ring; read edges --brand 1–4px, links 1px muted under. never draw every pair: threshold, top-3 pairs per item when dense, groups apart w/ faint bridges, ambient item's pairs only when selected, edgeless items listed below, table first past 150 items; every reduction captioned + undoable. focus keeps neighbourhood coloured, rest --chart-1

## ai-provenance (signature — no per-feature variants)

- NO dedicated AI hue (no violet). shape carries meaning
- applies: suggestion cards, inserted todos, backlink chips, reference cards, agent chat proposals
- accepted block: teal gutter dot beside block, hover=provenance, first user edit clears. inline nodes self-identify, no dot
- rejected: no trace
- nothing AI-made indistinguishable from user writing until user edits it

## editor.nodes

- todo: inline checkbox+title, reads as prose line. done=strikethrough muted-fg. overdue=warning date. hover=due/owner. click=right-panel detail
- backlink chip: secondary/muted pill. relationship on hover. contradicts→warning tint (only relationship with color)
- reference card: icon+title+tier-badge(docs/standard/vendor/blog)+relevance-note muted-fg. docs/standards outrank blogs visually
- diagram frame: card+hairline, header=kind(mermaid/drawio)+actions(edit/promote/regenerate). mermaid error=muted error state inside frame + failing source, never blank
- widget embed = framed object at full note measure, my-group: rounded-xl, inset 1px --border ring, --card fill (the note's surface in both themes); filled band (--widget-band = muted wash, hairline bottom) = Icon.Widget + title 14/500 + root Card description text-label muted ≤2 lines + ghost Open. root Card draws no box. body 20px under band, 24 sides/bottom (16 all round <448px). inside: section heading 16/600 is the largest text, binds 8px; text 14/20; control label above, 13/500 muted, 4px; captions 12/16 4px apart; gaps on the ladder (section 40 controls→result). 2-col table = term (600, 30%) + text, stacks <448px. ≤4 options that fit one row = outline toggle pills, else Select, never an orphan pill. callout = --muted + Icon.Info. failure = what + why + fix in place, never an empty box. own page: no band/ring, description = lead. note prose/editor rules never reach inside
- mermaid edit mode = canvas: fixed box, both-axis scroll, floating −/%/+ on the canvas (not toolbar), ctrl/⌘+wheel + pinch continuous, % resets. zoom transient, NEVER writes node.attrs.width. centring on a scrollable canvas MUST be `safe` — plain center/margin:auto puts overflow past the scroll origin
- mermaid theme = our tokens only (background/foreground/muted/muted-fg/border/surface + brand on sequence activations). theme vars LOSE to a diagram's own classDef/style/linkStyle, so do not add more of them to fix an unreadable diagram
- editor cursor: .tiptap=text, non-text node views/images/media/diagrams=default, nested [contenteditable=true]=text again. a light-mode I-beam over a pale diagram fill is invisible

## chat panel

- sidebar surface tone. user turn=right-aligned + brand wash (bg-brand/10, dark:bg-brand/15, text
  stays foreground), agent=flush left, no container. NO per-role palette beyond that one wash. NO
  visible author labels — side carries it, sr-only restates it
- thread reads DOWNWARD, never bottom-anchored: on send the newest question scrolls to top of port
  and the answer fills space reserved below it (thread-anchor.ts). reserved space collapses as the
  answer grows; once the answer outgrows the port, follow-the-bottom resumes. following never
  scrolls backwards
- turn reports things touched, not calls made. sources row=ONE per turn, inline collapsible, NEVER a
  dialog. sources row label counts subjects by kind, but NAMES up to 2 uploaded files ("Read MSA.pdf,
  SOW.docx and 1 note"); extra files="N more attachments"; unnamed file stays counted
- disclosure is EARNED: a chevron only where something sits behind it the row cannot already say.
  reads of one thing link out w/ no chevron; no generic args+result fallback bucket
- animated-height disclosure @ --duration-disclosure (200ms), opt-in via chat-disclosure utility
- agent proposals/approvals=flat block marked by teal hairlines, NEVER a card

## motion (expressive, budgeted)

- svelte springs=physical (panels/cards/reorder), css=micro
- budget priority: 1) suggestion lifecycle: card springs in; Accept→card travels to destination (todo settles, chip pops w/ overshoot); Dismiss→quick exit. 2) panel slide choreography, animated-height tool rows. 3) hover lift = 1px @ --duration-micro (125ms), no shadow
- springs settle <400ms, no wobble. prose NEVER animates. 1 orchestrated moment/interaction
- prefers-reduced-motion→fast fades. day one. the hover lift is opted OUT entirely (unlayered block in layout.css), not just un-transitioned — the base guard only collapses durations, which turns a lift into a jump

## copy

- plain verbs, sentence case. name what user controls, not system internals
- action name stable through flow (Accept→Accepted)
- errors: what+fix, specific, no apology. empty states: invitation to act

## definition-of-done (per component)

[ ] light+dark ok (white-alpha borders)
[ ] keyboard focus visible
[ ] reduced-motion respected
[ ] zero hardcoded color/font/radius
[ ] motion within budget
[ ] copy rules followed
[ ] AI-touching → provenance treatment + standard card

## hard rules

- missing token → add token first (src/routes/layout.css + docs/design/design-system.md) → then build
- check shadcn/edra component exists before creating new
- src/routes/layout.css=values, docs/design/design-system.md=usage, this file=digest. digest conflicts with source → source wins, update digest
- Icon.Link = woven chain (two links, chain-emoji angle, upper ends in dot); used for backlinks + relate actions. moment `snap` (AgentAction `moment="snap"`, `.ft-snap`): links slide together, dot lands, once per click.
- connection relations: open circle = item in view, dot = other item. Icon.ReadTogether = two overlapping circles, dot in overlap (read in same chats). Icon.LeadsTo = circle → arrow → dot (read next). Icon.ReadAfter = dot → arrow → circle (read first). recorded link stays Icon.Link. item dialog empty sections = kanban treatment: heading kept, scene size-16 + one quiet line. Scene.ReadAlone / Scene.Unlinked / Scene.NothingNext / Scene.NothingBefore.
