---
title: 'ADR 0054: Return rendered previews to MCP hosts as image content'
description: MCP hosts can see how a note or diagram renders. Two MCP-only tools return PNG image content, and the server draws draw.io with a vendored copy of draw.io's offline viewer.
---

## Status

Accepted. Adds MCP image content beside the text results of ADR 0035 and the tool list of
[ADR 0051](../0051-list-every-tool-to-mcp-hosts/).

## Context

An agent in an MCP host wrote a design note with five styled draw.io diagrams. It had no way to
see the result. It could not create a stored draw.io diagram, so it pasted one diagram into the
note as a fenced ` ```drawio ` block. The editor shows that block as code. The agent could not
tell, because no tool showed it how the note renders. The PDF export link was too long for the
host to fetch, and the host could not reach the network.

The in-app agent has a canvas. After it presents a diagram, a picture comes back on the next
turn. An MCP host has no canvas, and every MCP result was one JSON text block.

The server could not draw draw.io:

- The app gets a diagram's SVG from the embed at `embed.diagrams.net`, inside the user's browser.
- The export renderer draws Mermaid itself, but uses the SVG the browser stored for draw.io.
- A diagram an agent creates has no stored SVG until a user opens it in the app.
- `embed.diagrams.net` answers `403` to every request whose user agent says `HeadlessChrome`, and
  `200` to the same request from ordinary Chrome. Its operators refuse headless browsers on
  purpose, and we do not get around that.

## Decision

- Two tools, `preview_diagram` and `preview_note`, exist only on the MCP surface. Their catalog
  entries carry `surface: 'mcp'`. They are a separate tool kind, `RenderingTool`, so the in-app
  harness never meets one and in-app `search_tools` never ranks one.
- A rendering tool's result is a JSON report in a text block, then one MCP `image` block per
  picture, each a `image/png`. The report names each picture by its position, counted from 1.
- `preview_diagram` draws a diagram's current revision, including a draft, and says whether that
  revision is published.
- `preview_note` lists, in document order, every draw.io, Mermaid and widget embed in the note,
  and says whether each one shows. It flags a code block that holds draw.io XML, which the note
  shows as code. A broken entry carries advice that names the tool to fix it with.
- The server draws draw.io with `viewer-static.min.js` from draw.io's own release, vendored in
  `assets/drawio/` (Apache-2.0). It runs in the same disposable Chromium as the export renderer.
- A preview page may fetch only `GET` requests under three fixed URL prefixes. Nothing an author
  writes chooses them:
  - the icon origin, `DIAGRAM_ICON_ORIGIN`, where `search_icons` points;
  - `https://app.diagrams.net/img/lib/`, where the viewer resolves the pictures of draw.io's
    built-in libraries (`img/lib/azure2/…`, `img/lib/mscae/…`);
  - `https://viewer.diagrams.net/stencils/`, where it loads the stencil files of `mxgraph.*`
    shapes.

  `DRAWIO_ASSET_ORIGINS` names the two draw.io origins. They are the vendored viewer's own
  defaults, so a preview draws what the editor draws. The rule matches prefixes, not origins:
  `viewer.diagrams.net` also serves an open proxy, and a note must not reach an address its author
  chose through it. Pictures under these prefixes are inlined before rasterizing, each within the
  time icon search allows the icon origin. A picture from any other address stays blank. Both
  draw.io origins answered a headless browser with `200` and `access-control-allow-origin: *` on
  2026-11-29. An export page still fetches nothing: it draws Mermaid and saved SVG, which name
  nothing to fetch.

- Drawing stops when the MCP call is cancelled, or after the 30-second budget the export already
  has.
- A source the renderer refuses, such as Mermaid that does not parse, is a failure value in its
  own place. The renderer's message is kept, without Playwright's prefix and stack frames.
- Nothing is stored. A draw.io diagram's published preview stays the SVG its editor exported.

## Consequences

- An MCP agent can check its own diagram or note before it tells the user it is done.
- The vendored viewer is 5.2 MB, and someone must update it. `assets/drawio/README.md` names the
  release, the file's hash and how to update it.
- Stencil libraries and library pictures draw as they do in the editor. Libraries the viewer loads
  as scripts (`shapes/*.js`, such as some cloud sets) stay out, because the page loads no remote
  script.
- A preview depends on draw.io's servers for these assets, as the editor already does.
- Each call that draws starts a Chromium process, as each document export already does. A note
  with nothing to draw starts none.
- Measured end to end over MCP on 2026-11-28 with a note holding one styled draw.io diagram, two
  Mermaid blocks (one invalid) and a pasted draw.io code block:
  - The report is 250 tokens in cl100k.
  - The draw.io image is 1336 × 456 px and the valid Mermaid image is 866 × 126 px, at twice the
    CSS scale. At width × height / 750, that is about 810 and 145 image tokens.
  - No cap is set on how many images one note returns; at this size a note with ten diagrams
    costs about ten thousand tokens.

## Evidence

- `src/lib/server/services/deliverables/diagram-rendering.ts` holds `preview`, the viewer step and
  the icon route.
- `diagram-rendering.spec.ts` draws styled draw.io XML offline at the size its shapes span,
  reports a bad source in its own place, fetches icons only from the icon origin, draws library
  pictures and stencils without reaching draw.io's proxy, and stops when its caller does.
- `src/lib/server/controllers/previews/note-preview.spec.ts` checks every kind of embed.
- `mcp-tool-factory.spec.ts` checks that `preview_note` answers with a report and an image block.
