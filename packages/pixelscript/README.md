# dotwright-pixelscript

The shared PixelScript parser and Canvas/Pixi rendering engine for Dotwright and Morthvale.

```ts
import { parsePixelArt, renderPixelArtToCanvas } from "dotwright-pixelscript";
```

PixelScript supports filled primitives, lines, quadratic and cubic curves, paths, gradients, grouped blur effects, numeric expressions, and cuts.

## Pixel layers

Painted artwork can coexist with scripted shapes:

```text
canvas 4 2
pixels 0 0 4 2 #ff0000,$primary 0:1,1:3,2:2,0:2
```

Append `@` and an integer opacity percentage to a palette color, e.g.
`#ff5500@25` or `$primary@60`. Canvas and Pixi composite each span at that
alpha, even over empty space. Omit the suffix for opaque ink.

Syntax: `pixels x y width height palette runs`. Palette entries are comma-separated six-digit hex colors, color aliases, or `$runtimeVariables`. Index `0` is transparent; palette indices start at `1`. Runs are comma-separated `index:count` pairs in row-major order and must fill the grid exactly. Use `-` for an empty palette. Each layer is limited to 512×512 pixels and 256 palette entries.

`encodePixelGrid`, `decodePixelGrid`, and `PixelGrid` are exported for tools. A parsed layer remains one native `pixels` command, rendered as crisp horizontal spans by both Canvas and Pixi. Existing cut and blur groups also work with pixel layers. Artwork is limited to 1,000 commands and 1,048,576 total pixel cells.
