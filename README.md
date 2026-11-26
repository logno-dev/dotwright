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

## Storage

Files are saved under the `dotwright.files.v1` local-storage key. Clearing browser site data removes them. Cloud storage and accounts can be added later without changing the core PixelScript document format.
