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

3. Bump the changed package version:

   ```bash
   pnpm --filter dotwright-pixelscript exec npm version patch --no-git-tag-version
   pnpm --filter dotwright-editor exec npm version patch --no-git-tag-version
   ```

4. If the parser version changed, update `dotwright-pixelscript` in `packages/editor/package.json`.
5. Publish the parser before the editor:

   ```bash
   pnpm release:pixelscript
   pnpm release:editor
   ```

6. Upgrade Morthvale to the published versions and run its production build.

Do not add visual-editor behavior directly to either application wrapper. Product-specific wrappers own persistence and metadata; shared interactions belong in `packages/editor`.

## Storage

Files are saved under the `dotwright.files.v1` local-storage key. Clearing browser site data removes them. Cloud storage and accounts can be added later without changing the core PixelScript document format.
