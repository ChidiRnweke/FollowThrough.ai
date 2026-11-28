# Vendored draw.io viewer

`viewer-static.min.js` is draw.io's own offline viewer, from
[jgraph/drawio](https://github.com/jgraph/drawio) release `v32.7.7`
(`src/main/webapp/js/viewer-static.min.js`), under the Apache License 2.0 in `LICENSE`. It bundles
pako (MIT and Zlib), DOMPurify (Apache-2.0 or MPL-2.0) and the Babel regenerator runtime (MIT),
whose notices stay in the file.

The server loads it into a headless Chromium page that has no network access, and draws a
diagram's stored mxfile XML to SVG for the MCP preview tools (ADR 0054). embed.diagrams.net
refuses headless browsers, so a vendored copy is the only way to render draw.io without a user's
browser.

SHA-256: `96a2186cdecaf94c51d414871029ec0a6a39e8e189c400f06bd99e49eb52bbc9`

To update, download the file from a newer release tag, check its `EditorUi.VERSION`, replace the
file and this README's tag and hash, and run the preview rendering spec.
