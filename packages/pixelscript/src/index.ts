import { FillGradient, Texture } from "pixi.js";
import { decodePixelGrid, pixelInk, type PixelGrid } from "./pixelGrid.js";
export { decodePixelGrid, encodePixelGrid, pixelInk, type PixelGrid } from "./pixelGrid.js";

export type PixelArtAsset = {
  id: string;
  key: string;
  name: string;
  category: string;
  regionId?: string | null;
  width: number;
  height: number;
  source: string;
  variables: PixelArtVariables;
  isActive?: boolean;
  publishedVersionId?: string | null;
  draftCount?: number;
  publishedCount?: number;
  hasPublishedVersion?: boolean;
  createdAt?: Date | string | number;
  updatedAt?: Date | string | number;
};

export type PixelArtVariables = Record<string, string | number>;

export const PIXEL_ART_CATEGORY_DIMENSIONS: Record<string, { width: number; height: number }> = {
  Equipment: { width: 48, height: 48 },
  Abilities: { width: 32, height: 32 },
  Backgrounds: { width: 320, height: 180 },
  Characters: { width: 64, height: 64 },
  Creatures: { width: 64, height: 64 },
  Items: { width: 36, height: 40 },
  Quests: { width: 40, height: 40 },
  World: { width: 48, height: 48 },
  Other: { width: 48, height: 48 },
};

export const getPixelArtCategoryDimensions = (category: string) =>
  PIXEL_ART_CATEGORY_DIMENSIONS[category] || PIXEL_ART_CATEGORY_DIMENSIONS.Other;

export const stripPixelArtCanvasCommand = (source: string) =>
  source
    .split(/\r?\n/)
    .filter((line) => !/^\s*canvas\s+/i.test(line))
    .join("\n")
    .replace(/^\s*\n/, "")
    .trimEnd();

export const pixelArtSourceWithCanvas = (
  source: string,
  width: number,
  height: number,
) => /^\s*canvas\s+/im.test(source)
  ? source
  : `canvas ${width} ${height}\n${source}`;

const shiftedPixelArtExpression = (expression: string, offset: number) => {
  if (offset === 0) return expression;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(expression)) {
    const shifted = Number(expression) + offset;
    return Object.is(shifted, -0) ? "0" : String(shifted);
  }
  return `(${expression})${offset > 0 ? `+${offset}` : offset}`;
};

/**
 * Shifts every active drawing coordinate while preserving comments, spacing,
 * sizes, colors, and other command arguments.
 */
export const shiftPixelArtSource = (source: string, offsetX: number, offsetY: number) => {
  if (offsetX === 0 && offsetY === 0) return source;

  return source.split(/\r?\n/).map((line) => {
    const commentIndex = line.indexOf("//");
    const code = commentIndex >= 0 ? line.slice(0, commentIndex) : line;
    if (!code.trim()) return line;

    const tokens = Array.from(code.matchAll(/\S+/g)).map((match) => ({
      value: match[0],
      from: match.index,
      to: match.index + match[0].length,
    }));
    const operation = tokens[0]?.value.toLowerCase();
    const coordinateOffsets = new Map<number, number>();
    const pair = (xIndex: number, yIndex: number) => {
      coordinateOffsets.set(xIndex, offsetX);
      coordinateOffsets.set(yIndex, offsetY);
    };

    if (["rect", "circle", "ellipse", "pixels"].includes(operation)) {
      pair(1, 2);
    } else if (operation === "triangle") {
      pair(1, 2);
      pair(3, 4);
      pair(5, 6);
    } else if (operation === "line") {
      pair(1, 2);
      pair(3, 4);
    } else if (operation === "quadratic") {
      pair(1, 2);
      pair(3, 4);
      pair(5, 6);
    } else if (operation === "bezier") {
      pair(1, 2);
      pair(3, 4);
      pair(5, 6);
      pair(7, 8);
    } else if (operation === "lineargradient") {
      pair(2, 3);
      pair(4, 5);
    } else if (operation === "radialgradient") {
      pair(2, 3);
      pair(5, 6);
    } else if (operation === "cut") {
      const shape = tokens[1]?.value.toLowerCase();
      if (["rect", "circle", "ellipse"].includes(shape)) {
        pair(2, 3);
      } else if (shape === "triangle") {
        pair(2, 3);
        pair(4, 5);
        pair(6, 7);
      } else if (shape === "line") {
        pair(2, 3);
        pair(4, 5);
      } else if (shape === "quadratic") {
        pair(2, 3);
        pair(4, 5);
        pair(6, 7);
      } else if (shape === "bezier") {
        pair(2, 3);
        pair(4, 5);
        pair(6, 7);
        pair(8, 9);
      } else if (shape === "path" || shape === "strokepath") {
        const pathOperations = new Set(["M", "L", "Q", "C", "Z"]);
        let index = shape === "strokepath" ? 3 : 2;
        while (index < tokens.length) {
          const pathOperation = tokens[index]?.value.toUpperCase();
          index += 1;
          if (pathOperation === "M" || pathOperation === "L") {
            pair(index, index + 1);
            index += 2;
          } else if (pathOperation === "Q") {
            pair(index, index + 1);
            pair(index + 2, index + 3);
            index += 4;
          } else if (pathOperation === "C") {
            pair(index, index + 1);
            pair(index + 2, index + 3);
            pair(index + 4, index + 5);
            index += 6;
          } else if (pathOperation !== "Z" && !pathOperations.has(pathOperation)) {
            break;
          }
        }
      }
    } else if (operation === "path" || operation === "strokepath") {
      const pathOperations = new Set(["M", "L", "Q", "C", "Z"]);
      const pathStartIndex = operation === "strokepath" ? 3 : 2;
      let index = pathOperations.has(tokens[pathStartIndex]?.value.toUpperCase())
        ? pathStartIndex
        : pathStartIndex + 1;
      while (index < tokens.length) {
        const pathOperation = tokens[index]?.value.toUpperCase();
        index += 1;
        if (pathOperation === "M" || pathOperation === "L") {
          pair(index, index + 1);
          index += 2;
        } else if (pathOperation === "Q") {
          pair(index, index + 1);
          pair(index + 2, index + 3);
          index += 4;
        } else if (pathOperation === "C") {
          pair(index, index + 1);
          pair(index + 2, index + 3);
          pair(index + 4, index + 5);
          index += 6;
        } else if (pathOperation !== "Z") {
          break;
        }
      }
    }

    const replacements = Array.from(coordinateOffsets)
      .filter(([index, offset]) => offset !== 0 && tokens[index])
      .map(([index, offset]) => ({
        from: tokens[index].from,
        to: tokens[index].to,
        value: shiftedPixelArtExpression(tokens[index].value, offset),
      }))
      .sort((left, right) => right.from - left.from);
    if (replacements.length === 0) return line;

    let shiftedCode = code;
    for (const replacement of replacements) {
      shiftedCode = shiftedCode.slice(0, replacement.from)
        + replacement.value
        + shiftedCode.slice(replacement.to);
    }
    return shiftedCode + (commentIndex >= 0 ? line.slice(commentIndex) : "");
  }).join("\n");
};

export const PIXEL_ART_RUNTIME_DEFAULTS: PixelArtVariables = {
  primary: "#7e9cd8",
  secondary: "#e6c384",
  skin: "#c8875d",
  hair: "#352d28",
  tunic: "#7e9cd8",
  metalBase: "#aeb4ba",
  metalHighlight: "#e1e5e8",
  metalShadow: "#626a72",
  metal: "#aeb4ba",
  metalDark: "#626a72",
  dark: "#626a72",
  leatherBase: "#8a6642",
  leatherHighlight: "#ad875f",
  leatherShadow: "#563d28",
  leather: "#8a6642",
  clothBase: "#7c766d",
  clothHighlight: "#99958e",
  clothShadow: "#656058",
  cloth: "#7c766d",
  woodBase: "#76533b",
  woodHighlight: "#9b7253",
  woodShadow: "#493225",
  wood: "#76533b",
  gem: "#98bb6c",
  quality: "#7e9cd8",
  accent: "#7e9cd8",
  trim: "#e6c384",
  glow: "#957fb8",
  upgradeLevel: 5,
};

export const parseStoredPixelArtVariables = (value: unknown): PixelArtVariables => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as PixelArtVariables;
  }
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as PixelArtVariables
      : {};
  } catch {
    return {};
  }
};

export const mergePixelArtVariables = (
  asset: Pick<PixelArtAsset, "variables">,
  runtime: PixelArtVariables = {},
): PixelArtVariables => ({
  ...parseStoredPixelArtVariables(asset.variables),
  ...runtime,
});

export const findPixelArtAsset = (
  catalog: Map<string, PixelArtAsset>,
  assetId: string | null | undefined,
  fallbackKey: string,
) => {
  if (assetId) {
    for (const asset of catalog.values()) {
      if (asset.id === assetId) return asset;
    }
  }
  return catalog.get(fallbackKey);
};

const EQUIPMENT_RARITY_COLORS = {
  common: { quality: 0xb8b4a7, accent: 0x8a8980, gem: 0x7e7a72 },
  uncommon: { quality: 0x98bb6c, accent: 0x6a8f55, gem: 0x98bb6c },
  rare: { quality: 0x7e9cd8, accent: 0x6588c4, gem: 0x7e9cd8 },
  epic: { quality: 0x957fb8, accent: 0x8064a2, gem: 0x957fb8 },
  legendary: { quality: 0xffa066, accent: 0xd27e48, gem: 0xe6c384 },
} as const;

const shiftColor = (color: number, amount: number) => {
  const channel = (shift: number) => Math.max(0, Math.min(255, shift));
  const red = (color >> 16) & 0xff;
  const green = (color >> 8) & 0xff;
  const blue = color & 0xff;
  const adjust = (value: number) => amount >= 0
    ? channel(Math.round(value + (255 - value) * amount))
    : channel(Math.round(value * (1 + amount)));
  return (adjust(red) << 16) | (adjust(green) << 8) | adjust(blue);
};

