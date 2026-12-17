# Dotwright

A code-driven, client-side pixel art workshop built with SolidJS and Vite.

Dotwright combines a PixelScript code editor with direct-manipulation drawing tools. Artwork files are stored in the browser with `localStorage`; no account or server is required.

## Features

- PixelScript with syntax highlighting, completion, linting, and optional Vim bindings
- Rectangle, circle, ellipse, triangle, line, quadratic, Bézier, path, and stroke-path tools
- Editable endpoints and control handles
- Move, rotate, cut, zoom, pan, center, and fit controls
- Whole-pixel placement and dimensions
- Local file library with duplicate and delete actions
- Native-resolution PNG export
- Named animation frames, per-frame timing, and loop preview. Add, duplicate,
  reorder, or remove frames in the timeline. Save locally keeps the whole
  animation in one file; Export PNG writes the selected frame. Older files
  open as one frame and the first frame remains the library thumbnail.

## Development

```bash
pnpm install
pnpm dev
```

Create a production build:

```bash
pnpm build
pnpm preview
```

The `dist/` directory is a static site and can be deployed to Netlify, Vercel, Cloudflare Pages, GitHub Pages, or any static host.

## Shared packages

Dotwright is the canonical source for the editor used by both Dotwright and Morthvale:

- [`dotwright-pixelscript`](https://www.npmjs.com/package/dotwright-pixelscript) owns parsing, transformations, and Canvas/Pixi rendering.
- [`dotwright-editor`](https://www.npmjs.com/package/dotwright-editor) owns CodeMirror, visual tools, preview interactions, shared styling, and the reference sheet.

Dotwright uses workspace dependencies while developing these packages. Morthvale consumes pinned npm versions and keeps only its game-specific metadata, publishing, versions, runtime-variable, and equipment-preview adapters.

### Releasing shared changes

1. Make editor and parser changes in `packages/`.
2. Build and test Dotwright:

   ```bash
   pnpm build
   ```

3. Build, bump, and publish the editor with one command:

   ```bash
   pnpm release patch
   ```

   Replace `patch` with `minor` or `major` as needed. The editor is the default;
   `pnpm release:editor patch` is an equivalent explicit form.

   If publishing fails after the version was bumped, retry the current version
   without another bump:

   ```bash
   pnpm release retry
   ```

   The explicit package forms are `pnpm release:editor retry` and
   `pnpm release:pixelscript retry`.

4. Release PixelScript explicitly when the parser changes:

   ```bash
   pnpm release:pixelscript patch
   ```

5. If the parser version changed, update `dotwright-pixelscript` in
   `packages/editor/package.json`, then release the editor after the parser.
6. Upgrade Morthvale to the published versions and run its production build.

Do not add visual-editor behavior directly to either application wrapper. Product-specific wrappers own persistence and metadata; shared interactions belong in `packages/editor`.

## Storage

Files are saved under the `dotwright.files.v1` local-storage key. Clearing browser site data removes them. Cloud storage and accounts can be added later without changing the core PixelScript document format.