const mixColor = (from: number, to: number, amount: number) => {
  const ratio = Math.max(0, Math.min(1, amount));
  const channel = (shift: number) => Math.round(
    ((from >> shift) & 0xff) * (1 - ratio) + ((to >> shift) & 0xff) * ratio,
  );
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
};

const saturateColor = (color: number, amount: number) => {
  const red = (color >> 16) & 0xff;
  const green = (color >> 8) & 0xff;
  const blue = color & 0xff;
  const gray = red * 0.299 + green * 0.587 + blue * 0.114;
  const channel = (value: number) => Math.max(
    0,
    Math.min(255, Math.round(gray + (value - gray) * amount)),
  );
  return (channel(red) << 16) | (channel(green) << 8) | channel(blue);
};

export const equipmentPixelArtVariables = (
  rarity: keyof typeof EQUIPMENT_RARITY_COLORS | string | null | undefined,
  enhancementLevel: number,
  seed = 0,
  requiredLevel = 1,
): PixelArtVariables => {
  const rarityKey = rarity && rarity in EQUIPMENT_RARITY_COLORS
    ? rarity as keyof typeof EQUIPMENT_RARITY_COLORS
    : "common";
  const rarityPalette = EQUIPMENT_RARITY_COLORS[rarityKey];
  const rarityRanks: Record<keyof typeof EQUIPMENT_RARITY_COLORS, number> = {
    common: 0,
    uncommon: 1,
    rare: 2,
    epic: 3,
    legendary: 4,
  };
  const rarityProgress = rarityRanks[rarityKey] / 4;
  const levelProgress = Math.max(0, Math.min(1, (requiredLevel - 1) / 69));
  const enhancementProgress = Math.max(0, Math.min(1, enhancementLevel / 10));
  const qualityProgress = Math.max(
    0,
    Math.min(1, rarityProgress * 0.48 + levelProgress * 0.32 + enhancementProgress * 0.2),
  );
  const contrastProgress = qualityProgress * qualityProgress * (3 - 2 * qualityProgress);
  const materialPalettes = [
    // A: iron through steel to polished silver.
    [0x777d82, 0x8e959b, 0xa5adb4, 0xbcc4cb, 0xd3d9de, 0xebeff2],
    // B: aged bronze through brass to bright gold.
    [0x7d593b, 0x986a3d, 0xaf7e40, 0xc79847, 0xdbb057, 0xedcf76],
    // C: blue steel through indigo to arcane purple.
    [0x4f6688, 0x5874a0, 0x637bb4, 0x716fc1, 0x866fc9, 0xa079d1],
  ];
  const variantIndex = Math.abs(seed) % materialPalettes.length;
  const materialPalette = materialPalettes[variantIndex];
  const leatherPalettes = [
    // A: natural dark brown through finished saddle leather.
    [0x68482f, 0x755238, 0x825d40, 0x906a49, 0xa07855, 0xb08762],
    // B: warm russet through orange-leaning amber leather.
    [0x754123, 0x884a27, 0x9b552c, 0xaf6233, 0xc5723d, 0xda854b],
    // C: dull gray leather deepening toward polished charcoal-black.
    [0x666666, 0x5b5b5b, 0x505050, 0x444444, 0x373737, 0x292929],
  ];
  const leatherPalette = leatherPalettes[variantIndex];
  const clothPalettes = [
    // A: undyed wool and linen through fine ivory cloth.
    [0x69665f, 0x77736a, 0x858075, 0x958e80, 0xa69d8c, 0xb9ad98],
    // B: practical earth dyes through rich russet cloth.
    [0x68473e, 0x795044, 0x8b5a49, 0x9e6650, 0xb27358, 0xc58262],
    // C: saturated teal through cobalt and royal purple.
    [0x315866, 0x356b7a, 0x3b7d8e, 0x496fa0, 0x625fae, 0x825fbb],
  ];
  const clothPalette = clothPalettes[variantIndex];
  const woodPalettes = [
    // A: walnut through increasingly fine oak.
    [0x58402e, 0x684a32, 0x795638, 0x8b633f, 0x9f7248, 0xb48254],
    // B: warm cedar through polished redwood and amber.
    [0x61392b, 0x73412d, 0x874b31, 0x9b5736, 0xb1653b, 0xc77945],
    // C: enchanted greenheart through vivid teal-blue wood.
    [0x31534b, 0x38645a, 0x3d7568, 0x438779, 0x4c978b, 0x60a2aa],
  ];
  const woodPalette = woodPalettes[variantIndex];
  const upgradeIndex = Math.min(
    materialPalette.length - 1,
    Math.max(0, Math.ceil(enhancementLevel / 2)),
  );
  const materialGrade = enhancementLevel > 0 ? upgradeIndex : 0;
  const rawMetal = materialPalette[materialGrade];
  const rawLeather = leatherPalette[materialGrade];
  const rawCloth = clothPalette[materialGrade];
  const rawWood = woodPalette[materialGrade];

  // Quality raises material richness and base luminosity. It does not simply
  // recolor every material with the rarity hue.
  const metal = shiftColor(rawMetal, 0.02 + qualityProgress * 0.14);
  const leather = saturateColor(
    shiftColor(
      rawLeather,
      variantIndex === 2 ? -qualityProgress * 0.08 : qualityProgress * 0.09,
    ),
    0.9 + qualityProgress * 0.35,
  );
  const cloth = saturateColor(
    shiftColor(rawCloth, qualityProgress * (variantIndex === 0 ? 0.08 : 0.06)),
    (variantIndex === 0 ? 0.82 : 0.94) + qualityProgress * 0.35,
  );
  const wood = saturateColor(
    shiftColor(rawWood, qualityProgress * 0.07),
    (variantIndex === 0 ? 0.9 : 0.98) + qualityProgress * 0.32,
  );

  // Low-tier equipment has deliberately compressed values. Rarity, required
  // level, and enhancement progressively open the range toward bright specular
  // highlights and deep shadows while preserving each material family's hue.
  const metalHighlight = shiftColor(metal, 0.08 + contrastProgress * 0.55);
  const metalShadow = shiftColor(metal, -(0.1 + contrastProgress * 0.5));
  const leatherHighlight = shiftColor(leather, 0.07 + contrastProgress * 0.48);
  const leatherShadow = shiftColor(leather, -(0.1 + contrastProgress * 0.62));
  const clothHighlight = shiftColor(cloth, 0.07 + contrastProgress * 0.43);
  const clothShadow = shiftColor(cloth, -(0.1 + contrastProgress * 0.5));
  const woodHighlight = shiftColor(wood, 0.06 + contrastProgress * 0.38);
  const woodShadow = shiftColor(wood, -(0.1 + contrastProgress * 0.46));
  const glow = enhancementLevel >= 3
    ? mixColor(rarityPalette.quality, 0xffffff, enhancementProgress * 0.28)
    : 0x54546d;
  return {
    quality: rarityPalette.quality,
    metalBase: metal,
    metalHighlight,
    metalShadow,
    metal,
    metalDark: metalShadow,
    dark: metalShadow,
    accent: rarityPalette.accent,
    trim: rarityPalette.accent,
    gem: rarityPalette.gem,
    glow,
    leatherBase: leather,
    leatherHighlight,
    leatherShadow,
    leather,
    clothBase: cloth,
    clothHighlight,
    clothShadow,
    cloth,
    woodBase: wood,
    woodHighlight,
    woodShadow,
    wood,
    upgradeLevel: enhancementLevel,
  };
};

type PixelArtPaint = number | { type: "gradient"; name: string };

export type PixelArtGradient = {
  name: string;
  type: "linear" | "radial";
  x0: number;
  y0: number;
  radius0: number;
  x1: number;
  y1: number;
  radius1: number;
  stops: Array<{ color: number; offset: number }>;
};

type PixelArtPathSegment =
  | { type: "M" | "L"; x: number; y: number }
  | { type: "Q"; controlX: number; controlY: number; x: number; y: number }
  | {
      type: "C";
      control1X: number;
      control1Y: number;
      control2X: number;
      control2Y: number;
      x: number;
      y: number;
    }
  | { type: "Z" };

export type PixelArtCommand =
  | (Omit<PixelGrid, "palette"> & { type: "pixels"; palette: number[]; alphas?: number[] })
  | {
    type: "rect";
    x: number;
    y: number;
    width: number;
    height: number;
    color: PixelArtPaint;
    alpha: number;
    rotation: number;
  }
  | { type: "circle"; x: number; y: number; radius: number; color: PixelArtPaint; alpha: number }
  | {
      type: "ellipse";
      x: number;
      y: number;
      radiusX: number;
      radiusY: number;
      color: PixelArtPaint;
      alpha: number;
      rotation: number;
    }
  | {
    type: "triangle";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3: number;
    y3: number;
    color: PixelArtPaint;
    alpha: number;
  }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number; width: number; color: PixelArtPaint; alpha: number }
  | {
      type: "quadratic";
      x1: number;
      y1: number;
      controlX: number;
      controlY: number;
      x2: number;
      y2: number;
      width: number;
      color: PixelArtPaint;
      alpha: number;
    }
  | {
      type: "bezier";
      x1: number;
      y1: number;
      control1X: number;
      control1Y: number;
      control2X: number;
      control2Y: number;
      x2: number;
      y2: number;
      width: number;
      color: PixelArtPaint;
      alpha: number;
    }
  | {
      type: "path";
      color: PixelArtPaint;
      alpha: number;
      segments: PixelArtPathSegment[];
    }
  | {
      type: "strokePath";
      width: number;
      color: PixelArtPaint;
      alpha: number;
      segments: PixelArtPathSegment[];
    }
  | {
      type: "blur";
      amount: number;
      commands: PixelArtCommand[];
    }
  | (
      { type: "cut" }
      & (
        { shape: "rect"; x: number; y: number; width: number; height: number; rotation: number }
        | { shape: "circle"; x: number; y: number; radius: number }
        | { shape: "ellipse"; x: number; y: number; radiusX: number; radiusY: number; rotation: number }
        | { shape: "triangle"; x1: number; y1: number; x2: number; y2: number; x3: number; y3: number }
        | { shape: "line"; x1: number; y1: number; x2: number; y2: number; width: number }
        | {
          shape: "quadratic";
          x1: number;
          y1: number;
          controlX: number;
          controlY: number;
          x2: number;
          y2: number;
          width: number;
        }
        | {
          shape: "bezier";
          x1: number;
          y1: number;
          control1X: number;
          control1Y: number;
          control2X: number;
          control2Y: number;
          x2: number;
          y2: number;
          width: number;
        }
        | { shape: "path"; segments: PixelArtPathSegment[] }
        | { shape: "strokePath"; width: number; segments: PixelArtPathSegment[] }
      )
    );

export type ParsedPixelArt = {
  width: number;
  height: number;
  commands: PixelArtCommand[];
  gradients: Record<string, PixelArtGradient>;
  errors: string[];
};

const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

export const validatePixelArtVariables = (value: unknown) => {
  const variables = parseStoredPixelArtVariables(value);
  const errors: string[] = [];
  const normalized: PixelArtVariables = {};
  const entries = Object.entries(variables);
  if (entries.length > 32) errors.push("Artwork cannot define more than 32 custom variables");
  entries.slice(0, 32).forEach(([rawName, rawValue]) => {
    const name = rawName.trim();
    const serializedValue = String(rawValue).trim();
    if (!IDENTIFIER_PATTERN.test(name)) {
      errors.push(`Invalid variable name "${rawName}"`);
    } else if (/^#[0-9a-f]{6}$/i.test(serializedValue)) {
      normalized[name] = serializedValue.toLowerCase();
    } else if (serializedValue !== "" && Number.isFinite(Number(serializedValue))) {
      normalized[name] = Number(serializedValue);
    } else {
      errors.push(`Variable "${name}" must be a finite number or six-digit hex color`);
    }
  });
  return { variables: normalized, errors };
};

// Retained for callers outside this package while variable definitions transition
// from color-only values to colors and numbers.
export const validatePixelArtColorVariables = validatePixelArtVariables;

const tokenize = (line: string) => line.trim().split(/\s+/).filter(Boolean);

const evaluateNumberExpression = (
  expression: string,
  variables: PixelArtVariables,
): number => {
  let position = 0;

  const skipWhitespace = () => {
    while (/\s/.test(expression[position] || "")) position += 1;
  };

  const consume = (value: string) => {
    skipWhitespace();
    if (!expression.startsWith(value, position)) return false;
    position += value.length;
    return true;
  };

  const parseIdentifier = () => {
    skipWhitespace();
    const match = expression.slice(position).match(/^[a-zA-Z_][a-zA-Z0-9_-]*/);
    if (!match) throw new Error("expected a function or variable name");
    position += match[0].length;
    return match[0];
  };

  const parseLiteral = () => {
    skipWhitespace();
    const match = expression.slice(position).match(/^(?:\d+\.?\d*|\.\d+)/);
    if (!match) throw new Error("expected a number");
    position += match[0].length;
    return Number(match[0]);
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    while (true) {
      if (consume("+")) value += parseTerm();
      else if (consume("-")) value -= parseTerm();
      else return value;
    }
  };

  const parseTerm = (): number => {
    let value = parseUnary();
    while (true) {
      if (consume("*")) {
        value *= parseUnary();
      } else if (consume("/")) {
        const divisor = parseUnary();
        if (divisor === 0) throw new Error("cannot divide by zero");
        value /= divisor;
      } else if (consume("%")) {
        const divisor = parseUnary();
        if (divisor === 0) throw new Error("cannot divide by zero");
        value %= divisor;
      } else {
        return value;
      }
    }
  };

  const parseUnary = (): number => {
    if (consume("+")) return parseUnary();
    if (consume("-")) return -parseUnary();
    return parsePrimary();
  };

  const parseArguments = () => {
    const values: number[] = [];
    if (consume(")")) return values;
    do {
      values.push(parseExpression());
    } while (consume(","));
    if (!consume(")")) throw new Error("expected closing parenthesis");
    return values;
  };

  const parsePrimary = (): number => {
    skipWhitespace();
    if (consume("(")) {
      const value = parseExpression();
      if (!consume(")")) throw new Error("expected closing parenthesis");
      return value;
    }
    if (consume("$")) {
      const remaining = expression.slice(position);
      const name = Object.keys(variables)
        .filter((candidate) => {
          if (!remaining.startsWith(candidate)) return false;
          const next = remaining[candidate.length] || "";
          return !next || /[+\-*/%,)]/.test(next);
        })
        .sort((left, right) => right.length - left.length)[0];
      if (!name) {
        const unresolved = parseIdentifier();
        throw new Error(`unknown variable "$${unresolved}"`);
      }
      position += name.length;
      const resolved = variables[name];
      const numeric = typeof resolved === "number" ? resolved : Number(resolved);
      if (!Number.isFinite(numeric)) throw new Error(`$${name} is not numeric`);
      return numeric;
    }
    if (/[a-zA-Z_]/.test(expression[position] || "")) {
      const name = parseIdentifier().toLowerCase();
      if (!consume("(")) throw new Error(`unknown value "${name}"`);
      const args = parseArguments();
      if (name === "min" && args.length >= 1) return Math.min(...args);
      if (name === "max" && args.length >= 1) return Math.max(...args);
      if (name === "clamp" && args.length === 3) {
        return Math.max(args[1], Math.min(args[2], args[0]));
      }
      if (name === "abs" && args.length === 1) return Math.abs(args[0]);
      if (name === "round" && args.length === 1) return Math.round(args[0]);
      if (name === "floor" && args.length === 1) return Math.floor(args[0]);
      if (name === "ceil" && args.length === 1) return Math.ceil(args[0]);
      throw new Error(`unsupported function or argument count for "${name}"`);
    }
    return parseLiteral();
  };

  const result = parseExpression();
  skipWhitespace();
  if (position !== expression.length) {
    throw new Error(`unexpected token "${expression.slice(position)}"`);
  }
  if (!Number.isFinite(result)) throw new Error("result is not finite");
  return result;
};

const parseNumber = (
  value: string | undefined,
  variables: PixelArtVariables,
  line: number,
  label: string,
  errors: string[],
) => {
  if (!value) {
    errors.push(`Line ${line}: missing ${label}`);
    return 0;
  }
  try {
    return evaluateNumberExpression(value, variables);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid expression";
    errors.push(`Line ${line}: ${label} has an invalid numeric expression (${detail})`);
    return 0;
  }
};

const parseColor = (
  value: string | undefined,
  colors: Record<string, string | number>,
  variables: PixelArtVariables,
  line: number,
  errors: string[],
) => {
  if (!value) {
    errors.push(`Line ${line}: missing color`);
    return 0xffffff;
  }
  let resolved: string | number | undefined = value.startsWith("$")
    ? variables[value.slice(1)]
    : colors[value] ?? value;
  if (typeof resolved === "string" && resolved.startsWith("$")) {
    resolved = variables[resolved.slice(1)];
  }
  if (resolved === undefined) return 0xffffff;
  if (typeof resolved === "number") return Math.max(0, Math.min(0xffffff, Math.round(resolved)));
  const text = String(resolved);
  if (/^#[0-9a-f]{6}$/i.test(text)) return Number.parseInt(text.slice(1), 16);
  if (/^0x[0-9a-f]{6}$/i.test(text)) return Number.parseInt(text.slice(2), 16);
  if (/^\d+$/.test(text)) return Math.max(0, Math.min(0xffffff, Number.parseInt(text, 10)));
  errors.push(`Line ${line}: "${value}" is not a color`);
  return 0xffffff;
};

const parsePaint = (
  value: string | undefined,
  colors: Record<string, string | number>,
  gradients: Record<string, PixelArtGradient>,
  variables: PixelArtVariables,
  line: number,
  errors: string[],
): PixelArtPaint => {
  if (value && gradients[value]) return { type: "gradient", name: value };
  return parseColor(value, colors, variables, line, errors);
};

export const parsePixelArt = (
  source: string,
  variables: PixelArtVariables = {},
): ParsedPixelArt => {
  let width = 0;
  let height = 0;
  const commands: PixelArtCommand[] = [];
  let pixelCells = 0;
  let pixelLayers = 0;
  const errors: string[] = [];
  const colors: Record<string, string | number> = {};
  const gradients: Record<string, PixelArtGradient> = {};
  const resolvedVariables: PixelArtVariables = { ...variables };
  let activeBlur: { amount: number; commands: PixelArtCommand[]; line: number } | null = null;
  const currentCommands = () => activeBlur?.commands || commands;
  const pushCommand = (command: PixelArtCommand) => currentCommands().push(command);
  const addCommand = (createCommand: () => PixelArtCommand) => {
    const errorCount = errors.length;
    const command = createCommand();
    if (errors.length === errorCount) pushCommand(command);
  };
  const parsePathSegments = (
    parts: string[],
    startIndex: number,
    lineNumber: number,
  ) => {
    const segments: PixelArtPathSegment[] = [];
    let partIndex = startIndex;
    while (partIndex < parts.length) {
      const pathOperation = parts[partIndex]?.toUpperCase();
      partIndex += 1;
      if (pathOperation === "M" || pathOperation === "L") {
        segments.push({
          type: pathOperation,
          x: parseNumber(parts[partIndex], resolvedVariables, lineNumber, `${pathOperation} x`, errors),
          y: parseNumber(parts[partIndex + 1], resolvedVariables, lineNumber, `${pathOperation} y`, errors),
        });
        partIndex += 2;
      } else if (pathOperation === "Q") {
        segments.push({
          type: "Q",
          controlX: parseNumber(parts[partIndex], resolvedVariables, lineNumber, "Q control x", errors),
          controlY: parseNumber(parts[partIndex + 1], resolvedVariables, lineNumber, "Q control y", errors),
          x: parseNumber(parts[partIndex + 2], resolvedVariables, lineNumber, "Q x", errors),
          y: parseNumber(parts[partIndex + 3], resolvedVariables, lineNumber, "Q y", errors),
        });
        partIndex += 4;
      } else if (pathOperation === "C") {
        segments.push({
          type: "C",
          control1X: parseNumber(parts[partIndex], resolvedVariables, lineNumber, "C control 1 x", errors),
          control1Y: parseNumber(parts[partIndex + 1], resolvedVariables, lineNumber, "C control 1 y", errors),
          control2X: parseNumber(parts[partIndex + 2], resolvedVariables, lineNumber, "C control 2 x", errors),
          control2Y: parseNumber(parts[partIndex + 3], resolvedVariables, lineNumber, "C control 2 y", errors),
          x: parseNumber(parts[partIndex + 4], resolvedVariables, lineNumber, "C x", errors),
          y: parseNumber(parts[partIndex + 5], resolvedVariables, lineNumber, "C y", errors),
        });
        partIndex += 6;
      } else if (pathOperation === "Z") {
        segments.push({ type: "Z" });
      } else {
        errors.push(`Line ${lineNumber}: unknown path operation "${parts[partIndex - 1] || ""}"`);
        break;
      }
    }
    if (segments.length === 0 || segments[0].type !== "M") {
      errors.push(`Line ${lineNumber}: path must begin with M x y`);
    }
    return segments;
  };

  source.split(/\r?\n/).forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const trimmed = rawLine.split("//", 1)[0].trim();
    if (!trimmed) return;
    const parts = tokenize(trimmed);
    const operation = parts[0]?.toLowerCase();

    if (operation === "pixels") {
      try {
        const grid = decodePixelGrid(trimmed);
        pixelCells += grid.cells.length;
        pixelLayers++;
        if (pixelCells > 1_048_576 || pixelLayers > 1000) {
          errors.push(`Line ${lineNumber}: pixel artwork exceeds the 1,048,576-cell or 1,000-layer limit`);
          return;
        }
        const errorCount = errors.length;
        const inks = grid.palette.map(pixelInk);
        const palette = inks.map(({ color }) =>
          parseColor(color, colors, resolvedVariables, lineNumber, errors));
        if (errors.length !== errorCount) return;
        pushCommand({ ...grid, type: "pixels", palette, alphas: inks.map(ink => ink.alpha) });
      } catch (error) {
        errors.push(`Line ${lineNumber}: ${error instanceof Error ? error.message : "invalid pixel grid"}`);
      }
      return;
    }

    if (operation === "canvas") {
      width = parseNumber(parts[1], resolvedVariables, lineNumber, "canvas width", errors);
      height = parseNumber(parts[2], resolvedVariables, lineNumber, "canvas height", errors);
      if (width <= 0 || height <= 0) errors.push(`Line ${lineNumber}: canvas dimensions must be positive`);
      if (width > 512 || height > 512) errors.push(`Line ${lineNumber}: canvas dimensions cannot exceed 512 pixels`);
      return;
    }

    if (operation === "color") {
      const name = parts[1];
      if (!name || !IDENTIFIER_PATTERN.test(name)) {
        errors.push(`Line ${lineNumber}: invalid color name`);
        return;
      }
      if (!parts[2]) {
        errors.push(`Line ${lineNumber}: missing color value`);
        return;
      }
      if (gradients[name]) {
        errors.push(`Line ${lineNumber}: paint name "${name}" is already defined`);
        return;
      }
      colors[name] = parts[2].startsWith("$")
        ? resolvedVariables[parts[2].slice(1)] ?? parts[2]
        : parts[2];
      return;
    }

    if (operation === "lineargradient" || operation === "radialgradient") {
      const name = parts[1];
      if (!name || !IDENTIFIER_PATTERN.test(name)) {
        errors.push(`Line ${lineNumber}: invalid gradient name`);
        return;
      }
      if (colors[name] !== undefined || gradients[name]) {
        errors.push(`Line ${lineNumber}: paint name "${name}" is already defined`);
        return;
      }
      const radial = operation === "radialgradient";
      const stopStart = radial ? 8 : 6;
      const minimumParts = stopStart + 4;
      if (parts.length < minimumParts || (parts.length - stopStart) % 2 !== 0) {
        errors.push(
          `Line ${lineNumber}: gradient requires at least two color and offset pairs`,
        );
        return;
      }
      const errorCount = errors.length;
      const x0 = parseNumber(parts[2], resolvedVariables, lineNumber, radial ? "inner x" : "start x", errors);
      const y0 = parseNumber(parts[3], resolvedVariables, lineNumber, radial ? "inner y" : "start y", errors);
      const radius0 = radial
        ? parseNumber(parts[4], resolvedVariables, lineNumber, "inner radius", errors)
        : 0;
      const x1 = parseNumber(parts[radial ? 5 : 4], resolvedVariables, lineNumber, radial ? "outer x" : "end x", errors);
      const y1 = parseNumber(parts[radial ? 6 : 5], resolvedVariables, lineNumber, radial ? "outer y" : "end y", errors);
      const radius1 = radial
        ? parseNumber(parts[7], resolvedVariables, lineNumber, "outer radius", errors)
        : 0;
      const stops: Array<{ color: number; offset: number }> = [];
      for (let stopIndex = stopStart; stopIndex < parts.length; stopIndex += 2) {
        const color = parseColor(
          parts[stopIndex],
          colors,
          resolvedVariables,
          lineNumber,
          errors,
        );
        const offset = parseNumber(
          parts[stopIndex + 1],
          resolvedVariables,
          lineNumber,
          "gradient stop offset",
          errors,
        );
        if (offset < 0 || offset > 1) {
          errors.push(`Line ${lineNumber}: gradient stop offsets must be between 0 and 1`);
        }
        if (stops.length > 0 && offset < stops[stops.length - 1].offset) {
          errors.push(`Line ${lineNumber}: gradient stop offsets must be in ascending order`);
        }
        stops.push({ color, offset });
      }
      if (radial && (radius0 < 0 || radius1 <= 0 || radius1 < radius0)) {
        errors.push(`Line ${lineNumber}: radial gradient radii must increase from a non-negative inner radius`);
      }
      if (errors.length === errorCount) {
        gradients[name] = {
          name,
          type: radial ? "radial" : "linear",
          x0,
          y0,
          radius0,
          x1,
          y1,
          radius1,
          stops,
        };
      }
      return;
    }

    if (operation === "number") {
      const name = parts[1];
      if (!name || !IDENTIFIER_PATTERN.test(name)) {
        errors.push(`Line ${lineNumber}: invalid number name`);
        return;
      }
      const errorCount = errors.length;
      const value = parseNumber(parts[2], resolvedVariables, lineNumber, "number value", errors);
      if (errors.length === errorCount) resolvedVariables[name] = value;
      return;
    }

    if (operation === "effect") {
      if (parts[1]?.toLowerCase() !== "blur") {
        errors.push(`Line ${lineNumber}: supported effect is blur`);
        return;
      }
      if (activeBlur) {
        errors.push(`Line ${lineNumber}: effect blocks cannot be nested`);
        return;
      }
      const errorCount = errors.length;
      const amount = parseNumber(parts[2], resolvedVariables, lineNumber, "blur amount", errors);
      if (amount < 0) errors.push(`Line ${lineNumber}: blur amount cannot be negative`);
      if (amount > 32) errors.push(`Line ${lineNumber}: blur amount cannot exceed 32 pixels`);
      if (errors.length === errorCount) activeBlur = { amount, commands: [], line: lineNumber };
      return;
    }

    if (operation === "endeffect") {
      if (!activeBlur) {
        errors.push(`Line ${lineNumber}: endEffect requires an open effect block`);
        return;
      }
      if (activeBlur.commands.length === 0) {
        errors.push(`Line ${lineNumber}: blur effect block cannot be empty`);
      } else {
        commands.push({
          type: "blur",
          amount: activeBlur.amount,
          commands: activeBlur.commands,
        });
      }
      activeBlur = null;
      return;
    }

    if (operation === "rect") {
      addCommand(() => ({
        type: "rect",
        x: parseNumber(parts[1], resolvedVariables, lineNumber, "x", errors),
        y: parseNumber(parts[2], resolvedVariables, lineNumber, "y", errors),
        width: parseNumber(parts[3], resolvedVariables, lineNumber, "width", errors),
        height: parseNumber(parts[4], resolvedVariables, lineNumber, "height", errors),
        color: parsePaint(parts[5], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[6] ? parseNumber(parts[6], resolvedVariables, lineNumber, "alpha", errors) : 1,
        rotation: parts[7] ? parseNumber(parts[7], resolvedVariables, lineNumber, "rotation", errors) : 0,
      }));
      return;
    }

    if (operation === "circle") {
      addCommand(() => ({
        type: "circle",
        x: parseNumber(parts[1], resolvedVariables, lineNumber, "x", errors),
        y: parseNumber(parts[2], resolvedVariables, lineNumber, "y", errors),
        radius: parseNumber(parts[3], resolvedVariables, lineNumber, "radius", errors),
        color: parsePaint(parts[4], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[5] ? parseNumber(parts[5], resolvedVariables, lineNumber, "alpha", errors) : 1,
      }));
      return;
    }

    if (operation === "ellipse") {
      addCommand(() => ({
        type: "ellipse",
        x: parseNumber(parts[1], resolvedVariables, lineNumber, "x", errors),
        y: parseNumber(parts[2], resolvedVariables, lineNumber, "y", errors),
        radiusX: parseNumber(parts[3], resolvedVariables, lineNumber, "radius x", errors),
        radiusY: parseNumber(parts[4], resolvedVariables, lineNumber, "radius y", errors),
        color: parsePaint(parts[5], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[6] ? parseNumber(parts[6], resolvedVariables, lineNumber, "alpha", errors) : 1,
        rotation: parts[7] ? parseNumber(parts[7], resolvedVariables, lineNumber, "rotation", errors) : 0,
      }));
      return;
    }

    if (operation === "triangle") {
      addCommand(() => ({
        type: "triangle",
        x1: parseNumber(parts[1], resolvedVariables, lineNumber, "x1", errors),
        y1: parseNumber(parts[2], resolvedVariables, lineNumber, "y1", errors),
        x2: parseNumber(parts[3], resolvedVariables, lineNumber, "x2", errors),
        y2: parseNumber(parts[4], resolvedVariables, lineNumber, "y2", errors),
        x3: parseNumber(parts[5], resolvedVariables, lineNumber, "x3", errors),
        y3: parseNumber(parts[6], resolvedVariables, lineNumber, "y3", errors),
        color: parsePaint(parts[7], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[8] ? parseNumber(parts[8], resolvedVariables, lineNumber, "alpha", errors) : 1,
      }));
      return;
    }

    if (operation === "path") {
      const errorCount = errors.length;
      const color = parsePaint(parts[1], colors, gradients, resolvedVariables, lineNumber, errors);
      const pathOperations = new Set(["M", "L", "Q", "C", "Z"]);
      const hasExplicitAlpha = !!parts[2] && !pathOperations.has(parts[2].toUpperCase());
      const alpha = hasExplicitAlpha
        ? parseNumber(parts[2], resolvedVariables, lineNumber, "alpha", errors)
        : 1;
      const segments = parsePathSegments(
        parts,
        hasExplicitAlpha ? 3 : 2,
        lineNumber,
      );
      if (errors.length === errorCount) pushCommand({ type: "path", color, alpha, segments });
      return;
    }

    if (operation === "strokepath") {
      const errorCount = errors.length;
      const width = parseNumber(parts[1], resolvedVariables, lineNumber, "width", errors);
      const color = parsePaint(parts[2], colors, gradients, resolvedVariables, lineNumber, errors);
      const pathOperations = new Set(["M", "L", "Q", "C", "Z"]);
      const hasExplicitAlpha = !!parts[3] && !pathOperations.has(parts[3].toUpperCase());
      const alpha = hasExplicitAlpha
        ? parseNumber(parts[3], resolvedVariables, lineNumber, "alpha", errors)
        : 1;
      const segments = parsePathSegments(
        parts,
        hasExplicitAlpha ? 4 : 3,
        lineNumber,
      );
      if (errors.length === errorCount) {
        pushCommand({ type: "strokePath", width, color, alpha, segments });
      }
      return;
    }

    if (operation === "quadratic") {
      addCommand(() => ({
        type: "quadratic",
        x1: parseNumber(parts[1], resolvedVariables, lineNumber, "x1", errors),
        y1: parseNumber(parts[2], resolvedVariables, lineNumber, "y1", errors),
        controlX: parseNumber(parts[3], resolvedVariables, lineNumber, "control x", errors),
        controlY: parseNumber(parts[4], resolvedVariables, lineNumber, "control y", errors),
        x2: parseNumber(parts[5], resolvedVariables, lineNumber, "x2", errors),
        y2: parseNumber(parts[6], resolvedVariables, lineNumber, "y2", errors),
        width: parseNumber(parts[7], resolvedVariables, lineNumber, "width", errors),
        color: parsePaint(parts[8], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[9] ? parseNumber(parts[9], resolvedVariables, lineNumber, "alpha", errors) : 1,
      }));
      return;
    }

    if (operation === "bezier") {
      addCommand(() => ({
        type: "bezier",
        x1: parseNumber(parts[1], resolvedVariables, lineNumber, "x1", errors),
        y1: parseNumber(parts[2], resolvedVariables, lineNumber, "y1", errors),
        control1X: parseNumber(parts[3], resolvedVariables, lineNumber, "control 1 x", errors),
        control1Y: parseNumber(parts[4], resolvedVariables, lineNumber, "control 1 y", errors),
        control2X: parseNumber(parts[5], resolvedVariables, lineNumber, "control 2 x", errors),
        control2Y: parseNumber(parts[6], resolvedVariables, lineNumber, "control 2 y", errors),
        x2: parseNumber(parts[7], resolvedVariables, lineNumber, "x2", errors),
        y2: parseNumber(parts[8], resolvedVariables, lineNumber, "y2", errors),
        width: parseNumber(parts[9], resolvedVariables, lineNumber, "width", errors),
        color: parsePaint(parts[10], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[11] ? parseNumber(parts[11], resolvedVariables, lineNumber, "alpha", errors) : 1,
      }));
      return;
    }

    if (operation === "cut") {
      const shape = parts[1]?.toLowerCase();
      const availableCommands = currentCommands();
      let targetIndex = availableCommands.length - 1;
      while (targetIndex >= 0 && availableCommands[targetIndex].type === "cut") targetIndex -= 1;
      const target = availableCommands[targetIndex];
      if (
        !target
        || ![
          "rect",
          "circle",
          "ellipse",
          "triangle",
          "path",
          "strokePath",
          "line",
          "quadratic",
          "bezier",
        ].includes(target.type)
      ) {
        errors.push(`Line ${lineNumber}: cut must follow a drawable shape or stroke`);
        return;
      }
      if (shape === "rect") {
        addCommand(() => ({
          type: "cut",
          shape: "rect",
          x: parseNumber(parts[2], resolvedVariables, lineNumber, "x", errors),
          y: parseNumber(parts[3], resolvedVariables, lineNumber, "y", errors),
          width: parseNumber(parts[4], resolvedVariables, lineNumber, "width", errors),
          height: parseNumber(parts[5], resolvedVariables, lineNumber, "height", errors),
          rotation: parts[6] ? parseNumber(parts[6], resolvedVariables, lineNumber, "rotation", errors) : 0,
        }));
        return;
      }
      if (shape === "circle") {
        addCommand(() => ({
          type: "cut",
          shape: "circle",
          x: parseNumber(parts[2], resolvedVariables, lineNumber, "x", errors),
          y: parseNumber(parts[3], resolvedVariables, lineNumber, "y", errors),
          radius: parseNumber(parts[4], resolvedVariables, lineNumber, "radius", errors),
        }));
        return;
      }
      if (shape === "ellipse") {
        addCommand(() => ({
          type: "cut",
          shape: "ellipse",
          x: parseNumber(parts[2], resolvedVariables, lineNumber, "x", errors),
          y: parseNumber(parts[3], resolvedVariables, lineNumber, "y", errors),
          radiusX: parseNumber(parts[4], resolvedVariables, lineNumber, "radius x", errors),
          radiusY: parseNumber(parts[5], resolvedVariables, lineNumber, "radius y", errors),
          rotation: parts[6] ? parseNumber(parts[6], resolvedVariables, lineNumber, "rotation", errors) : 0,
        }));
        return;
      }
      if (shape === "triangle") {
        addCommand(() => ({
          type: "cut",
          shape: "triangle",
          x1: parseNumber(parts[2], resolvedVariables, lineNumber, "x1", errors),
          y1: parseNumber(parts[3], resolvedVariables, lineNumber, "y1", errors),
          x2: parseNumber(parts[4], resolvedVariables, lineNumber, "x2", errors),
          y2: parseNumber(parts[5], resolvedVariables, lineNumber, "y2", errors),
          x3: parseNumber(parts[6], resolvedVariables, lineNumber, "x3", errors),
          y3: parseNumber(parts[7], resolvedVariables, lineNumber, "y3", errors),
        }));
        return;
      }
      if (shape === "line") {
        addCommand(() => ({
          type: "cut",
          shape: "line",
          x1: parseNumber(parts[2], resolvedVariables, lineNumber, "x1", errors),
          y1: parseNumber(parts[3], resolvedVariables, lineNumber, "y1", errors),
          x2: parseNumber(parts[4], resolvedVariables, lineNumber, "x2", errors),
          y2: parseNumber(parts[5], resolvedVariables, lineNumber, "y2", errors),
          width: parseNumber(parts[6], resolvedVariables, lineNumber, "width", errors),
        }));
        return;
      }
      if (shape === "quadratic") {
        addCommand(() => ({
          type: "cut",
          shape: "quadratic",
          x1: parseNumber(parts[2], resolvedVariables, lineNumber, "x1", errors),
          y1: parseNumber(parts[3], resolvedVariables, lineNumber, "y1", errors),
          controlX: parseNumber(parts[4], resolvedVariables, lineNumber, "control x", errors),
          controlY: parseNumber(parts[5], resolvedVariables, lineNumber, "control y", errors),
          x2: parseNumber(parts[6], resolvedVariables, lineNumber, "x2", errors),
          y2: parseNumber(parts[7], resolvedVariables, lineNumber, "y2", errors),
          width: parseNumber(parts[8], resolvedVariables, lineNumber, "width", errors),
        }));
        return;
      }
      if (shape === "bezier") {
        addCommand(() => ({
          type: "cut",
          shape: "bezier",
          x1: parseNumber(parts[2], resolvedVariables, lineNumber, "x1", errors),
          y1: parseNumber(parts[3], resolvedVariables, lineNumber, "y1", errors),
          control1X: parseNumber(parts[4], resolvedVariables, lineNumber, "control 1 x", errors),
          control1Y: parseNumber(parts[5], resolvedVariables, lineNumber, "control 1 y", errors),
          control2X: parseNumber(parts[6], resolvedVariables, lineNumber, "control 2 x", errors),
          control2Y: parseNumber(parts[7], resolvedVariables, lineNumber, "control 2 y", errors),
          x2: parseNumber(parts[8], resolvedVariables, lineNumber, "x2", errors),
          y2: parseNumber(parts[9], resolvedVariables, lineNumber, "y2", errors),
          width: parseNumber(parts[10], resolvedVariables, lineNumber, "width", errors),
        }));
        return;
      }
      if (shape === "path") {
        const errorCount = errors.length;
        const segments = parsePathSegments(parts, 2, lineNumber);
        if (errors.length === errorCount) {
          pushCommand({ type: "cut", shape: "path", segments });
        }
        return;
      }
      if (shape === "strokepath") {
        const errorCount = errors.length;
        const width = parseNumber(parts[2], resolvedVariables, lineNumber, "width", errors);
        const segments = parsePathSegments(parts, 3, lineNumber);
        if (errors.length === errorCount) {
          pushCommand({ type: "cut", shape: "strokePath", width, segments });
        }
        return;
      }
      errors.push(
        `Line ${lineNumber}: cut shape must be rect, circle, ellipse, triangle, ` +
        "line, quadratic, bezier, path, or strokePath",
      );
      return;
    }

    if (operation === "line") {
      addCommand(() => ({
        type: "line",
        x1: parseNumber(parts[1], resolvedVariables, lineNumber, "x1", errors),
        y1: parseNumber(parts[2], resolvedVariables, lineNumber, "y1", errors),
        x2: parseNumber(parts[3], resolvedVariables, lineNumber, "x2", errors),
        y2: parseNumber(parts[4], resolvedVariables, lineNumber, "y2", errors),
        width: parseNumber(parts[5], resolvedVariables, lineNumber, "width", errors),
        color: parsePaint(parts[6], colors, gradients, resolvedVariables, lineNumber, errors),
        alpha: parts[7] ? parseNumber(parts[7], resolvedVariables, lineNumber, "alpha", errors) : 1,
      }));
      return;
    }

    errors.push(`Line ${lineNumber}: unknown command "${parts[0]}"`);
  });

  const unfinishedBlur = activeBlur as {
    amount: number;
    commands: PixelArtCommand[];
    line: number;
  } | null;
  if (unfinishedBlur) {
    errors.push(`Line ${unfinishedBlur.line}: effect block is missing endEffect`);
    if (unfinishedBlur.commands.length > 0) {
      commands.push({
        type: "blur",
        amount: unfinishedBlur.amount,
        commands: unfinishedBlur.commands,
      });
    }
  }
  if (!width || !height) errors.unshift("Add a canvas command, for example: canvas 64 64");
  const commandCount = (entries: PixelArtCommand[]): number => entries.reduce(
    (total, command) => total + 1 + (command.type === "blur" ? commandCount(command.commands) : 0),
    0,
  );
  if (commandCount(commands) > 1000) errors.push("Artwork cannot contain more than 1,000 drawing commands");
  return { width, height, commands, gradients, errors };
};

type PixiGraphicsLike = {
  rect: (x: number, y: number, width: number, height: number) => PixiGraphicsLike;
  poly: (points: number[], close?: boolean) => PixiGraphicsLike;
  circle: (x: number, y: number, radius: number) => PixiGraphicsLike;
  ellipse: (x: number, y: number, radiusX: number, radiusY: number) => PixiGraphicsLike;
  moveTo: (x: number, y: number) => PixiGraphicsLike;
  lineTo: (x: number, y: number) => PixiGraphicsLike;
  quadraticCurveTo: (controlX: number, controlY: number, x: number, y: number) => PixiGraphicsLike;
  bezierCurveTo: (
    control1X: number,
    control1Y: number,
    control2X: number,
    control2Y: number,
    x: number,
    y: number,
  ) => PixiGraphicsLike;
  closePath: () => PixiGraphicsLike;
  texture: (
    texture: Texture,
    tint?: number,
    dx?: number,
    dy?: number,
    dw?: number,
    dh?: number,
  ) => PixiGraphicsLike;
  fill: (
    options: number | FillGradient | { color: number; alpha?: number } | { fill: FillGradient; alpha?: number },
  ) => PixiGraphicsLike;
  setFillStyle: (
    options: number | FillGradient | { color: number; alpha?: number } | { fill: FillGradient; alpha?: number },
  ) => PixiGraphicsLike;
  stroke: (
    options: { color: number; width: number; alpha?: number } | { fill: FillGradient; width: number; alpha?: number },
  ) => PixiGraphicsLike;
  cut: () => PixiGraphicsLike;
  once?: (event: "destroyed", callback: () => void) => unknown;
};

/** Draw horizontal runs without creating a command or offscreen canvas per pixel. */
const pixelSpans = (
  grid: Extract<PixelArtCommand, { type: "pixels" }>,
  visit: (x: number, y: number, width: number, color: number, alpha: number) => void,
) => {
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width;) {
      const index = grid.cells[y * grid.width + x];
      let end = x + 1;
      while (end < grid.width && grid.cells[y * grid.width + end] === index) end++;
      if (index) visit(grid.x + x, grid.y + y, end - x, grid.palette[index - 1], grid.alphas?.[index - 1] ?? 1);
      x = end;
    }
  }
};

export const renderPixelArtToPixi = (
  graphics: PixiGraphicsLike,
  source: string,
  variables: PixelArtVariables = {},
) => {
  const parsed = parsePixelArt(source, variables);
  if (parsed.errors.length > 0) return parsed;
  if (typeof document !== "undefined" && parsed.width > 0 && parsed.height > 0) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(parsed.width));
    canvas.height = Math.max(1, Math.ceil(parsed.height));
    const context = canvas.getContext("2d");
    if (context) {
      renderParsedPixelArtToCanvas(
        context,
        parsed,
        parsed.commands,
        { scale: 1, offsetX: 0, offsetY: 0 },
      );
      const texture = Texture.from(canvas);
      texture.source.scaleMode = "nearest";
      graphics.once?.("destroyed", () => texture.destroy(true));
      graphics.setFillStyle({ color: 0xffffff, alpha: 1 });
      graphics.texture(
        texture,
        0xffffff,
        0,
        0,
        parsed.width,
        parsed.height,
      );
      return parsed;
    }
  }
  const pixiGradients = new Map(
    Object.values(parsed.gradients).map((gradient) => [
      gradient.name,
      new FillGradient(gradient.type === "linear"
        ? {
            type: "linear",
            start: { x: gradient.x0, y: gradient.y0 },
            end: { x: gradient.x1, y: gradient.y1 },
            colorStops: gradient.stops,
            textureSpace: "global",
          }
        : {
            type: "radial",
            center: { x: gradient.x0, y: gradient.y0 },
            innerRadius: gradient.radius0,
            outerCenter: { x: gradient.x1, y: gradient.y1 },
            outerRadius: gradient.radius1,
            colorStops: gradient.stops,
            textureSpace: "global",
          }),
    ]),
  );
  const generatedTextures: Texture[] = [];
  if (
    pixiGradients.size > 0
    || parsed.commands.some((command) =>
      command.type === "blur" || command.type === "cut"
    )
  ) {
    graphics.once?.("destroyed", () => {
      pixiGradients.forEach((gradient) => gradient.destroy());
      generatedTextures.forEach((texture) => texture.destroy(true));
    });
  }
  let renderedThroughIndex = -1;
  parsed.commands.forEach((command, commandIndex) => {
    if (commandIndex <= renderedThroughIndex) return;

    let cutGroupEnd = commandIndex + 1;
    while (
      cutGroupEnd < parsed.commands.length
      && parsed.commands[cutGroupEnd].type === "cut"
    ) {
      cutGroupEnd += 1;
    }
    if (cutGroupEnd > commandIndex + 1) {
      const layer = document.createElement("canvas");
      layer.width = Math.max(1, Math.ceil(parsed.width));
      layer.height = Math.max(1, Math.ceil(parsed.height));
      const layerContext = layer.getContext("2d");
      if (!layerContext) return;
      renderParsedPixelArtToCanvas(
        layerContext,
        parsed,
        parsed.commands.slice(commandIndex, cutGroupEnd),
        { scale: 1, offsetX: 0, offsetY: 0 },
      );
      const texture = Texture.from(layer);
      generatedTextures.push(texture);
      graphics.setFillStyle({ color: 0xffffff, alpha: 1 });
      graphics.texture(
        texture,
        0xffffff,
        0,
        0,
        parsed.width,
        parsed.height,
      );
      renderedThroughIndex = cutGroupEnd - 1;
      return;
    }

    if (command.type === "blur") {
      const padding = Math.ceil(command.amount * 3);
      const sharpCanvas = document.createElement("canvas");
      sharpCanvas.width = Math.max(1, Math.ceil(parsed.width + padding * 2));
      sharpCanvas.height = Math.max(1, Math.ceil(parsed.height + padding * 2));
      const sharpContext = sharpCanvas.getContext("2d");
      const blurredCanvas = document.createElement("canvas");
      blurredCanvas.width = sharpCanvas.width;
      blurredCanvas.height = sharpCanvas.height;
      const blurredContext = blurredCanvas.getContext("2d");
      if (!sharpContext || !blurredContext) return;
      renderParsedPixelArtToCanvas(
        sharpContext,
        parsed,
        command.commands,
        { scale: 1, offsetX: padding, offsetY: padding },
      );
      blurredContext.filter = `blur(${command.amount}px)`;
      blurredContext.drawImage(sharpCanvas, 0, 0);
      const texture = Texture.from(blurredCanvas);
      generatedTextures.push(texture);
      graphics.setFillStyle({ color: 0xffffff, alpha: 1 });
      graphics.texture(
        texture,
        0xffffff,
        -padding,
        -padding,
        blurredCanvas.width,
        blurredCanvas.height,
      );
      return;
    }
    if (command.type === "cut") {
      if (command.shape === "rect") {
        if (command.rotation === 0) {
          graphics.rect(command.x, command.y, command.width, command.height);
        } else {
          const radians = command.rotation * Math.PI / 180;
          const cosine = Math.cos(radians);
          const sine = Math.sin(radians);
          const centerX = command.x + command.width / 2;
          const centerY = command.y + command.height / 2;
          const rotatePoint = (x: number, y: number) => [
            centerX + x * cosine - y * sine,
            centerY + x * sine + y * cosine,
          ];
          const halfWidth = command.width / 2;
          const halfHeight = command.height / 2;
          graphics.poly([
            ...rotatePoint(-halfWidth, -halfHeight),
            ...rotatePoint(halfWidth, -halfHeight),
            ...rotatePoint(halfWidth, halfHeight),
            ...rotatePoint(-halfWidth, halfHeight),
          ], true);
        }
      } else if (command.shape === "circle") {
        graphics.circle(command.x, command.y, command.radius);
      } else if (command.shape === "ellipse" && command.rotation === 0) {
        graphics.ellipse(command.x, command.y, command.radiusX, command.radiusY);
      } else if (command.shape === "ellipse") {
        const radians = command.rotation * Math.PI / 180;
        const cosine = Math.cos(radians);
        const sine = Math.sin(radians);
        const points: number[] = [];
        for (let index = 0; index < 32; index++) {
          const angle = index / 32 * Math.PI * 2;
          const localX = Math.cos(angle) * command.radiusX;
          const localY = Math.sin(angle) * command.radiusY;
          points.push(
            command.x + localX * cosine - localY * sine,
            command.y + localX * sine + localY * cosine,
          );
        }
        graphics.poly(points, true);
      } else if (command.shape === "triangle") {
        graphics.poly([
          command.x1,
          command.y1,
          command.x2,
          command.y2,
          command.x3,
          command.y3,
        ], true);
      } else if (command.shape === "line") {
        graphics
          .moveTo(command.x1, command.y1)
          .lineTo(command.x2, command.y2)
          .stroke({ color: 0xffffff, width: command.width });
      } else if (command.shape === "quadratic") {
        graphics
          .moveTo(command.x1, command.y1)
          .quadraticCurveTo(
            command.controlX,
            command.controlY,
            command.x2,
            command.y2,
          )
          .stroke({ color: 0xffffff, width: command.width });
      } else if (command.shape === "bezier") {
        graphics
          .moveTo(command.x1, command.y1)
          .bezierCurveTo(
            command.control1X,
            command.control1Y,
            command.control2X,
            command.control2Y,
            command.x2,
            command.y2,
          )
          .stroke({ color: 0xffffff, width: command.width });
      } else {
        command.segments.forEach((segment) => {
          if (segment.type === "M") graphics.moveTo(segment.x, segment.y);
          else if (segment.type === "L") graphics.lineTo(segment.x, segment.y);
          else if (segment.type === "Q") {
            graphics.quadraticCurveTo(
              segment.controlX,
              segment.controlY,
              segment.x,
              segment.y,
            );
          } else if (segment.type === "C") {
            graphics.bezierCurveTo(
              segment.control1X,
              segment.control1Y,
              segment.control2X,
              segment.control2Y,
              segment.x,
              segment.y,
            );
          } else {
            graphics.closePath();
          }
        });
        if (command.shape === "strokePath") {
          graphics.stroke({ color: 0xffffff, width: command.width });
        }
      }
      graphics.cut();
      return;
    }
    if (command.type === "pixels") {
      pixelSpans(command, (x, y, width, color, alpha) => {
        graphics.rect(x, y, width, 1).fill({ color, alpha });
      });
      return;
    }
    const alpha = Math.max(0, Math.min(1, command.alpha));
    const gradient = typeof command.color === "number"
      ? undefined
      : pixiGradients.get(command.color.name);
    const fill = gradient
      ? alpha === 1 ? gradient : { fill: gradient, alpha }
      : alpha === 1
        ? command.color as number
        : { color: command.color as number, alpha };
    const stroke = (width: number) => gradient
      ? { fill: gradient, width, alpha }
      : { color: command.color as number, width, alpha };
    if (command.type === "rect") {
      if (command.rotation === 0) {
        graphics.rect(command.x, command.y, command.width, command.height).fill(fill);
      } else {
        const radians = command.rotation * Math.PI / 180;
        const cosine = Math.cos(radians);
        const sine = Math.sin(radians);
        const centerX = command.x + command.width / 2;
        const centerY = command.y + command.height / 2;
        const rotatePoint = (x: number, y: number) => [
          centerX + x * cosine - y * sine,
          centerY + x * sine + y * cosine,
        ];
        const halfWidth = command.width / 2;
        const halfHeight = command.height / 2;
        graphics.poly([
          ...rotatePoint(-halfWidth, -halfHeight),
          ...rotatePoint(halfWidth, -halfHeight),
          ...rotatePoint(halfWidth, halfHeight),
          ...rotatePoint(-halfWidth, halfHeight),
        ], true).fill(fill);
      }
    } else if (command.type === "circle") {
      graphics.circle(command.x, command.y, command.radius).fill(fill);
    } else if (command.type === "ellipse") {
      if (command.rotation === 0) {
        graphics.ellipse(command.x, command.y, command.radiusX, command.radiusY).fill(fill);
      } else {
        const radians = command.rotation * Math.PI / 180;
        const cosine = Math.cos(radians);
        const sine = Math.sin(radians);
        const points: number[] = [];
        for (let index = 0; index < 32; index++) {
          const angle = index / 32 * Math.PI * 2;
          const localX = Math.cos(angle) * command.radiusX;
          const localY = Math.sin(angle) * command.radiusY;
          points.push(
            command.x + localX * cosine - localY * sine,
            command.y + localX * sine + localY * cosine,
          );
        }
        graphics.poly(points, true).fill(fill);
      }
    } else if (command.type === "triangle") {
      graphics.poly([
        command.x1,
        command.y1,
        command.x2,
        command.y2,
        command.x3,
        command.y3,
      ], true).fill(fill);
    } else if (command.type === "path" || command.type === "strokePath") {
      command.segments.forEach((segment) => {
        if (segment.type === "M") {
          graphics.moveTo(segment.x, segment.y);
        } else if (segment.type === "L") {
          graphics.lineTo(segment.x, segment.y);
        } else if (segment.type === "Q") {
          graphics.quadraticCurveTo(
            segment.controlX,
            segment.controlY,
            segment.x,
            segment.y,
          );
        } else if (segment.type === "C") {
          graphics.bezierCurveTo(
            segment.control1X,
            segment.control1Y,
            segment.control2X,
            segment.control2Y,
            segment.x,
            segment.y,
          );
        } else {
          graphics.closePath();
        }
      });
      if (command.type === "strokePath") graphics.stroke(stroke(command.width));
      else graphics.fill(fill);
    } else if (command.type === "line") {
      graphics
        .moveTo(command.x1, command.y1)
        .lineTo(command.x2, command.y2)
        .stroke(stroke(command.width));
    } else if (command.type === "quadratic") {
      graphics
        .moveTo(command.x1, command.y1)
        .quadraticCurveTo(command.controlX, command.controlY, command.x2, command.y2)
        .stroke(stroke(command.width));
    } else {
      graphics
        .moveTo(command.x1, command.y1)
        .bezierCurveTo(
          command.control1X,
          command.control1Y,
          command.control2X,
          command.control2Y,
          command.x2,
          command.y2,
        )
        .stroke(stroke(command.width));
    }
  });
  return parsed;
};

export const renderPixelArtAssetToPixi = (
  graphics: PixiGraphicsLike,
  asset: PixelArtAsset,
  runtimeVariables: PixelArtVariables = {},
  overrideVariables: PixelArtVariables = {},
) => renderPixelArtToPixi(
  graphics,
  pixelArtSourceWithCanvas(asset.source, asset.width, asset.height),
  {
    ...mergePixelArtVariables(asset, runtimeVariables),
    ...overrideVariables,
  },
);

const renderParsedPixelArtToCanvas = (
  context: CanvasRenderingContext2D,
  parsed: ParsedPixelArt,
  commands: PixelArtCommand[],
  layout: { scale?: number; offsetX?: number; offsetY?: number } = {},
) => {
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  if (parsed.width <= 0 || parsed.height <= 0) return parsed;
  const availableScale = Math.min(
    context.canvas.width / parsed.width,
    context.canvas.height / parsed.height,
  );
  const scale = layout.scale ?? (availableScale >= 1
    ? Math.max(1, Math.floor(availableScale))
    : Math.max(0.01, availableScale));
  const offsetX = layout.offsetX ?? Math.floor((context.canvas.width - parsed.width * scale) / 2);
  const offsetY = layout.offsetY ?? Math.floor((context.canvas.height - parsed.height * scale) / 2);
  const canvasPaint = (paint: PixelArtPaint) => {
    if (typeof paint === "number") return `#${paint.toString(16).padStart(6, "0")}`;
    const definition = parsed.gradients[paint.name];
    const gradient = definition.type === "linear"
      ? context.createLinearGradient(
          offsetX + definition.x0 * scale,
          offsetY + definition.y0 * scale,
          offsetX + definition.x1 * scale,
          offsetY + definition.y1 * scale,
        )
      : context.createRadialGradient(
          offsetX + definition.x0 * scale,
          offsetY + definition.y0 * scale,
          definition.radius0 * scale,
          offsetX + definition.x1 * scale,
          offsetY + definition.y1 * scale,
          definition.radius1 * scale,
        );
    definition.stops.forEach((stop) => {
      gradient.addColorStop(stop.offset, `#${stop.color.toString(16).padStart(6, "0")}`);
    });
    return gradient;
  };
  context.imageSmoothingEnabled = false;
  let layerBeforeLastShape: HTMLCanvasElement | null = null;
  commands.forEach((command) => {
    if (command.type === "blur") {
      const layer = context.canvas.ownerDocument.createElement("canvas");
      layer.width = context.canvas.width;
      layer.height = context.canvas.height;
      const layerContext = layer.getContext("2d");
      if (!layerContext) return;
      renderParsedPixelArtToCanvas(layerContext, parsed, command.commands);
      context.save();
      context.globalAlpha = 1;
      context.filter = `blur(${command.amount * scale}px)`;
      context.drawImage(layer, 0, 0);
      context.restore();
      layerBeforeLastShape = null;
      return;
    }
    if (command.type === "cut") {
      if (!layerBeforeLastShape) return;
      const mask = context.canvas.ownerDocument.createElement("canvas");
      mask.width = context.canvas.width;
      mask.height = context.canvas.height;
      const maskContext = mask.getContext("2d");
      if (!maskContext) return;
      maskContext.fillStyle = "#ffffff";
      maskContext.strokeStyle = "#ffffff";
      maskContext.beginPath();
      let stroked = false;
      if (command.shape === "rect") {
        if (command.rotation === 0) {
          maskContext.rect(
            offsetX + command.x * scale,
            offsetY + command.y * scale,
            command.width * scale,
            command.height * scale,
          );
        } else {
          const radians = command.rotation * Math.PI / 180;
          const cosine = Math.cos(radians);
          const sine = Math.sin(radians);
          const centerX = command.x + command.width / 2;
          const centerY = command.y + command.height / 2;
          const rotatePoint = (x: number, y: number) => [
            offsetX + (centerX + x * cosine - y * sine) * scale,
            offsetY + (centerY + x * sine + y * cosine) * scale,
          ];
          const halfWidth = command.width / 2;
          const halfHeight = command.height / 2;
          const points = [
            rotatePoint(-halfWidth, -halfHeight),
            rotatePoint(halfWidth, -halfHeight),
            rotatePoint(halfWidth, halfHeight),
            rotatePoint(-halfWidth, halfHeight),
          ];
          maskContext.moveTo(points[0][0], points[0][1]);
          points.slice(1).forEach(([x, y]) => maskContext.lineTo(x, y));
          maskContext.closePath();
        }
      } else if (command.shape === "circle" || command.shape === "ellipse") {
        maskContext.ellipse(
          offsetX + command.x * scale,
          offsetY + command.y * scale,
          (command.shape === "circle" ? command.radius : command.radiusX) * scale,
          (command.shape === "circle" ? command.radius : command.radiusY) * scale,
          command.shape === "ellipse" ? command.rotation * Math.PI / 180 : 0,
          0,
          Math.PI * 2,
        );
      } else if (command.shape === "triangle") {
        maskContext.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
        maskContext.lineTo(offsetX + command.x2 * scale, offsetY + command.y2 * scale);
        maskContext.lineTo(offsetX + command.x3 * scale, offsetY + command.y3 * scale);
        maskContext.closePath();
      } else if (command.shape === "line") {
        maskContext.lineWidth = command.width * scale;
        maskContext.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
        maskContext.lineTo(offsetX + command.x2 * scale, offsetY + command.y2 * scale);
        stroked = true;
      } else if (command.shape === "quadratic") {
        maskContext.lineWidth = command.width * scale;
        maskContext.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
        maskContext.quadraticCurveTo(
          offsetX + command.controlX * scale,
          offsetY + command.controlY * scale,
          offsetX + command.x2 * scale,
          offsetY + command.y2 * scale,
        );
        stroked = true;
      } else if (command.shape === "bezier") {
        maskContext.lineWidth = command.width * scale;
        maskContext.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
        maskContext.bezierCurveTo(
          offsetX + command.control1X * scale,
          offsetY + command.control1Y * scale,
          offsetX + command.control2X * scale,
          offsetY + command.control2Y * scale,
          offsetX + command.x2 * scale,
          offsetY + command.y2 * scale,
        );
        stroked = true;
      } else {
        if (command.shape === "strokePath") {
          maskContext.lineWidth = command.width * scale;
          stroked = true;
        }
        command.segments.forEach((segment) => {
          if (segment.type === "M") {
            maskContext.moveTo(offsetX + segment.x * scale, offsetY + segment.y * scale);
          } else if (segment.type === "L") {
            maskContext.lineTo(offsetX + segment.x * scale, offsetY + segment.y * scale);
          } else if (segment.type === "Q") {
            maskContext.quadraticCurveTo(
              offsetX + segment.controlX * scale,
              offsetY + segment.controlY * scale,
              offsetX + segment.x * scale,
              offsetY + segment.y * scale,
            );
          } else if (segment.type === "C") {
            maskContext.bezierCurveTo(
              offsetX + segment.control1X * scale,
              offsetY + segment.control1Y * scale,
              offsetX + segment.control2X * scale,
              offsetY + segment.control2Y * scale,
              offsetX + segment.x * scale,
              offsetY + segment.y * scale,
            );
          } else {
            maskContext.closePath();
          }
        });
      }
      if (stroked) maskContext.stroke();
      else maskContext.fill();

      const restoredLayer = context.canvas.ownerDocument.createElement("canvas");
      restoredLayer.width = context.canvas.width;
      restoredLayer.height = context.canvas.height;
      const restoredContext = restoredLayer.getContext("2d");
      if (!restoredContext) return;
      restoredContext.drawImage(layerBeforeLastShape, 0, 0);
      restoredContext.globalCompositeOperation = "destination-in";
      restoredContext.drawImage(mask, 0, 0);

      context.save();
      context.globalAlpha = 1;
      context.globalCompositeOperation = "destination-out";
      context.drawImage(mask, 0, 0);
      context.globalCompositeOperation = "source-over";
      context.drawImage(restoredLayer, 0, 0);
      context.restore();
      return;
    }
    layerBeforeLastShape = context.canvas.ownerDocument.createElement("canvas");
    layerBeforeLastShape.width = context.canvas.width;
    layerBeforeLastShape.height = context.canvas.height;
    layerBeforeLastShape.getContext("2d")?.drawImage(context.canvas, 0, 0);
    if (command.type === "pixels") {
      pixelSpans(command, (x, y, width, color, alpha) => {
        context.globalAlpha = alpha;
        context.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
        context.fillRect(offsetX + x * scale, offsetY + y * scale, width * scale, scale);
      });
      return;
    }
    context.globalAlpha = Math.max(0, Math.min(1, command.alpha));
    context.fillStyle = canvasPaint(command.color);
    context.strokeStyle = context.fillStyle;
    if (command.type === "rect") {
      if (command.rotation === 0) {
        context.fillRect(
          offsetX + command.x * scale,
          offsetY + command.y * scale,
          command.width * scale,
          command.height * scale,
        );
      } else {
        const centerX = offsetX + (command.x + command.width / 2) * scale;
        const centerY = offsetY + (command.y + command.height / 2) * scale;
        context.save();
        context.translate(centerX, centerY);
        context.rotate(command.rotation * Math.PI / 180);
        context.fillRect(
          -command.width * scale / 2,
          -command.height * scale / 2,
          command.width * scale,
          command.height * scale,
        );
        context.restore();
      }
    } else if (command.type === "circle" || command.type === "ellipse") {
      context.beginPath();
      context.ellipse(
        offsetX + command.x * scale,
        offsetY + command.y * scale,
        (command.type === "circle" ? command.radius : command.radiusX) * scale,
        (command.type === "circle" ? command.radius : command.radiusY) * scale,
        command.type === "ellipse" ? command.rotation * Math.PI / 180 : 0,
        0,
        Math.PI * 2,
      );
      context.fill();
    } else if (command.type === "triangle") {
      context.beginPath();
      context.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
      context.lineTo(offsetX + command.x2 * scale, offsetY + command.y2 * scale);
      context.lineTo(offsetX + command.x3 * scale, offsetY + command.y3 * scale);
      context.closePath();
      context.fill();
    } else if (command.type === "path" || command.type === "strokePath") {
      context.beginPath();
      command.segments.forEach((segment) => {
        if (segment.type === "M") {
          context.moveTo(offsetX + segment.x * scale, offsetY + segment.y * scale);
        } else if (segment.type === "L") {
          context.lineTo(offsetX + segment.x * scale, offsetY + segment.y * scale);
        } else if (segment.type === "Q") {
          context.quadraticCurveTo(
            offsetX + segment.controlX * scale,
            offsetY + segment.controlY * scale,
            offsetX + segment.x * scale,
            offsetY + segment.y * scale,
          );
        } else if (segment.type === "C") {
          context.bezierCurveTo(
            offsetX + segment.control1X * scale,
            offsetY + segment.control1Y * scale,
            offsetX + segment.control2X * scale,
            offsetY + segment.control2Y * scale,
            offsetX + segment.x * scale,
            offsetY + segment.y * scale,
          );
        } else {
          context.closePath();
        }
      });
      if (command.type === "strokePath") {
        context.lineWidth = command.width * scale;
        context.stroke();
      } else {
        context.fill();
      }
    } else if (command.type === "line") {
      context.beginPath();
      context.lineWidth = command.width * scale;
      context.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
      context.lineTo(offsetX + command.x2 * scale, offsetY + command.y2 * scale);
      context.stroke();
    } else if (command.type === "quadratic") {
      context.beginPath();
      context.lineWidth = command.width * scale;
      context.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
      context.quadraticCurveTo(
        offsetX + command.controlX * scale,
        offsetY + command.controlY * scale,
        offsetX + command.x2 * scale,
        offsetY + command.y2 * scale,
      );
      context.stroke();
    } else {
      context.beginPath();
      context.lineWidth = command.width * scale;
      context.moveTo(offsetX + command.x1 * scale, offsetY + command.y1 * scale);
      context.bezierCurveTo(
        offsetX + command.control1X * scale,
        offsetY + command.control1Y * scale,
        offsetX + command.control2X * scale,
        offsetY + command.control2Y * scale,
        offsetX + command.x2 * scale,
        offsetY + command.y2 * scale,
      );
      context.stroke();
    }
  });
  context.globalAlpha = 1;
  return parsed;
};

export const renderPixelArtToCanvas = (
  context: CanvasRenderingContext2D,
  source: string,
  variables: PixelArtVariables = {},
  options: { allowPartial?: boolean } = {},
) => {
  const parsed = parsePixelArt(source, variables);
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  if (parsed.errors.length > 0 && !options.allowPartial) return parsed;
  return renderParsedPixelArtToCanvas(context, parsed, parsed.commands);
};

let catalogPromise: Promise<Map<string, PixelArtAsset>> | null = null;

export const fetchPixelArtCatalog = async (refresh = false) => {
  if (!catalogPromise || refresh) {
    catalogPromise = fetch("/api/pixel-art")
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load pixel artwork");
        const result = await response.json();
        return new Map<string, PixelArtAsset>(
          (result.items || []).map((asset: PixelArtAsset) => [asset.key, asset]),
        );
      })
      .catch((error) => {
        catalogPromise = null;
        throw error;
      });
  }
  return catalogPromise;
};
