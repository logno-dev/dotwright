import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  Check,
  Circle,
  CircleHelp,
  Code2,
  Eye,
  Hand,
  Minus,
  Move,
  Pencil,
  RotateCw,
  Scissors,
  Spline,
  Square,
  Triangle,
  Undo2,
  Trash2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  X,
} from "lucide-solid";
import type { Compartment } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { undo, redo, isolateHistory } from "@codemirror/commands";
import PixelPaintEditor, { createPaintSettings, type PaintSettings } from "./PixelPaintEditor";
import "./PixelScriptEditor.css";
import {
  parsePixelArt,
  pixelArtSourceWithCanvas,
  renderPixelArtToCanvas,
  shiftPixelArtSource,
  stripPixelArtCanvasCommand,
  type PixelArtCommand,
} from "dotwright-pixelscript";
import type { PixelArtVariables } from "dotwright-pixelscript";

const STARTER_SOURCE = `// Canvas dimensions are supplied by the artwork category.
color shadow #0d0d12
color primary #7e9cd8

rect 8 8 16 16 shadow
rect 10 6 12 16 primary
rect 12 10 3 3 #dcd7ba
rect 19 10 3 3 #dcd7ba`;

let pixelScriptVimCommandsRegistered = false;

type VisualTool =
  | "select"
  | "edit"
  | "rect"
  | "circle"
  | "ellipse"
  | "triangle"
  | "line"
  | "quadratic"
  | "bezier"
  | "path"
  | "strokePath"
  | "rotate";
type CanvasPoint = { x: number; y: number };
type PathNode = {
  point: CanvasPoint;
  incoming?: CanvasPoint;
  outgoing?: CanvasPoint;
};

export type PixelScriptEditorProps = {
  paintSettings?: PaintSettings;
  source: string;
  width: number;
  height: number;
  variables?: PixelArtVariables;
  variableSuggestions?: Array<{
    name: string;
    description?: string;
    kind?: "color" | "number";
  }>;
  onSourceChange?: (source: string) => void;
};

export default function PixelScriptEditor(props: PixelScriptEditorProps) {
  const paintSettings = props.paintSettings ?? createPaintSettings();
  const [source, setSource] = createSignal(
    props.source ? stripPixelArtCanvasCommand(props.source) : STARTER_SOURCE,
  );
  const [showReference, setShowReference] = createSignal(false);
  const [paintMode, setPaintMode] = createSignal(/^\s*pixels\s/im.test(props.source));
  const [showValidationDetails, setShowValidationDetails] = createSignal(false);
  const [vimEnabled, setVimEnabled] = createSignal(false);
  const [previewCoordinate, setPreviewCoordinate] = createSignal<{ x: number; y: number } | null>(null);
  const [moveMode, setMoveMode] = createSignal(false);
  const [moveOffset, setMoveOffset] = createSignal({ x: 0, y: 0 });
  const [moveSelectionCount, setMoveSelectionCount] = createSignal(0);
  const [visualTool, setVisualTool] = createSignal<VisualTool>("select");
  const [visualPaint, setVisualPaint] = createSignal("#7e9cd8");
  const [visualStrokeWidth, setVisualStrokeWidth] = createSignal(2);
  const [visualAlpha, setVisualAlpha] = createSignal(1);
  const [visualCutMode, setVisualCutMode] = createSignal(false);
  const [visualPoints, setVisualPoints] = createSignal<CanvasPoint[]>([]);
  const [pathNodes, setPathNodes] = createSignal<PathNode[]>([]);
  const [dragStart, setDragStart] = createSignal<CanvasPoint | null>(null);
  const [selectedEditorLine, setSelectedEditorLine] = createSignal(1);
  const [selectionHighlightVisible, setSelectionHighlightVisible] = createSignal(false);
  const [visualToolMessage, setVisualToolMessage] = createSignal<string | null>(null);
  const [selectedEditPointIndex, setSelectedEditPointIndex] = createSignal<number | null>(null);
  const [previewZoom, setPreviewZoom] = createSignal(1);
  const [previewDisplayScale, setPreviewDisplayScale] = createSignal(1);
  const [previewPan, setPreviewPan] = createSignal({ x: 0, y: 0 });
  const [previewPanMode, setPreviewPanMode] = createSignal(false);
  const [spacePanActive, setSpacePanActive] = createSignal(false);
  let preview!: HTMLCanvasElement;
  let previewOverlay!: HTMLCanvasElement;
  let previewStack!: HTMLDivElement;
  let previewStage!: HTMLDivElement;
  let codeEditorHost!: HTMLDivElement;
  let codeEditor: EditorView | undefined;
  // A timeline paste can arrive while the new frame's CodeMirror modules
  // are loading. Preserve those transactions rather than baking them in.
  const earlyPaint: string[] = [];
  function paint(next: string) {
    if (codeEditor) codeEditor.dispatch({
      changes: { from: 0, to: codeEditor.state.doc.length, insert: next },
      annotations: isolateHistory.of("full"),
    });
    else {
      earlyPaint.push(source());
      setSource(next);
      props.onSourceChange?.(next);
    }
  }
  let vimCompartment: Compartment | undefined;
  let previewObserver: ResizeObserver | undefined;
  let editorDisposed = false;
  let applyingMoveShift = false;
  let moveBaselineSource = "";
  let moveSelectedLines: number[] = [];
  let pendingMoveSelection: Array<{ from: number; to: number }> | null = null;
  let selectionHighlightTimer: ReturnType<typeof setTimeout> | undefined;
  let moveDragState: {
    start: CanvasPoint;
    initialOffset: CanvasPoint;
    pointerId: number;
  } | null = null;
  let previewPanDragState: {
    startClientX: number;
    startClientY: number;
    initialPan: CanvasPoint;
    pointerId: number;
  } | null = null;
  let editHandleDrag: {
    pointIndex: number;
    pointerId: number;
  } | null = null;
  let pendingPathNode: PathNode | null = null;
  let pathNodePointerId: number | null = null;
  let rotationState: {
    center: CanvasPoint;
    startAngle: number;
    baselineLine: string;
  } | null = null;
  const previewPanning = () => previewPanMode() || spacePanActive();
  let toggleEditorComments = () => undefined;
  let forceEditorLint = () => undefined;
  const previewVariables = () => props.variables || {};
  const dimensions = createMemo(() => ({
    width: Math.max(1, Math.min(2048, Math.round(props.width))),
    height: Math.max(1, Math.min(2048, Math.round(props.height))),
  }));
  const composedSource = createMemo(() => pixelArtSourceWithCanvas(
    source(),
    dimensions().width,
    dimensions().height,
  ));
  const parsed = createMemo(() => parsePixelArt(composedSource(), previewVariables()));
  const selectedVisualObject = createMemo(() => {
    const lines = source().split(/\r?\n/);
    const lineNumber = selectedEditorLine();
    const lineText = lines[lineNumber - 1] || "";
    const operation = lineText.trim().split(/\s+/)[0]?.toLowerCase();
    if (![
      "rect",
      "circle",
      "ellipse",
      "triangle",
      "line",
      "quadratic",
      "bezier",
      "path",
      "strokepath",
    ].includes(operation)) return null;
    const definitions = lines.filter((line) =>
      /^\s*(?:color|number|linearGradient|radialGradient)\s+/i.test(line)
    );
    const selectionSource = pixelArtSourceWithCanvas(
      [...definitions, lineText].join("\n"),
      dimensions().width,
      dimensions().height,
    );
    const selection = parsePixelArt(selectionSource, previewVariables());
    if (selection.errors.length > 0 || selection.commands.length === 0) return null;
    return {
      command: selection.commands[selection.commands.length - 1],
      lineNumber,
      lineText,
    };
  });

  const flashSelectedVisualObject = () => {
    if (selectionHighlightTimer) clearTimeout(selectionHighlightTimer);
    setSelectionHighlightVisible(true);
    selectionHighlightTimer = setTimeout(() => {
      setSelectionHighlightVisible(false);
      selectionHighlightTimer = undefined;
    }, 450);
  };

  const commandPoints = (command: PixelArtCommand): CanvasPoint[] => {
    if (command.type === "rect") {
      const center = { x: command.x + command.width / 2, y: command.y + command.height / 2 };
      const radians = command.rotation * Math.PI / 180;
      return [
        { x: command.x, y: command.y },
        { x: command.x + command.width, y: command.y },
        { x: command.x + command.width, y: command.y + command.height },
        { x: command.x, y: command.y + command.height },
      ].map((point) => {
        const offsetX = point.x - center.x;
        const offsetY = point.y - center.y;
        return {
          x: center.x + offsetX * Math.cos(radians) - offsetY * Math.sin(radians),
          y: center.y + offsetX * Math.sin(radians) + offsetY * Math.cos(radians),
        };
      });
    }
    if (command.type === "circle") {
      return [{ x: command.x + command.radius, y: command.y }];
    }
    if (command.type === "ellipse") {
      const radians = command.rotation * Math.PI / 180;
      return [
        {
          x: command.x + command.radiusX * Math.cos(radians),
          y: command.y + command.radiusX * Math.sin(radians),
        },
        {
          x: command.x - command.radiusY * Math.sin(radians),
          y: command.y + command.radiusY * Math.cos(radians),
        },
      ];
    }
    if (command.type === "triangle") {
      return [
        { x: command.x1, y: command.y1 },
        { x: command.x2, y: command.y2 },
        { x: command.x3, y: command.y3 },
      ];
    }
    if (command.type === "line") {
      return [{ x: command.x1, y: command.y1 }, { x: command.x2, y: command.y2 }];
    }
    if (command.type === "quadratic") {
      return [
        { x: command.x1, y: command.y1 },
        { x: command.controlX, y: command.controlY },
        { x: command.x2, y: command.y2 },
      ];
    }
    if (command.type === "bezier") {
      return [
        { x: command.x1, y: command.y1 },
        { x: command.control1X, y: command.control1Y },
        { x: command.control2X, y: command.control2Y },
        { x: command.x2, y: command.y2 },
      ];
    }
    if (command.type === "path" || command.type === "strokePath") {
      return command.segments.flatMap((segment) => {
        if (segment.type === "M" || segment.type === "L") return [{ x: segment.x, y: segment.y }];
        if (segment.type === "Q") {
          return [
            { x: segment.controlX, y: segment.controlY },
            { x: segment.x, y: segment.y },
          ];
        }
        if (segment.type === "C") {
          return [
            { x: segment.control1X, y: segment.control1Y },
            { x: segment.control2X, y: segment.control2Y },
            { x: segment.x, y: segment.y },
          ];
        }
        return [];
      });
    }
    return [];
  };

  const commandCenter = (command: PixelArtCommand) => {
    if (command.type === "rect") {
      return { x: command.x + command.width / 2, y: command.y + command.height / 2 };
    }
    if (command.type === "circle" || command.type === "ellipse") return { x: command.x, y: command.y };
    const points = commandPoints(command);
    if (points.length === 0) return null;
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
  };

  const supportsEditablePoints = (command: PixelArtCommand) => [
    "rect",
    "circle",
    "ellipse",
    "triangle",
    "line",
    "quadratic",
    "bezier",
    "path",
    "strokePath",
  ].includes(command.type);

  const commandPointRoles = (
    command: PixelArtCommand,
  ): Array<"endpoint" | "control"> => {
    if (command.type === "quadratic") return ["endpoint", "control", "endpoint"];
    if (command.type === "bezier") return ["endpoint", "control", "control", "endpoint"];
    if (command.type === "path" || command.type === "strokePath") {
      return command.segments.flatMap((segment) => {
        if (segment.type === "M" || segment.type === "L") return ["endpoint"] as const;
        if (segment.type === "Q") return ["control", "endpoint"] as const;
        if (segment.type === "C") return ["control", "control", "endpoint"] as const;
        return [];
      });
    }
    return commandPoints(command).map(() => "endpoint");
  };

  const selectedPaintToken = (lineText: string, command: PixelArtCommand) => {
    const tokens = lineText.trim().split(/\s+/);
    const paintIndex: Partial<Record<PixelArtCommand["type"], number>> = {
      rect: 5,
      circle: 4,
      ellipse: 5,
      triangle: 7,
      line: 6,
      quadratic: 8,
      bezier: 10,
      path: 1,
      strokePath: 2,
    };
    return tokens[paintIndex[command.type] ?? -1] || visualPaint();
  };

  const serializedPathSegments = (
    segments: Extract<PixelArtCommand, { type: "path" | "strokePath" }>["segments"],
  ) => segments.map((segment) => {
    if (segment.type === "M" || segment.type === "L") {
      return `${segment.type} ${formatVisualNumber(segment.x)} ${formatVisualNumber(segment.y)}`;
    }
    if (segment.type === "Q") {
      return `Q ${formatVisualNumber(segment.controlX)} ${formatVisualNumber(segment.controlY)} ` +
        `${formatVisualNumber(segment.x)} ${formatVisualNumber(segment.y)}`;
    }
    if (segment.type === "C") {
      return `C ${formatVisualNumber(segment.control1X)} ${formatVisualNumber(segment.control1Y)} ` +
        `${formatVisualNumber(segment.control2X)} ${formatVisualNumber(segment.control2Y)} ` +
        `${formatVisualNumber(segment.x)} ${formatVisualNumber(segment.y)}`;
    }
    return "Z";
  }).join(" ");

  const serializeVisualCommand = (
    command: PixelArtCommand,
    originalLine: string,
    paintOverride?: string,
  ) => {
    const paint = paintOverride || selectedPaintToken(originalLine, command);
    const commentIndex = originalLine.indexOf("//");
    const comment = commentIndex >= 0 ? ` ${originalLine.slice(commentIndex).trimStart()}` : "";
    let code: string | null = null;
    if (command.type === "rect") {
      code = `rect ${formatVisualNumber(command.x)} ${formatVisualNumber(command.y)} ` +
        `${formatVisualNumber(command.width)} ${formatVisualNumber(command.height)} ` +
        `${paint} ${command.alpha} ${formatVisualNumber(command.rotation)}`;
    } else if (command.type === "circle") {
      code = `circle ${formatVisualNumber(command.x)} ${formatVisualNumber(command.y)} ` +
        `${formatVisualNumber(command.radius)} ${paint} ${command.alpha}`;
    } else if (command.type === "ellipse") {
      code = `ellipse ${formatVisualNumber(command.x)} ${formatVisualNumber(command.y)} ` +
        `${formatVisualNumber(command.radiusX)} ${formatVisualNumber(command.radiusY)} ` +
        `${paint} ${command.alpha} ${formatVisualNumber(command.rotation)}`;
    } else if (command.type === "triangle") {
      code = `triangle ${formatVisualNumber(command.x1)} ${formatVisualNumber(command.y1)} ` +
        `${formatVisualNumber(command.x2)} ${formatVisualNumber(command.y2)} ` +
        `${formatVisualNumber(command.x3)} ${formatVisualNumber(command.y3)} ${paint} ${command.alpha}`;
    } else if (command.type === "line") {
      code = `line ${formatVisualNumber(command.x1)} ${formatVisualNumber(command.y1)} ` +
        `${formatVisualNumber(command.x2)} ${formatVisualNumber(command.y2)} ` +
        `${formatVisualNumber(command.width)} ${paint} ${command.alpha}`;
    } else if (command.type === "quadratic") {
      code = `quadratic ${formatVisualNumber(command.x1)} ${formatVisualNumber(command.y1)} ` +
        `${formatVisualNumber(command.controlX)} ${formatVisualNumber(command.controlY)} ` +
        `${formatVisualNumber(command.x2)} ${formatVisualNumber(command.y2)} ` +
        `${formatVisualNumber(command.width)} ${paint} ${command.alpha}`;
    } else if (command.type === "bezier") {
      code = `bezier ${formatVisualNumber(command.x1)} ${formatVisualNumber(command.y1)} ` +
        `${formatVisualNumber(command.control1X)} ${formatVisualNumber(command.control1Y)} ` +
        `${formatVisualNumber(command.control2X)} ${formatVisualNumber(command.control2Y)} ` +
        `${formatVisualNumber(command.x2)} ${formatVisualNumber(command.y2)} ` +
        `${formatVisualNumber(command.width)} ${paint} ${command.alpha}`;
    } else if (command.type === "path") {
      code = `path ${paint} ${command.alpha} ${serializedPathSegments(command.segments)}`;
    } else if (command.type === "strokePath") {
      code = `strokePath ${formatVisualNumber(command.width)} ${paint} ${command.alpha} ` +
        serializedPathSegments(command.segments);
    }
    return code ? `${code}${comment}` : originalLine;
  };

  const commandWithPoint = (
    command: PixelArtCommand,
    pointIndex: number,
    point: CanvasPoint,
    options: { breakMirroredPathHandles?: boolean } = {},
  ): PixelArtCommand | null => {
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    if (command.type === "rect") {
      if (pointIndex < 0 || pointIndex > 3) return null;
      const opposite = commandPoints(command)[(pointIndex + 2) % 4];
      const center = {
        x: (x + opposite.x) / 2,
        y: (y + opposite.y) / 2,
      };
      const radians = command.rotation * Math.PI / 180;
      const deltaX = x - opposite.x;
      const deltaY = y - opposite.y;
      const width = Math.max(1, Math.round(Math.abs(
        deltaX * Math.cos(radians) + deltaY * Math.sin(radians),
      )));
      const height = Math.max(1, Math.round(Math.abs(
        -deltaX * Math.sin(radians) + deltaY * Math.cos(radians),
      )));
      return {
        ...command,
        x: Math.round(center.x - width / 2),
        y: Math.round(center.y - height / 2),
        width,
        height,
      };
    }
    if (command.type === "circle") {
      return {
        ...command,
        radius: Math.max(1, Math.round(Math.hypot(x - command.x, y - command.y))),
      };
    }
    if (command.type === "ellipse") {
      if (pointIndex < 0 || pointIndex > 1) return null;
      const radians = command.rotation * Math.PI / 180;
      const deltaX = x - command.x;
      const deltaY = y - command.y;
      const localX = deltaX * Math.cos(radians) + deltaY * Math.sin(radians);
      const localY = -deltaX * Math.sin(radians) + deltaY * Math.cos(radians);
      return pointIndex === 0
        ? { ...command, radiusX: Math.max(1, Math.round(Math.abs(localX))) }
        : { ...command, radiusY: Math.max(1, Math.round(Math.abs(localY))) };
    }
    if (command.type === "triangle") {
      if (pointIndex === 0) return { ...command, x1: x, y1: y };
      if (pointIndex === 1) return { ...command, x2: x, y2: y };
      if (pointIndex === 2) return { ...command, x3: x, y3: y };
    } else if (command.type === "line") {
      if (pointIndex === 0) return { ...command, x1: x, y1: y };
      if (pointIndex === 1) return { ...command, x2: x, y2: y };
    } else if (command.type === "quadratic") {
      if (pointIndex === 0) return { ...command, x1: x, y1: y };
      if (pointIndex === 1) return { ...command, controlX: x, controlY: y };
      if (pointIndex === 2) return { ...command, x2: x, y2: y };
    } else if (command.type === "bezier") {
      if (pointIndex === 0) return { ...command, x1: x, y1: y };
      if (pointIndex === 1) return { ...command, control1X: x, control1Y: y };
      if (pointIndex === 2) return { ...command, control2X: x, control2Y: y };
      if (pointIndex === 3) return { ...command, x2: x, y2: y };
    } else if (command.type === "path" || command.type === "strokePath") {
      type PathPointKind = "endpoint" | "quadraticControl" | "control1" | "control2";
      const pointReferences: Array<{ segmentIndex: number; kind: PathPointKind }> = [];
      command.segments.forEach((segment, segmentIndex) => {
        if (segment.type === "M" || segment.type === "L") {
          pointReferences.push({ segmentIndex, kind: "endpoint" });
        } else if (segment.type === "Q") {
          pointReferences.push(
            { segmentIndex, kind: "quadraticControl" },
            { segmentIndex, kind: "endpoint" },
          );
        } else if (segment.type === "C") {
          pointReferences.push(
            { segmentIndex, kind: "control1" },
            { segmentIndex, kind: "control2" },
            { segmentIndex, kind: "endpoint" },
          );
        }
      });
      const reference = pointReferences[pointIndex];
      if (!reference) return null;

      const originalSegments = command.segments;
      const segments = command.segments.map((segment) => ({ ...segment })) as typeof command.segments;
      const originalSegment = originalSegments[reference.segmentIndex];
      const segment = segments[reference.segmentIndex];
      const previousEndpointIndex = (from: number) => {
        for (let index = from - 1; index >= 0; index -= 1) {
          if (originalSegments[index].type !== "Z") return index;
        }
        return -1;
      };
      const nextSegmentIndex = (from: number) => {
        for (let index = from + 1; index < originalSegments.length; index += 1) {
          if (originalSegments[index].type !== "Z") return index;
        }
        return -1;
      };
      const endpoint = (segmentIndex: number) => {
        const candidate = originalSegments[segmentIndex];
        return candidate && candidate.type !== "Z"
          ? { x: candidate.x, y: candidate.y }
          : null;
      };
      const mirrored = (
        anchor: CanvasPoint,
        first: CanvasPoint,
        second: CanvasPoint,
      ) => Math.hypot(
        first.x + second.x - anchor.x * 2,
        first.y + second.y - anchor.y * 2,
      ) < 0.01;

      if (reference.kind === "endpoint" && originalSegment.type !== "Z" && segment.type !== "Z") {
        const deltaX = x - originalSegment.x;
        const deltaY = y - originalSegment.y;
        segment.x = x;
        segment.y = y;
        if (segment.type === "C") {
          segment.control2X += deltaX;
          segment.control2Y += deltaY;
        }
        const nextIndex = nextSegmentIndex(reference.segmentIndex);
        const next = nextIndex >= 0 ? segments[nextIndex] : null;
        if (next?.type === "C") {
          next.control1X += deltaX;
          next.control1Y += deltaY;
        }
      } else if (
        reference.kind === "quadraticControl"
        && segment.type === "Q"
      ) {
        segment.controlX = x;
        segment.controlY = y;
      } else if (
        reference.kind === "control1"
        && segment.type === "C"
        && originalSegment.type === "C"
      ) {
        const previousIndex = previousEndpointIndex(reference.segmentIndex);
        const anchor = endpoint(previousIndex);
        const previous = previousIndex >= 0 ? segments[previousIndex] : null;
        const originalPrevious = previousIndex >= 0 ? originalSegments[previousIndex] : null;
        const wasMirrored = Boolean(
          anchor
          && originalPrevious?.type === "C"
          && mirrored(
            anchor,
            { x: originalSegment.control1X, y: originalSegment.control1Y },
            { x: originalPrevious.control2X, y: originalPrevious.control2Y },
          )
        );
        segment.control1X = x;
        segment.control1Y = y;
        if (
          !options.breakMirroredPathHandles
          && wasMirrored
          && anchor
          && previous?.type === "C"
        ) {
          previous.control2X = Math.round(anchor.x * 2 - x);
          previous.control2Y = Math.round(anchor.y * 2 - y);
        }
      } else if (
        reference.kind === "control2"
        && segment.type === "C"
        && originalSegment.type === "C"
      ) {
        const anchor = endpoint(reference.segmentIndex);
        const nextIndex = nextSegmentIndex(reference.segmentIndex);
        const next = nextIndex >= 0 ? segments[nextIndex] : null;
        const originalNext = nextIndex >= 0 ? originalSegments[nextIndex] : null;
        const wasMirrored = Boolean(
          anchor
          && originalNext?.type === "C"
          && mirrored(
            anchor,
            { x: originalSegment.control2X, y: originalSegment.control2Y },
            { x: originalNext.control1X, y: originalNext.control1Y },
          )
        );
        segment.control2X = x;
        segment.control2Y = y;
        if (
          !options.breakMirroredPathHandles
          && wasMirrored
          && anchor
          && next?.type === "C"
        ) {
          next.control1X = Math.round(anchor.x * 2 - x);
          next.control1Y = Math.round(anchor.y * 2 - y);
        }
      }
      return { ...command, segments } as PixelArtCommand;
    }
    return null;
  };

  const drawVisualOverlay = (context: CanvasRenderingContext2D) => {
    const selection = selectedVisualObject();
    let markerCommand: PixelArtCommand | null = null;
    const displayScale = Math.max(0.05, previewDisplayScale());
    const screenUnit = 1 / displayScale;
    const drawHandle = (
      point: CanvasPoint,
      color: string,
      selected = false,
    ) => {
      const outerSize = (selected ? 9 : 7) * screenUnit;
      const innerSize = (selected ? 7 : 5) * screenUnit;
      const centerSize = screenUnit;
      context.fillStyle = "#0d0d12";
      context.fillRect(
        point.x - outerSize / 2,
        point.y - outerSize / 2,
        outerSize,
        outerSize,
      );
      context.fillStyle = color;
      context.fillRect(
        point.x - innerSize / 2,
        point.y - innerSize / 2,
        innerSize,
        innerSize,
      );
      context.fillStyle = "#ffffff";
      context.fillRect(
        point.x - centerSize / 2,
        point.y - centerSize / 2,
        centerSize,
        centerSize,
      );
    };
    context.save();
    context.globalAlpha = 1;
    context.lineWidth = screenUnit;
    context.strokeStyle = "#e6c384";
    context.fillStyle = "#7fb4ca";
    context.setLineDash([2 * screenUnit, 2 * screenUnit]);

    if (
      selection
      && (
        selectionHighlightVisible()
        || visualTool() === "edit"
        || visualTool() === "rotate"
      )
    ) {
      const command = selection.command;
      context.beginPath();
      if (command.type === "rect") {
        const center = commandCenter(command)!;
        context.save();
        context.translate(center.x, center.y);
        context.rotate(command.rotation * Math.PI / 180);
        context.rect(-command.width / 2, -command.height / 2, command.width, command.height);
        context.restore();
      } else if (command.type === "circle") {
        context.arc(command.x, command.y, command.radius, 0, Math.PI * 2);
      } else if (command.type === "ellipse") {
        context.ellipse(
          command.x,
          command.y,
          command.radiusX,
          command.radiusY,
          command.rotation * Math.PI / 180,
          0,
          Math.PI * 2,
        );
      } else if (command.type === "triangle") {
        context.moveTo(command.x1, command.y1);
        context.lineTo(command.x2, command.y2);
        context.lineTo(command.x3, command.y3);
        context.closePath();
      } else if (command.type === "line") {
        context.moveTo(command.x1, command.y1);
        context.lineTo(command.x2, command.y2);
      } else if (command.type === "quadratic") {
        context.moveTo(command.x1, command.y1);
        context.quadraticCurveTo(command.controlX, command.controlY, command.x2, command.y2);
      } else if (command.type === "bezier") {
        context.moveTo(command.x1, command.y1);
        context.bezierCurveTo(
          command.control1X,
          command.control1Y,
          command.control2X,
          command.control2Y,
          command.x2,
          command.y2,
        );
      } else if (command.type === "path" || command.type === "strokePath") {
        for (const segment of command.segments) {
          if (segment.type === "M") context.moveTo(segment.x, segment.y);
          else if (segment.type === "L") context.lineTo(segment.x, segment.y);
          else if (segment.type === "Q") context.quadraticCurveTo(segment.controlX, segment.controlY, segment.x, segment.y);
          else if (segment.type === "C") {
            context.bezierCurveTo(
              segment.control1X,
              segment.control1Y,
              segment.control2X,
              segment.control2Y,
              segment.x,
              segment.y,
            );
          } else context.closePath();
        }
      }
      context.stroke();
      context.setLineDash([]);
      markerCommand = command;
    }

    const points = visualPoints();
    const livePoint = previewCoordinate();
    if (points.length > 0) {
      context.setLineDash([2 * screenUnit, 2 * screenUnit]);
      context.strokeStyle = "#7fb4ca";
      context.beginPath();
      if (visualTool() === "circle" && points.length === 2) {
        const radius = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
        context.arc(points[0].x, points[0].y, radius, 0, Math.PI * 2);
      } else if ((visualTool() === "rect" || visualTool() === "ellipse") && points.length === 2) {
        const left = Math.min(points[0].x, points[1].x);
        const top = Math.min(points[0].y, points[1].y);
        const width = Math.abs(points[1].x - points[0].x);
        const height = Math.abs(points[1].y - points[0].y);
        if (visualTool() === "rect") context.rect(left, top, width, height);
        else context.ellipse(left + width / 2, top + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      } else {
        context.moveTo(points[0].x, points[0].y);
        for (const point of points.slice(1)) context.lineTo(point.x, point.y);
        if (
          livePoint
          && ["triangle", "line", "quadratic", "bezier", "path", "strokePath"].includes(visualTool())
        ) context.lineTo(livePoint.x, livePoint.y);
        if (visualTool() === "path" && points.length >= 2) {
          context.lineTo(points[0].x, points[0].y);
        }
      }
      context.stroke();
      context.setLineDash([]);
      for (const point of points) drawHandle(point, "#7fb4ca");
    }

    const activePathNodes = [
      ...pathNodes(),
      ...(pendingPathNode ? [pendingPathNode] : []),
    ];
    if (
      ["path", "strokePath"].includes(visualTool())
      && activePathNodes.length > 0
    ) {
      context.strokeStyle = "#33d6ff";
      context.lineWidth = screenUnit;
      context.setLineDash([2 * screenUnit, 2 * screenUnit]);
      context.beginPath();
      context.moveTo(activePathNodes[0].point.x, activePathNodes[0].point.y);
      for (let index = 1; index < activePathNodes.length; index += 1) {
        const previous = activePathNodes[index - 1];
        const current = activePathNodes[index];
        if (previous.outgoing || current.incoming) {
          const control1 = previous.outgoing || previous.point;
          const control2 = current.incoming || current.point;
          context.bezierCurveTo(
            control1.x,
            control1.y,
            control2.x,
            control2.y,
            current.point.x,
            current.point.y,
          );
        } else {
          context.lineTo(current.point.x, current.point.y);
        }
      }
      if (!pendingPathNode && livePoint) context.lineTo(livePoint.x, livePoint.y);
      if (visualTool() === "path" && activePathNodes.length >= 2) {
        context.lineTo(activePathNodes[0].point.x, activePathNodes[0].point.y);
      }
      context.stroke();
      context.setLineDash([]);

      for (const node of activePathNodes) {
        if (node.incoming || node.outgoing) {
          context.strokeStyle = "#e6c384";
          context.beginPath();
          if (node.incoming) {
            context.moveTo(node.incoming.x, node.incoming.y);
            context.lineTo(node.point.x, node.point.y);
          }
          if (node.outgoing) {
            context.moveTo(node.point.x, node.point.y);
            context.lineTo(node.outgoing.x, node.outgoing.y);
          }
          context.stroke();
        }
        const handles = [
          ...(node.incoming ? [{ point: node.incoming, color: "#33d6ff" }] : []),
          { point: node.point, color: "#ff5d8f" },
          ...(node.outgoing ? [{ point: node.outgoing, color: "#33d6ff" }] : []),
        ];
        for (const handle of handles) {
          drawHandle(handle.point, handle.color);
        }
      }
    }

    // Draw selected-object handles last so they remain visible above every
    // artwork layer and every other visual-editor guide.
    if (markerCommand) {
      const markerPoints = commandPoints(markerCommand);
      const roles = commandPointRoles(markerCommand);
      markerPoints.forEach((point, index) => {
        const selectedPoint = visualTool() === "edit" && selectedEditPointIndex() === index;
        drawHandle(
          point,
          selectedPoint
            ? "#e6c384"
            : roles[index] === "control"
              ? "#33d6ff"
              : "#ff5d8f",
          selectedPoint,
        );
      });
    }
    context.restore();
  };

  const renderVisualOverlay = () => {
    if (!previewOverlay || !preview || !previewStage) return;
    const context = previewOverlay.getContext("2d");
    if (!context) return;
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const stageBounds = previewStage.getBoundingClientRect();
    const canvasBounds = preview.getBoundingClientRect();
    const contentWidth = Math.max(1, preview.clientWidth - preview.clientLeft * 2);
    const contentHeight = Math.max(1, preview.clientHeight - preview.clientTop * 2);
    const scaleX = contentWidth / Math.max(1, preview.width);
    const scaleY = contentHeight / Math.max(1, preview.height);
    const offsetX = canvasBounds.left - stageBounds.left + preview.clientLeft;
    const offsetY = canvasBounds.top - stageBounds.top + preview.clientTop;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, previewOverlay.width, previewOverlay.height);
    context.setTransform(
      scaleX * pixelRatio,
      0,
      0,
      scaleY * pixelRatio,
      offsetX * pixelRatio,
      offsetY * pixelRatio,
    );
    drawVisualOverlay(context);
  };

  const renderPreview = () => {
    if (!preview) return;
    const validation = parsed();
    if (validation.width > 0 && validation.height > 0) {
      const canvasWidth = Math.max(1, Math.round(validation.width));
      const canvasHeight = Math.max(1, Math.round(validation.height));
      if (preview.width !== canvasWidth) preview.width = canvasWidth;
      if (preview.height !== canvasHeight) preview.height = canvasHeight;
    }
    const context = preview.getContext("2d");
    if (!context) return;
    renderPixelArtToCanvas(
      context,
      paintSettings.previewSource?.(composedSource()) ?? composedSource(),
      previewVariables(),
      { allowPartial: true },
    );
    fitPreview();
  };

  const fitPreview = () => {
    if (!preview || !previewOverlay || !previewStack || !previewStage) return;
    const artWidth = Math.max(1, parsed().width);
    const artHeight = Math.max(1, parsed().height);
    const availableWidth = Math.max(1, previewStage.clientWidth - 32);
    const availableHeight = Math.max(1, previewStage.clientHeight - 32);
    const availableScale = Math.max(0.05, Math.min(
      availableWidth / artWidth,
      availableHeight / artHeight,
    ));
    const displayScale = availableScale * previewZoom();
    const displayWidth = Math.max(1, Math.floor(artWidth * displayScale));
    const displayHeight = Math.max(1, Math.floor(artHeight * displayScale));
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    setPreviewDisplayScale(displayScale);
    previewStack.style.width = `${displayWidth}px`;
    previewStack.style.height = `${displayHeight}px`;
    previewStack.style.transform = `translate(calc(-50% + ${previewPan().x}px), calc(-50% + ${previewPan().y}px))`;
    const overlayWidth = Math.max(1, Math.round(previewStage.clientWidth * pixelRatio));
    const overlayHeight = Math.max(1, Math.round(previewStage.clientHeight * pixelRatio));
    if (previewOverlay.width !== overlayWidth) previewOverlay.width = overlayWidth;
    if (previewOverlay.height !== overlayHeight) previewOverlay.height = overlayHeight;
    renderVisualOverlay();
  };

  const resetPreviewFit = () => {
    setPreviewZoom(1);
    setPreviewPan({ x: 0, y: 0 });
  };

  const zoomPreview = (factor: number) => {
    setPreviewZoom((current) => Math.max(0.25, Math.min(8, current * factor)));
  };

  const canvasPoint = (
    event: PointerEvent,
    canvas: HTMLCanvasElement,
    boundsMode: "reject" | "clamp" | "free" = "reject",
    snapToPixel = true,
  ): CanvasPoint | null => {
    const bounds = canvas.getBoundingClientRect();
    const contentX = event.clientX - bounds.left - canvas.clientLeft;
    const contentY = event.clientY - bounds.top - canvas.clientTop;
    const contentWidth = Math.max(1, canvas.clientWidth - canvas.clientLeft * 2);
    const contentHeight = Math.max(1, canvas.clientHeight - canvas.clientTop * 2);
    const outside = (
      contentX < 0
      || contentY < 0
      || contentX >= contentWidth
      || contentY >= contentHeight
    );
    if (outside && boundsMode === "reject") return null;
    const rawX = contentX / contentWidth * canvas.width;
    const rawY = contentY / contentHeight * canvas.height;
    const x = boundsMode === "clamp"
      ? Math.max(0, Math.min(canvas.width, rawX))
      : rawX;
    const y = boundsMode === "clamp"
      ? Math.max(0, Math.min(canvas.height, rawY))
      : rawY;
    return snapToPixel
      ? { x: Math.floor(x), y: Math.floor(y) }
      : { x, y };
  };

  const clampCanvasPoint = (point: CanvasPoint): CanvasPoint => ({
    x: Math.max(0, Math.min(preview.width, point.x)),
    y: Math.max(0, Math.min(preview.height, point.y)),
  });

  const updatePreviewCoordinate = (event: PointerEvent) => {
    setPreviewCoordinate(canvasPoint(event, preview, "free"));
  };

  const formatVisualNumber = (value: number) => {
    const rounded = Math.round(value);
    return Object.is(rounded, -0) ? "0" : String(rounded);
  };

  const insertVisualCommand = (command: string) => {
    setVisualToolMessage(null);
    setVisualPoints([]);
    setPathNodes([]);
    pendingPathNode = null;
    pathNodePointerId = null;
    setDragStart(null);
    if (!codeEditor) {
      setSource((current) => `${current}${current.endsWith("\n") || !current ? "" : "\n"}${command}`);
      return;
    }
    const selectedLine = codeEditor.state.doc.lineAt(codeEditor.state.selection.main.head);
    const insertAt = selectedLine.to;
    const insertion = `${selectedLine.length > 0 ? "\n" : ""}${command}`;
    const anchor = insertAt + insertion.length;
    applyingMoveShift = true;
    codeEditor.dispatch({
      changes: { from: insertAt, to: insertAt, insert: insertion },
      selection: { anchor },
      scrollIntoView: true,
    });
    applyingMoveShift = false;
    setSelectedEditorLine(codeEditor.state.doc.lineAt(anchor).number);
    codeEditor.focus();
  };

  const replaceSelectedEditorLine = (lineText: string) => {
    if (!codeEditor) return;
    const lineNumber = Math.min(selectedEditorLine(), codeEditor.state.doc.lines);
    const line = codeEditor.state.doc.line(lineNumber);
    applyingMoveShift = true;
    codeEditor.dispatch({
      changes: { from: line.from, to: line.to, insert: lineText },
      selection: { anchor: line.from + lineText.length },
    });
    applyingMoveShift = false;
  };

  const selectedUsesStrokeWidth = createMemo(() => {
    const command = selectedVisualObject()?.command;
    return Boolean(
      command
      && ["line", "quadratic", "bezier", "strokePath"].includes(command.type),
    );
  });
  const selectedPathPointRole = createMemo(() => {
    const selection = selectedVisualObject();
    const pointIndex = selectedEditPointIndex();
    if (
      !selection
      || pointIndex === null
      || (selection.command.type !== "path" && selection.command.type !== "strokePath")
    ) return null;
    return commandPointRoles(selection.command)[pointIndex] || null;
  });

  const updateSelectedCommandProperty = (key: string, value: number) => {
    const selection = selectedVisualObject();
    if (!selection) return;
    const positiveSize = ["width", "height", "radius", "radiusX", "radiusY"].includes(key);
    const nextCommand = {
      ...selection.command,
      [key]: key === "alpha"
        ? Math.max(0, Math.min(1, value))
        : positiveSize
          ? Math.max(1, Math.round(value))
          : Math.round(value),
    } as PixelArtCommand;
    replaceSelectedEditorLine(serializeVisualCommand(nextCommand, selection.lineText));
  };

  const updateSelectedCommandPaint = (paint: string) => {
    const selection = selectedVisualObject();
    const nextPaint = paint.trim();
    if (!selection || !nextPaint) return;
    replaceSelectedEditorLine(
      serializeVisualCommand(selection.command, selection.lineText, nextPaint),
    );
  };

  const removeSelectedPathNode = () => {
    const selection = selectedVisualObject();
    const selectedPoint = selectedEditPointIndex();
    if (
      !selection
      || selectedPoint === null
      || (selection.command.type !== "path" && selection.command.type !== "strokePath")
    ) return;
    const roles = commandPointRoles(selection.command);
    if (roles[selectedPoint] !== "endpoint") {
      setVisualToolMessage("Select a pink endpoint to remove a path node.");
      return;
    }

    let pointIndex = 0;
    let segmentToRemove = -1;
    for (let index = 0; index < selection.command.segments.length; index += 1) {
      const segment = selection.command.segments[index];
      if (segment.type === "M" || segment.type === "L") {
        if (pointIndex === selectedPoint) segmentToRemove = index;
        pointIndex += 1;
      } else if (segment.type === "Q") {
        pointIndex += 1;
        if (pointIndex === selectedPoint) segmentToRemove = index;
        pointIndex += 1;
      } else if (segment.type === "C") {
        pointIndex += 2;
        if (pointIndex === selectedPoint) segmentToRemove = index;
        pointIndex += 1;
      }
    }
    if (segmentToRemove < 0) return;

    const endpointCount = selection.command.segments.filter((segment) =>
      segment.type !== "Z"
    ).length;
    const minimum = selection.command.type === "path" ? 3 : 2;
    if (endpointCount <= minimum) {
      setVisualToolMessage(
        `${selection.command.type === "path" ? "A filled path" : "A stroked path"} ` +
        `must keep at least ${minimum} nodes.`,
      );
      return;
    }

    let segments = selection.command.segments.filter((_, index) => index !== segmentToRemove);
    if (segmentToRemove === 0) {
      const nextIndex = segments.findIndex((segment) => segment.type !== "Z");
      if (nextIndex >= 0) {
        const next = segments[nextIndex];
        if (next.type !== "Z") {
          segments = segments.map((segment, index) =>
            index === nextIndex
              ? { type: "M" as const, x: next.x, y: next.y }
              : segment
          );
        }
      }
    }
    const nextCommand = { ...selection.command, segments } as PixelArtCommand;
    replaceSelectedEditorLine(
      serializeVisualCommand(nextCommand, selection.lineText),
    );
    setSelectedEditPointIndex(null);
    setVisualToolMessage(null);
  };

  const finishPointTool = (points: CanvasPoint[]) => {
    const width = Math.max(1, Math.round(visualStrokeWidth()));
    const paint = visualPaint().trim() || "#7e9cd8";
    const alpha = Math.max(0, Math.min(1, visualAlpha()));
    if (visualTool() === "line" && points.length === 2) {
      insertVisualCommand(visualCutMode()
        ? `cut line ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ${width}`
        : `line ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ${width} ${paint} ${alpha}`);
    } else if (visualTool() === "triangle" && points.length === 3) {
      insertVisualCommand(visualCutMode()
        ? `cut triangle ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ` +
          `${points[2].x} ${points[2].y}`
        : `triangle ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ` +
          `${points[2].x} ${points[2].y} ${paint} ${alpha}`);
    } else if (visualTool() === "quadratic" && points.length === 3) {
      insertVisualCommand(visualCutMode()
        ? `cut quadratic ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ` +
          `${points[2].x} ${points[2].y} ${width}`
        : `quadratic ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ` +
          `${points[2].x} ${points[2].y} ${width} ${paint} ${alpha}`);
    } else if (visualTool() === "bezier" && points.length === 4) {
      insertVisualCommand(visualCutMode()
        ? `cut bezier ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ` +
          `${points[2].x} ${points[2].y} ${points[3].x} ${points[3].y} ${width}`
        : `bezier ${points[0].x} ${points[0].y} ${points[1].x} ${points[1].y} ` +
          `${points[2].x} ${points[2].y} ${points[3].x} ${points[3].y} ${width} ${paint} ${alpha}`);
    }
  };

  const finishPathTool = (forceClose = false) => {
    const nodes = pathNodes();
    const tool = visualTool();
    const required = tool === "path" ? 3 : 2;
    if (!["path", "strokePath"].includes(tool) || nodes.length < required) {
      setVisualToolMessage(
        tool === "path"
          ? "A filled path needs at least three points."
          : "A stroked path needs at least two points.",
      );
      return;
    }
    const segments: string[] = [
      `M ${nodes[0].point.x} ${nodes[0].point.y}`,
    ];
    for (let index = 1; index < nodes.length; index += 1) {
      const previous = nodes[index - 1];
      const current = nodes[index];
      if (previous.outgoing || current.incoming) {
        const control1 = previous.outgoing || previous.point;
        const control2 = current.incoming || current.point;
        segments.push(
          `C ${control1.x} ${control1.y} ${control2.x} ${control2.y} ` +
          `${current.point.x} ${current.point.y}`,
        );
      } else {
        segments.push(`L ${current.point.x} ${current.point.y}`);
      }
    }
    const pathSource = segments.join(" ");
    const closeOperation = tool === "path" || forceClose ? " Z" : "";
    const width = Math.max(1, Math.round(visualStrokeWidth()));
    const paint = visualPaint().trim() || "#7e9cd8";
    const alpha = Math.max(0, Math.min(1, visualAlpha()));
    if (tool === "path") {
      insertVisualCommand(
        visualCutMode()
          ? `cut path ${pathSource}${closeOperation}`
          : `path ${paint} ${alpha} ${pathSource}${closeOperation}`,
      );
    } else {
      insertVisualCommand(
        visualCutMode()
          ? `cut strokePath ${width} ${pathSource}${closeOperation}`
          : `strokePath ${width} ${paint} ${alpha} ${pathSource}${closeOperation}`,
      );
    }
  };

  const rotatePair = (x: number, y: number, center: CanvasPoint, degrees: number) => {
    const radians = degrees * Math.PI / 180;
    const offsetX = x - center.x;
    const offsetY = y - center.y;
    return {
      x: center.x + offsetX * Math.cos(radians) - offsetY * Math.sin(radians),
      y: center.y + offsetX * Math.sin(radians) + offsetY * Math.cos(radians),
    };
  };

  const rotatedVisualLine = (
    baselineLine: string,
    center: CanvasPoint,
    degrees: number,
  ) => {
    const tokens = baselineLine.trim().split(/\s+/);
    const operation = tokens[0]?.toLowerCase();
    const rotateTokenPairs = (indices: Array<[number, number]>) => {
      for (const [xIndex, yIndex] of indices) {
        const x = Number(tokens[xIndex]);
        const y = Number(tokens[yIndex]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        const rotated = rotatePair(x, y, center, degrees);
        tokens[xIndex] = formatVisualNumber(rotated.x);
        tokens[yIndex] = formatVisualNumber(rotated.y);
      }
      return true;
    };
    if (operation === "rect" || operation === "ellipse") {
      const alphaIndex = 6;
      const rotationIndex = 7;
      if (!tokens[alphaIndex]) tokens[alphaIndex] = "1";
      const baselineRotation = Number(tokens[rotationIndex] || 0);
      if (!Number.isFinite(baselineRotation)) return null;
      tokens[rotationIndex] = formatVisualNumber(baselineRotation + degrees);
      return tokens.join(" ");
    }
    const pairs: Record<string, Array<[number, number]>> = {
      line: [[1, 2], [3, 4]],
      quadratic: [[1, 2], [3, 4], [5, 6]],
      bezier: [[1, 2], [3, 4], [5, 6], [7, 8]],
      triangle: [[1, 2], [3, 4], [5, 6]],
    };
    if (!pairs[operation] || !rotateTokenPairs(pairs[operation])) return null;
    return tokens.join(" ");
  };

  const handlePreviewPointerDown = (
    event: PointerEvent & { currentTarget: HTMLDivElement },
  ) => {
    event.currentTarget.focus({ preventScroll: true });
    if (previewPanning()) {
      previewPanDragState = {
        startClientX: event.clientX,
        startClientY: event.clientY,
        initialPan: previewPan(),
        pointerId: event.pointerId,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const freePoint = canvasPoint(
      event,
      preview,
      "free",
      visualTool() !== "edit",
    );
    if (!freePoint) return;
    if (moveMode()) {
      moveDragState = {
        start: freePoint,
        initialOffset: moveOffset(),
        pointerId: event.pointerId,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (visualTool() === "edit") {
      const selection = selectedVisualObject();
      if (!selection) {
        setVisualToolMessage("Place the code cursor on a drawable object before editing.");
        return;
      }
      const handles = supportsEditablePoints(selection.command)
        ? commandPoints(selection.command)
        : [];
      const threshold = 6 / Math.max(0.05, previewDisplayScale());
      let nearestIndex = -1;
      let nearestDistance = Number.POSITIVE_INFINITY;
      handles.forEach((handle, index) => {
        const distance = Math.hypot(handle.x - freePoint.x, handle.y - freePoint.y);
        if (distance <= threshold && distance < nearestDistance) {
          nearestIndex = index;
          nearestDistance = distance;
        }
      });
      if (nearestIndex < 0) {
        setSelectedEditPointIndex(null);
        setVisualToolMessage(
          handles.length > 0
            ? "Drag one of the highlighted edit handles."
            : "Edit this object's numeric properties in the toolbar.",
        );
        return;
      }
      setSelectedEditPointIndex(nearestIndex);
      editHandleDrag = { pointIndex: nearestIndex, pointerId: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    setVisualToolMessage(null);
    if (visualTool() === "rect" || visualTool() === "circle" || visualTool() === "ellipse") {
      const point = clampCanvasPoint(freePoint);
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragStart(point);
      setVisualPoints([point, point]);
      return;
    }
    if (visualTool() === "path" || visualTool() === "strokePath") {
      const point = clampCanvasPoint(freePoint);
      pendingPathNode = { point };
      pathNodePointerId = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (["triangle", "line", "quadratic", "bezier"].includes(visualTool())) {
      const nextIndex = visualPoints().length;
      const isControlPoint = (
        visualTool() === "quadratic" && nextIndex === 1
      ) || (
        visualTool() === "bezier" && (nextIndex === 1 || nextIndex === 2)
      );
      const point = isControlPoint ? freePoint : clampCanvasPoint(freePoint);
      const requiredPoints = visualTool() === "line"
        ? 2
        : visualTool() === "triangle" || visualTool() === "quadratic"
          ? 3
          : 4;
      const nextPoints = [...visualPoints(), point];
      setVisualPoints(nextPoints);
      if (nextPoints.length === requiredPoints) finishPointTool(nextPoints);
      return;
    }
    if (visualTool() === "rotate") {
      const selection = selectedVisualObject();
      const center = selection && commandCenter(selection.command);
      if (!selection || !center) {
        setVisualToolMessage("Place the code cursor on a drawable object before rotating.");
        return;
      }
      if (!["rect", "ellipse", "line", "quadratic", "bezier", "triangle"].includes(selection.command.type)) {
        setVisualToolMessage("Rotation currently supports rectangles, ellipses, lines, triangles, and curve commands.");
        return;
      }
      rotationState = {
        center,
        startAngle: Math.atan2(freePoint.y - center.y, freePoint.x - center.x),
        baselineLine: selection.lineText,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const handlePreviewPointerMove = (
    event: PointerEvent & { currentTarget: HTMLDivElement },
  ) => {
    if (previewPanDragState) {
      setPreviewPan({
        x: Math.round(
          previewPanDragState.initialPan.x
          + event.clientX
          - previewPanDragState.startClientX,
        ),
        y: Math.round(
          previewPanDragState.initialPan.y
          + event.clientY
          - previewPanDragState.startClientY,
        ),
      });
      return;
    }
    updatePreviewCoordinate(event);
    const point = canvasPoint(
      event,
      preview,
      "free",
      !editHandleDrag,
    );
    if (point && pendingPathNode && pathNodePointerId === event.pointerId) {
      const deltaX = point.x - pendingPathNode.point.x;
      const deltaY = point.y - pendingPathNode.point.y;
      if (Math.hypot(deltaX, deltaY) >= 1) {
        pendingPathNode = {
          point: pendingPathNode.point,
          outgoing: point,
          incoming: {
            x: pendingPathNode.point.x - deltaX,
            y: pendingPathNode.point.y - deltaY,
          },
        };
        renderPreview();
      }
      return;
    }
    if (point && editHandleDrag) {
      const selection = selectedVisualObject();
      if (selection) {
        const role = commandPointRoles(selection.command)[editHandleDrag.pointIndex];
        const nextPoint = role === "control" ? point : clampCanvasPoint(point);
        const nextCommand = commandWithPoint(
          selection.command,
          editHandleDrag.pointIndex,
          nextPoint,
          { breakMirroredPathHandles: event.altKey },
        );
        if (nextCommand) {
          replaceSelectedEditorLine(
            serializeVisualCommand(nextCommand, selection.lineText),
          );
        }
      }
      return;
    }
    if (point && moveDragState) {
      applyMoveSelectionOffset({
        x: moveDragState.initialOffset.x + point.x - moveDragState.start.x,
        y: moveDragState.initialOffset.y + point.y - moveDragState.start.y,
      });
      return;
    }
    const start = dragStart();
    if (point && start && ["rect", "circle", "ellipse"].includes(visualTool())) {
      setVisualPoints([start, clampCanvasPoint(point)]);
    }
    if (point && rotationState) {
      const angle = Math.atan2(
        point.y - rotationState.center.y,
        point.x - rotationState.center.x,
      );
      const degrees = (angle - rotationState.startAngle) * 180 / Math.PI;
      const nextLine = rotatedVisualLine(
        rotationState.baselineLine,
        rotationState.center,
        degrees,
      );
      if (nextLine) replaceSelectedEditorLine(nextLine);
      else setVisualToolMessage("Rotation requires literal numeric coordinates on the selected line.");
    }
  };

  const handlePreviewPointerUp = (
    event: PointerEvent & { currentTarget: HTMLDivElement },
  ) => {
    if (editHandleDrag) {
      editHandleDrag = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (previewPanDragState) {
      previewPanDragState = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (moveDragState) {
      moveDragState = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (pendingPathNode && pathNodePointerId === event.pointerId) {
      setPathNodes((current) => [...current, pendingPathNode!]);
      pendingPathNode = null;
      pathNodePointerId = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (rotationState) {
      rotationState = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      codeEditor?.focus();
      return;
    }
    const start = dragStart();
    const endPoint = canvasPoint(event, preview, "free");
    const end = endPoint && clampCanvasPoint(endPoint);
    if (!start || !end) return;
    const left = Math.min(start.x, end.x);
    const top = Math.min(start.y, end.y);
    const width = Math.abs(end.x - start.x);
    const height = Math.abs(end.y - start.y);
    const radius = Math.round(Math.hypot(end.x - start.x, end.y - start.y));
    if ((visualTool() === "circle" && radius > 0) || (width > 0 && height > 0)) {
      const paint = visualPaint().trim() || "#7e9cd8";
      const alpha = Math.max(0, Math.min(1, visualAlpha()));
      if (visualTool() === "rect") {
        insertVisualCommand(visualCutMode()
          ? `cut rect ${left} ${top} ${width} ${height} 0`
          : `rect ${left} ${top} ${width} ${height} ${paint} ${alpha} 0`);
      } else if (visualTool() === "circle") {
        insertVisualCommand(visualCutMode()
          ? `cut circle ${start.x} ${start.y} ${formatVisualNumber(radius)}`
          : `circle ${start.x} ${start.y} ${formatVisualNumber(radius)} ${paint} ${alpha}`);
      } else if (visualTool() === "ellipse") {
        const radiusX = Math.max(1, Math.round(width / 2));
        const radiusY = Math.max(1, Math.round(height / 2));
        const centerX = Math.round(left + width / 2);
        const centerY = Math.round(top + height / 2);
        insertVisualCommand(visualCutMode()
          ? `cut ellipse ${centerX} ${centerY} ${radiusX} ${radiusY} 0`
          : `ellipse ${centerX} ${centerY} ${radiusX} ${radiusY} ${paint} ${alpha} 0`);
      }
    } else {
      setVisualPoints([]);
      setDragStart(null);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const replaceEditorSource = (nextSource: string) => {
    if (!codeEditor) {
      setSource(nextSource);
      return;
    }
    applyingMoveShift = true;
    codeEditor.dispatch({
      changes: { from: 0, to: codeEditor.state.doc.length, insert: nextSource },
    });
    if (moveMode() && moveSelectedLines.length > 0) {
      const firstLine = codeEditor.state.doc.line(
        Math.min(moveSelectedLines[0], codeEditor.state.doc.lines),
      );
      const lastLine = codeEditor.state.doc.line(
        Math.min(moveSelectedLines[moveSelectedLines.length - 1], codeEditor.state.doc.lines),
      );
      codeEditor.dispatch({
        selection: {
          anchor: firstLine.from,
          head: lastLine.to,
        },
      });
    }
    applyingMoveShift = false;
  };

  const beginMoveMode = () => {
    if (!codeEditor) return;
    const selectedLines = new Set<number>();
    const selectionRanges = pendingMoveSelection ?? codeEditor.state.selection.ranges;
    pendingMoveSelection = null;
    for (const range of selectionRanges) {
      const firstLine = codeEditor.state.doc.lineAt(range.from).number;
      const inclusiveTo = range.to > range.from ? range.to - 1 : range.to;
      const lastLine = codeEditor.state.doc.lineAt(Math.max(range.from, inclusiveTo)).number;
      for (let lineNumber = firstLine; lineNumber <= lastLine; lineNumber += 1) {
        const lineText = codeEditor.state.doc.line(lineNumber).text;
        if (!lineText.trim() || /^\s*\/\//.test(lineText)) continue;
        selectedLines.add(lineNumber);
      }
    }
    moveSelectedLines = Array.from(selectedLines).sort((left, right) => left - right);
    if (moveSelectedLines.length === 0) {
      setVisualToolMessage("Select at least one active PixelScript row to move.");
      return;
    }
    moveBaselineSource = source();
    setMoveOffset({ x: 0, y: 0 });
    setMoveSelectionCount(moveSelectedLines.length);
    setVisualToolMessage(null);
    setMoveMode(true);
  };

  const finishMoveMode = () => {
    setMoveMode(false);
    if (moveDragState && previewStage?.hasPointerCapture(moveDragState.pointerId)) {
      previewStage.releasePointerCapture(moveDragState.pointerId);
    }
    moveDragState = null;
    moveBaselineSource = "";
    moveSelectedLines = [];
    setMoveSelectionCount(0);
    codeEditor?.focus();
  };

  const cancelMoveMode = () => {
    replaceEditorSource(moveBaselineSource);
    setMoveOffset({ x: 0, y: 0 });
    setMoveMode(false);
    if (moveDragState && previewStage?.hasPointerCapture(moveDragState.pointerId)) {
      previewStage.releasePointerCapture(moveDragState.pointerId);
    }
    moveDragState = null;
    moveBaselineSource = "";
    moveSelectedLines = [];
    setMoveSelectionCount(0);
    codeEditor?.focus();
  };

  const applyMoveSelectionOffset = (next: CanvasPoint) => {
    const integerOffset = {
      x: Math.round(next.x),
      y: Math.round(next.y),
    };
    if (
      integerOffset.x === moveOffset().x
      && integerOffset.y === moveOffset().y
    ) return;
    const selected = new Set(moveSelectedLines);
    const shifted = moveBaselineSource
      .split(/\r?\n/)
      .map((line, index) => {
        if (!selected.has(index + 1) || !line.trim() || /^\s*\/\//.test(line)) return line;
        return shiftPixelArtSource(line, integerOffset.x, integerOffset.y);
      })
      .join("\n");
    replaceEditorSource(shifted);
    setMoveOffset(integerOffset);
  };

  const shiftSelection = (deltaX: number, deltaY: number) => {
    const current = moveOffset();
    applyMoveSelectionOffset({
      x: current.x + deltaX,
      y: current.y + deltaY,
    });
  };

  const handleMoveModeKeyDown = (event: KeyboardEvent) => {
    const target = event.target;
    const typingTarget = target instanceof HTMLElement && (
      target.isContentEditable
      || Boolean(target.closest("input, textarea, select, button, .cm-editor"))
    );
    if (
      event.code === "Space"
      && !event.altKey
      && !event.ctrlKey
      && !event.metaKey
      && !typingTarget
    ) {
      event.preventDefault();
      setSpacePanActive(true);
      return;
    }
    if (!moveMode()) {
      const pathKeyboardActive = ["path", "strokePath"].includes(visualTool())
        && pathNodes().length > 0
        && (
          event.target === preview
          || event.target === previewStage
          || document.activeElement === preview
          || document.activeElement === previewStage
        );
      if (
        pathKeyboardActive
        && (event.key === "Backspace" || event.key === "Delete")
      ) {
        event.preventDefault();
        event.stopPropagation();
        setPathNodes((current) => current.slice(0, -1));
        return;
      }
      if (
        event.key === "Enter"
        && pathKeyboardActive
      ) {
        event.preventDefault();
        event.stopPropagation();
        finishPathTool(event.shiftKey);
        return;
      }
      if (
        event.key === "Escape"
        && (
          visualPoints().length > 0
          || pathNodes().length > 0
          || pendingPathNode
          || dragStart()
          || rotationState
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
        rotationState = null;
        setDragStart(null);
        setVisualPoints([]);
        setPathNodes([]);
        pendingPathNode = null;
        pathNodePointerId = null;
        setVisualToolMessage(null);
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const movement: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelMoveMode();
      return;
    }
    const delta = movement[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    shiftSelection(delta[0], delta[1]);
  };
  const handlePanShortcutKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") setSpacePanActive(false);
  };
  const clearPanShortcut = () => setSpacePanActive(false);

  onMount(async () => {
    window.addEventListener("keydown", handleMoveModeKeyDown, true);
    window.addEventListener("keyup", handlePanShortcutKeyUp, true);
    window.addEventListener("blur", clearPanShortcut);
    setVimEnabled(localStorage.getItem("dotwright-pixelscript-vim") === "true");
    renderPreview();
    previewObserver = new ResizeObserver(fitPreview);
    previewObserver.observe(previewStage);
    const [
      { basicSetup },
      { Compartment: CodeMirrorCompartment },
      { EditorView: CodeMirrorView, keymap },
      { StreamLanguage, HighlightStyle, syntaxHighlighting },
      { autocompletion, snippetCompletion },
      { linter, lintGutter, forceLinting },
      { tags },
      { toggleLineComment },
      { vim, Vim },
    ] = await Promise.all([
      import("codemirror"),
      import("@codemirror/state"),
      import("@codemirror/view"),
      import("@codemirror/language"),
      import("@codemirror/autocomplete"),
      import("@codemirror/lint"),
      import("@lezer/highlight"),
      import("@codemirror/commands"),
      import("@replit/codemirror-vim"),
    ]);
    if (editorDisposed) return;

    const commands = new Set([
      "pixels",
      "canvas",
      "color",
      "number",
      "rect",
      "circle",
      "ellipse",
      "triangle",
      "path",
      "strokepath",
      "line",
      "quadratic",
      "bezier",
      "cut",
      "lineargradient",
      "radialgradient",
      "effect",
      "endeffect",
    ]);
    const pixelScriptLanguage = StreamLanguage.define<{ firstToken: boolean }>({
      startState: () => ({ firstToken: true }),
      token(stream, state) {
        if (stream.sol()) state.firstToken = true;
        if (stream.eatSpace()) return null;
        if (stream.match("//")) {
          stream.skipToEnd();
          return "comment";
        }
        if (state.firstToken) {
          state.firstToken = false;
          const match = stream.match(/^[a-zA-Z_][a-zA-Z0-9_-]*/);
          const token = match && typeof match !== "boolean" ? match[0] : stream.next();
          return token && commands.has(token.toLowerCase()) ? "keyword" : "invalid";
        }
        if (stream.match(/^\$[a-zA-Z_][a-zA-Z0-9_-]*/)) return "variableName";
        if (stream.match(/^#[0-9a-fA-F]{6}/)) return "atom";
        if (stream.match(/^(?:\d+\.?\d*|\.\d+)/)) return "number";
        stream.next();
        return null;
      },
      tokenTable: {
        invalid: tags.invalid,
      },
    });
    vimCompartment = new CodeMirrorCompartment();

    const pixelScriptCompletions = (context: {
      matchBefore: (expression: RegExp) => { from: number; to: number; text: string } | null;
      explicit: boolean;
      state: { doc: { toString: () => string } };
    }) => {
      const word = context.matchBefore(/[\w$-]*/);
      if (!word || (!word.text && !context.explicit)) return null;
      const localColors = Array.from(
        context.state.doc.toString().matchAll(/^\s*color\s+([a-zA-Z_][a-zA-Z0-9_-]*)/gm),
        (match) => ({ label: match[1], type: "constant", detail: "Local color" }),
      );
      const localNumbers = Array.from(
        context.state.doc.toString().matchAll(/^\s*number\s+([a-zA-Z_][a-zA-Z0-9_-]*)/gm),
        (match) => ({ label: `$${match[1]}`, type: "variable", detail: "Local number" }),
      );
      const localGradients = Array.from(
        context.state.doc.toString().matchAll(/^\s*(?:linearGradient|radialGradient)\s+([a-zA-Z_][a-zA-Z0-9_-]*)/gim),
        (match) => ({ label: match[1], type: "constant", detail: "Local gradient" }),
      );
      const hostVariables = (props.variableSuggestions || [])
        .filter((variable) => variable.name.trim())
        .map((variable) => ({
          label: `$${variable.name.trim()}`,
          type: "variable",
          detail: variable.description || (variable.kind === "number" ? "Host number" : "Host color"),
        }));
      if (word.text.startsWith("$")) {
        return {
          from: word.from,
          options: [...localNumbers, ...hostVariables],
          validFor: /^\$[\w-]*$/,
        };
      }
      return {
        from: word.from,
        options: [
          snippetCompletion("color ${name} ${value}", { label: "color", type: "keyword", detail: "Define a color alias" }),
          snippetCompletion("pixels 0 0 1 1 ${color} 1:1", { label: "pixels", type: "keyword", detail: "Palette-indexed pixel layer (use Pixel paint to edit)" }),
          snippetCompletion("number ${name} ${value}", { label: "number", type: "keyword", detail: "Define a numeric value" }),
          snippetCompletion("linearGradient ${name} ${startX} ${startY} ${endX} ${endY} ${startColor} 0 ${endColor} 1", { label: "linearGradient", type: "keyword", detail: "Define a linear gradient" }),
          snippetCompletion("radialGradient ${name} ${innerX} ${innerY} ${innerRadius} ${outerX} ${outerY} ${outerRadius} ${innerColor} 0 ${outerColor} 1", { label: "radialGradient", type: "keyword", detail: "Define a radial gradient" }),
          snippetCompletion("effect blur ${amount}\n${shapes}\nendEffect", { label: "effect blur", type: "keyword", detail: "Blur a group of shapes together" }),
          snippetCompletion("rect ${x} ${y} ${width} ${height} ${color}", { label: "rect", type: "keyword", detail: "Rectangle" }),
          snippetCompletion("circle ${x} ${y} ${radius} ${color}", { label: "circle", type: "keyword", detail: "Circle" }),
          snippetCompletion("ellipse ${x} ${y} ${radiusX} ${radiusY} ${color} ${alpha} ${rotation}", { label: "ellipse", type: "keyword", detail: "Rotatable ellipse" }),
          snippetCompletion("triangle ${x1} ${y1} ${x2} ${y2} ${x3} ${y3} ${color}", { label: "triangle", type: "keyword", detail: "Filled triangle" }),
          snippetCompletion("path ${paint} 1 M ${x} ${y} L ${x} ${y} Q ${controlX} ${controlY} ${x} ${y} C ${control1X} ${control1Y} ${control2X} ${control2Y} ${x} ${y} Z", { label: "path", type: "keyword", detail: "Complex filled path" }),
          snippetCompletion("strokePath ${width} ${paint} 1 M ${x} ${y} L ${x} ${y} Q ${controlX} ${controlY} ${x} ${y} C ${control1X} ${control1Y} ${control2X} ${control2Y} ${x} ${y}", { label: "strokePath", type: "keyword", detail: "Open multi-segment stroked path" }),
          snippetCompletion("line ${x1} ${y1} ${x2} ${y2} ${width} ${color}", { label: "line", type: "keyword", detail: "Line" }),
          snippetCompletion("quadratic ${x1} ${y1} ${controlX} ${controlY} ${x2} ${y2} ${width} ${color}", { label: "quadratic", type: "keyword", detail: "Quadratic curve with one control point" }),
          snippetCompletion("bezier ${x1} ${y1} ${control1X} ${control1Y} ${control2X} ${control2Y} ${x2} ${y2} ${width} ${color}", { label: "bezier", type: "keyword", detail: "Cubic Bézier curve with two control points" }),
          snippetCompletion("cut rect ${x} ${y} ${width} ${height} ${rotation}", { label: "cut rect", type: "keyword", detail: "Cut a rectangle from the previous shape" }),
          snippetCompletion("cut circle ${x} ${y} ${radius}", { label: "cut circle", type: "keyword", detail: "Cut a circle from the previous shape" }),
          snippetCompletion("cut ellipse ${x} ${y} ${radiusX} ${radiusY} ${rotation}", { label: "cut ellipse", type: "keyword", detail: "Cut an ellipse from the previous shape" }),
          snippetCompletion("cut triangle ${x1} ${y1} ${x2} ${y2} ${x3} ${y3}", { label: "cut triangle", type: "keyword", detail: "Cut a triangle from the previous shape" }),
          snippetCompletion("cut line ${x1} ${y1} ${x2} ${y2} ${width}", { label: "cut line", type: "keyword", detail: "Cut with a stroked line" }),
          snippetCompletion("cut quadratic ${x1} ${y1} ${controlX} ${controlY} ${x2} ${y2} ${width}", { label: "cut quadratic", type: "keyword", detail: "Cut with a quadratic curve" }),
          snippetCompletion("cut bezier ${x1} ${y1} ${control1X} ${control1Y} ${control2X} ${control2Y} ${x2} ${y2} ${width}", { label: "cut bezier", type: "keyword", detail: "Cut with a cubic Bézier curve" }),
          snippetCompletion("cut path M ${x} ${y} L ${x} ${y} Q ${controlX} ${controlY} ${x} ${y} C ${control1X} ${control1Y} ${control2X} ${control2Y} ${x} ${y} Z", { label: "cut path", type: "keyword", detail: "Cut with a filled SVG-style path" }),
          snippetCompletion("cut strokePath ${width} M ${x} ${y} L ${x} ${y} Q ${controlX} ${controlY} ${x} ${y} C ${control1X} ${control1Y} ${control2X} ${control2Y} ${x} ${y}", { label: "cut strokePath", type: "keyword", detail: "Cut with an open multi-segment stroke" }),
          ...localColors,
          ...localNumbers,
          ...localGradients,
          ...hostVariables,
        ],
        validFor: /^[\w$-]*$/,
      };
    };

    const pixelScriptLinter = linter((view) => {
      const editorSource = view.state.doc.toString();
      const hasCanvas = /^\s*canvas\s+/im.test(editorSource);
      const validation = parsePixelArt(
        pixelArtSourceWithCanvas(editorSource, dimensions().width, dimensions().height),
        previewVariables(),
      );
      return validation.errors.map((error) => {
        const lineError = error.match(/^Line (\d+):\s*(.*)$/);
        if (!lineError) {
          return {
            from: 0,
            to: Math.min(1, view.state.doc.length),
            severity: "error" as const,
            message: error,
          };
        }
        const parsedLine = Number(lineError[1]);
        const editorLine = Math.max(1, parsedLine - (hasCanvas ? 0 : 1));
        const line = view.state.doc.line(Math.min(editorLine, view.state.doc.lines));
        return {
          from: line.from,
          to: line.to,
          severity: "error" as const,
          message: lineError[2],
        };
      });
    }, { delay: 150 });

    const commentCommand = (view: EditorView) => toggleLineComment(view);
    toggleEditorComments = () => {
      if (!codeEditor) return;
      commentCommand(codeEditor);
      codeEditor.focus();
    };

    if (!pixelScriptVimCommandsRegistered) {
      Vim.defineAction("pixelScriptToggleComment", (cm) => {
        toggleLineComment(cm.cm6);
      });
      Vim.defineOperator("pixelScriptToggleComment", (cm, _args, _ranges, oldAnchor) => {
        toggleLineComment(cm.cm6);
        return oldAnchor;
      });
      Vim.mapCommand("gcc", "action", "pixelScriptToggleComment", {}, {});
      Vim.mapCommand("gc", "operator", "pixelScriptToggleComment", {}, {});
      pixelScriptVimCommandsRegistered = true;
    }

    codeEditor = new CodeMirrorView({
      doc: earlyPaint[0] ?? source(),
      parent: codeEditorHost,
      extensions: [
        vimCompartment.of(vimEnabled() ? vim() : []),
        keymap.of([{ key: "Mod-/", run: commentCommand }]),
        basicSetup,
        CodeMirrorView.lineWrapping,
        pixelScriptLanguage,
        pixelScriptLanguage.data.of({ commentTokens: { line: "//" } }),
        syntaxHighlighting(HighlightStyle.define([
          { tag: tags.keyword, color: "#e6c384", fontWeight: "600" },
          { tag: tags.comment, color: "#727169", fontStyle: "italic" },
          { tag: tags.variableName, color: "#7e9cd8" },
          { tag: tags.number, color: "#98bb6c" },
          { tag: tags.atom, color: "#957fb8" },
          { tag: tags.invalid, color: "#e46876", textDecoration: "underline" },
        ])),
        autocompletion({ override: [pixelScriptCompletions] }),
        pixelScriptLinter,
        lintGutter(),
        CodeMirrorView.contentAttributes.of({
          "aria-label": "PixelScript source",
          spellcheck: "false",
        }),
        CodeMirrorView.updateListener.of((update) => {
          if (update.docChanged && !earlyPaint.length) {
            const nextSource = update.state.doc.toString();
            setSource(nextSource);
            props.onSourceChange?.(nextSource);
            if (moveMode() && !applyingMoveShift) {
              moveBaselineSource = nextSource;
              setMoveOffset({ x: 0, y: 0 });
            }
          }
          if (update.selectionSet || update.docChanged) {
            const nextLine = update.state.doc.lineAt(update.state.selection.main.head).number;
            if (nextLine !== selectedEditorLine()) {
              setSelectedEditorLine(nextLine);
              setSelectedEditPointIndex(null);
              flashSelectedVisualObject();
            }
          }
        }),
        CodeMirrorView.theme({
          "&": {
            height: "100%",
            backgroundColor: "#111118",
            color: "#dcd7ba",
          },
          ".cm-scroller": {
            fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
            fontSize: "0.78rem",
            lineHeight: "1.65",
          },
          ".cm-content": { caretColor: "#dcd7ba", padding: "0.75rem 0" },
          ".cm-gutters": {
            backgroundColor: "#17171f",
            color: "#727169",
            borderRight: "1px solid #2a2a37",
          },
          ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "#1f1f28" },
          ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
            backgroundColor: "#2d4f67 !important",
          },
          "&.cm-focused": { outline: "none" },
          ".cm-tooltip": {
            backgroundColor: "#1f1f28",
            border: "1px solid #54546d",
            color: "#dcd7ba",
          },
          ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
            backgroundColor: "#2d4f67",
            color: "#dcd7ba",
          },
          ".cm-vim-panel": {
            backgroundColor: "#1f1f28",
            color: "#dcd7ba",
          },
          ".cm-vim-panel input": {
            color: "#dcd7ba",
            caretColor: "#dcd7ba",
          },
        }, { dark: true }),
      ],
    });
    if (earlyPaint.length) {
      for (const next of [...earlyPaint.slice(1), source()]) paint(next);
      earlyPaint.length = 0;
    }
    forceEditorLint = () => {
      if (codeEditor) forceLinting(codeEditor);
    };

  });
  onCleanup(() => {
    editorDisposed = true;
    if (selectionHighlightTimer) clearTimeout(selectionHighlightTimer);
    window.removeEventListener("keydown", handleMoveModeKeyDown, true);
    window.removeEventListener("keyup", handlePanShortcutKeyUp, true);
    window.removeEventListener("blur", clearPanShortcut);
    previewObserver?.disconnect();
    codeEditor?.destroy();
  });
  createEffect(() => {
    source();
    dimensions();
    renderPreview();
    forceEditorLint();
  });
  createEffect(() => {
    selectedEditorLine();
    visualTool();
    visualPoints();
    previewCoordinate();
    renderPreview();
  });
  createEffect(() => {
    previewZoom();
    previewPan();
    fitPreview();
  });
  createEffect(() => {
    if (parsed().errors.length === 0 && showValidationDetails()) {
      setShowValidationDetails(false);
    }
  });
  createEffect(() => {
    if (visualTool() !== "edit") return;
    const selection = selectedVisualObject();
    if (!selection) return;
    setVisualPaint(selectedPaintToken(selection.lineText, selection.command));
    if ("alpha" in selection.command) setVisualAlpha(selection.command.alpha);
    if (
      selection.command.type === "line"
      || selection.command.type === "quadratic"
      || selection.command.type === "bezier"
      || selection.command.type === "strokePath"
    ) {
      setVisualStrokeWidth(Math.max(1, Math.round(selection.command.width)));
    }
  });
  createEffect(() => {
    const enabled = vimEnabled();
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("dotwright-pixelscript-vim", String(enabled));
    }
    if (codeEditor && vimCompartment) {
      void import("@replit/codemirror-vim").then(({ vim }) => {
        if (!codeEditor || !vimCompartment) return;
        codeEditor.dispatch({
          effects: vimCompartment.reconfigure(enabled ? vim() : []),
        });
        codeEditor.focus();
      });
    }
  });

  const chooseVisualTool = (tool: VisualTool) => {
    if (moveMode()) finishMoveMode();
    setPreviewPanMode(false);
    previewPanDragState = null;
    editHandleDrag = null;
    setSelectedEditPointIndex(null);
    rotationState = null;
    setDragStart(null);
    setVisualPoints([]);
    setPathNodes([]);
    pendingPathNode = null;
    pathNodePointerId = null;
    setVisualToolMessage(null);
    setVisualTool(tool);
  };

  const toggleVisualTool = (tool: Exclude<VisualTool, "select">) => {
    chooseVisualTool(visualTool() === tool ? "select" : tool);
  };

  const togglePreviewPanMode = () => {
    if (previewPanMode()) {
      setPreviewPanMode(false);
      previewPanDragState = null;
      return;
    }
    if (moveMode()) finishMoveMode();
    chooseVisualTool("select");
    setPreviewPanMode(true);
  };

  const removeSelectedVisualObject = () => {
    if (!codeEditor || !selectedVisualObject()) return;
    const lineNumber = Math.min(selectedEditorLine(), codeEditor.state.doc.lines);
    const line = codeEditor.state.doc.line(lineNumber);
    const removeFrom = lineNumber < codeEditor.state.doc.lines ? line.from : Math.max(0, line.from - 1);
    const removeTo = lineNumber < codeEditor.state.doc.lines
      ? Math.min(codeEditor.state.doc.length, line.to + 1)
      : line.to;
    codeEditor.dispatch({
      changes: { from: removeFrom, to: removeTo, insert: "" },
      selection: { anchor: Math.min(removeFrom, codeEditor.state.doc.length - (removeTo - removeFrom)) },
    });
    codeEditor.focus();
  };

  const visualToolInstruction = createMemo(() => {
    if (visualToolMessage()) return visualToolMessage()!;
    const completed = visualPoints().length;
    if (visualTool() === "rect") return "Drag from one corner to the opposite corner.";
    if (visualTool() === "circle") return "Drag outward from the circle center.";
    if (visualTool() === "ellipse") return "Drag a box to define the ellipse.";
    if (visualTool() === "triangle") {
      return ["Click the first corner.", "Click the second corner.", "Click the final corner."][completed] || "Triangle complete.";
    }
    if (visualTool() === "line") return completed === 0 ? "Click the start point, then the end point." : "Click the end point.";
    if (visualTool() === "quadratic") {
      return ["Click the start point.", "Click the control point.", "Click the end point."][completed] || "Quadratic curve complete.";
    }
    if (visualTool() === "bezier") {
      return [
        "Click the start endpoint.",
        "Click the first control anchor.",
        "Click the second control anchor.",
        "Click the final endpoint.",
      ][completed] || "Bézier curve complete.";
    }
    if (visualTool() === "path" || visualTool() === "strokePath") {
      const count = pathNodes().length;
      return count === 0
        ? "Click for a straight node, or click and drag for mirrored Bézier handles."
        : `${count} node${count === 1 ? "" : "s"} · Backspace undoes · Enter finishes · Shift+Enter closes.`;
    }
    if (visualTool() === "edit") {
      const selection = selectedVisualObject();
      if (!selection) return "Place the code cursor on a drawable object to edit it.";
      if (selection.command.type === "path" || selection.command.type === "strokePath") {
        return "Drag anchors or Bézier handles · Alt/Option-drag breaks a mirrored handle pair.";
      }
      return supportsEditablePoints(selection.command)
        ? "Edit properties above or drag a highlighted edit handle."
        : "Edit this object's properties in the fields above.";
    }
    if (visualTool() === "rotate") return "Place the code cursor on an object, then drag around its center.";
    return selectedVisualObject()
      ? `Selected line ${selectedEditorLine()}: ${selectedVisualObject()!.command.type}`
      : `Line ${selectedEditorLine()} is not a drawable object.`;
  });

  return (
    <div class="pixel-art-editor-page">
      <div class="pixel-art-editor" aria-label="PixelScript editor">
        <header class="pixel-art-editor-header pixel-script-workbench-header">
          <div>
            <span class="pixel-art-editor-eyebrow">PixelScript workbench</span>
            <h3>{dimensions().width} × {dimensions().height} canvas</h3>
          </div>
          <button class="gm-btn" type="button" onClick={() => setShowReference(true)}>
            <CircleHelp size={15} />
            PixelScript reference
          </button>
        </header>

        <div class="pixel-paint-mode-switch" role="group" aria-label="Artwork editing workspace">
          <button type="button" aria-pressed={!paintMode()} classList={{ active: !paintMode() }} onClick={() => setPaintMode(false)}>Script & shapes</button>
          <button type="button" aria-pressed={paintMode()} classList={{ active: paintMode() }} onClick={() => {
            if (moveMode()) finishMoveMode();
            setPaintMode(true);
          }}>Pixel paint</button>
        </div>
        <Show when={paintMode()}>
          <PixelPaintEditor settings={paintSettings} source={source()} width={dimensions().width} height={dimensions().height}
            variables={previewVariables()}
            onChange={paint}
            onUndo={() => { if (codeEditor) undo(codeEditor); }}
            onRedo={() => { if (codeEditor) redo(codeEditor); }}
          />
        </Show>
        <div class="pixel-art-workbench" style={paintMode() ? { display: "none" } : {}}>
          <section class="pixel-art-code-pane">
            <div class="pixel-art-pane-heading">
              <span><Code2 size={14} /> PixelScript</span>
              <div class="pixel-art-code-actions">
                <button
                  type="button"
                  classList={{ active: vimEnabled() }}
                  onClick={() => setVimEnabled((enabled) => !enabled)}
                  title="Toggle Vim keybindings"
                  aria-pressed={vimEnabled()}
                >
                  Vim {vimEnabled() ? "on" : "off"}
                </button>
                <button
                  type="button"
                  onClick={toggleEditorComments}
                  title="Toggle comments (Ctrl+/ or Cmd+/)"
                >
                  Toggle comments
                </button>
                <span>{source().split(/\r?\n/).length} lines</span>
              </div>
            </div>
            <div
              class="pixel-art-code-editor"
              ref={codeEditorHost}
              aria-label="PixelScript source"
            />
          </section>

          <section class="pixel-art-preview-pane">
            <div class="pixel-art-pane-heading">
              <span><Eye size={14} /> Preview</span>
              <div class="pixel-art-preview-actions">
                <button
                  type="button"
                  aria-label="Zoom preview out"
                  title="Zoom out"
                  onClick={() => zoomPreview(0.8)}
                >
                  <ZoomOut size={13} />
                </button>
                <span
                  class="pixel-art-preview-zoom"
                  title="Zoom relative to Fit. Hold Shift while using the mouse wheel to zoom."
                >
                  {Math.round(previewZoom() * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom preview in"
                  title="Zoom in"
                  onClick={() => zoomPreview(1.25)}
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  type="button"
                  classList={{ active: previewPanning() }}
                  aria-pressed={previewPanMode()}
                  title="Pan the preview without changing artwork (or hold Space and drag)"
                  onClick={togglePreviewPanMode}
                >
                  <Hand size={13} />
                  Pan
                </button>
                <button
                  type="button"
                  title="Center at the current zoom"
                  onClick={() => setPreviewPan({ x: 0, y: 0 })}
                >
                  Center
                </button>
                <button
                  type="button"
                  title="Fit and center artwork"
                  onClick={resetPreviewFit}
                >
                  <Maximize2 size={13} />
                  Fit
                </button>
                <span>{parsed().width || 0} × {parsed().height || 0}</span>
              </div>
            </div>
            <div class="pixel-art-visual-toolbar">
              <div class="pixel-art-tool-buttons" role="toolbar" aria-label="Preview drawing tools">
                <div class="pixel-art-tool-row pixel-art-transform-tools">
                  <button
                    type="button"
                    classList={{ active: moveMode() }}
                    aria-pressed={moveMode()}
                    title="Move the cursor row or highlighted rows by dragging or using arrow keys"
                    onPointerDown={() => {
                      if (!codeEditor || moveMode()) return;
                      pendingMoveSelection = codeEditor.state.selection.ranges.map(({ from, to }) => ({
                        from,
                        to,
                      }));
                    }}
                    onClick={() => {
                      if (moveMode()) {
                        finishMoveMode();
                      } else {
                        chooseVisualTool("select");
                        beginMoveMode();
                      }
                    }}
                  >
                    <Move size={14} />
                    Move
                  </button>
                  <button
                    type="button"
                    classList={{ active: visualTool() === "edit" }}
                    aria-pressed={visualTool() === "edit"}
                    title="Edit properties and control points for the object on the active code row"
                    onClick={() => toggleVisualTool("edit")}
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                  <button
                    type="button"
                    classList={{ active: visualTool() === "rotate" }}
                    aria-pressed={visualTool() === "rotate"}
                    title="Rotate object on active code line"
                    onClick={() => toggleVisualTool("rotate")}
                  >
                    <RotateCw size={14} />
                    Rotate
                  </button>
                </div>
                <div class="pixel-art-tool-row pixel-art-shape-tools">
                  <button
                    type="button"
                    class="pixel-art-cut-toggle"
                    classList={{ active: visualCutMode() }}
                    aria-pressed={visualCutMode()}
                    title="Toggle cut mode, then choose a shape to subtract it from the preceding object"
                    onClick={() => setVisualCutMode((enabled) => !enabled)}
                  >
                    <Scissors size={14} />
                    Cut mode
                  </button>
                  <span class="pixel-art-tool-divider" aria-hidden="true" />
                <button
                  type="button"
                  classList={{ active: visualTool() === "rect" }}
                  aria-pressed={visualTool() === "rect"}
                  title="Draw rectangle"
                  onClick={() => toggleVisualTool("rect")}
                >
                  <Square size={14} />
                  Rect
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "circle" }}
                  aria-pressed={visualTool() === "circle"}
                  title="Draw circle"
                  onClick={() => toggleVisualTool("circle")}
                >
                  <Circle size={14} />
                  Circle
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "ellipse" }}
                  aria-pressed={visualTool() === "ellipse"}
                  title="Draw ellipse"
                  onClick={() => toggleVisualTool("ellipse")}
                >
                  <Circle size={14} />
                  Ellipse
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "triangle" }}
                  aria-pressed={visualTool() === "triangle"}
                  title="Draw three-point triangle"
                  onClick={() => toggleVisualTool("triangle")}
                >
                  <Triangle size={14} />
                  Triangle
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "line" }}
                  aria-pressed={visualTool() === "line"}
                  title="Draw two-point line"
                  onClick={() => toggleVisualTool("line")}
                >
                  <Minus size={14} />
                  Line
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "quadratic" }}
                  aria-pressed={visualTool() === "quadratic"}
                  title="Draw three-point quadratic curve"
                  onClick={() => toggleVisualTool("quadratic")}
                >
                  <Spline size={14} />
                  Quad
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "bezier" }}
                  aria-pressed={visualTool() === "bezier"}
                  title="Draw four-point cubic Bézier curve"
                  onClick={() => toggleVisualTool("bezier")}
                >
                  <Spline size={14} />
                  Bézier
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "path" }}
                  aria-pressed={visualTool() === "path"}
                  title="Draw a closed filled path"
                  onClick={() => toggleVisualTool("path")}
                >
                  <Spline size={14} />
                  Path
                </button>
                <button
                  type="button"
                  classList={{ active: visualTool() === "strokePath" }}
                  aria-pressed={visualTool() === "strokePath"}
                  title="Draw an open stroked path"
                  onClick={() => toggleVisualTool("strokePath")}
                >
                  <Spline size={14} />
                  Stroke path
                </button>
                </div>
              </div>
              <div class="pixel-art-tool-settings">
                <label>
                  <span>Paint</span>
                  <input
                    value={visualPaint()}
                    disabled={visualCutMode() && visualTool() !== "edit"}
                    onInput={(event) => setVisualPaint(event.currentTarget.value)}
                    onChange={(event) => {
                      if (visualTool() === "edit") {
                        updateSelectedCommandPaint(event.currentTarget.value);
                      }
                    }}
                    placeholder="#7e9cd8 or alias"
                  />
                </label>
                <label>
                  <span>Stroke</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={visualStrokeWidth()}
                    disabled={visualTool() === "edit" && !selectedUsesStrokeWidth()}
                    onInput={(event) => {
                      const value = Math.max(1, Math.round(Number(event.currentTarget.value) || 1));
                      setVisualStrokeWidth(value);
                      if (visualTool() === "edit" && selectedUsesStrokeWidth()) {
                        updateSelectedCommandProperty("width", value);
                      }
                    }}
                  />
                </label>
                <label>
                  <span>Alpha</span>
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    value={visualAlpha()}
                    disabled={visualCutMode() && visualTool() !== "edit"}
                    onInput={(event) => {
                      const value = Math.max(0, Math.min(1, Number(event.currentTarget.value)));
                      setVisualAlpha(value);
                      if (visualTool() === "edit") {
                        updateSelectedCommandProperty("alpha", value);
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  class="pixel-art-remove-object"
                  disabled={!selectedVisualObject()}
                  title="Delete object on active code line"
                  onClick={removeSelectedVisualObject}
                >
                  <Trash2 size={14} />
                  Remove
                </button>
              </div>
              <div class="pixel-art-tool-instruction">
                <span>
                  <Show
                    when={moveMode()}
                    fallback={<>Line {selectedEditorLine()}</>}
                  >
                    {moveSelectionCount()} row{moveSelectionCount() === 1 ? "" : "s"}
                  </Show>
                </span>
                <strong>
                  <Show when={moveMode()} fallback={visualToolInstruction()}>
                    Drag the preview or use arrow keys · x {moveOffset().x >= 0 ? "+" : ""}{moveOffset().x}
                    {" · "}
                    y {moveOffset().y >= 0 ? "+" : ""}{moveOffset().y}
                  </Show>
                </strong>
                <Show
                  when={moveMode()}
                  fallback={
                    <Show when={visualPoints().length > 0 || pathNodes().length > 0}>
                      <Show when={["path", "strokePath"].includes(visualTool())}>
                        <button
                          type="button"
                          title="Remove the most recently placed path node"
                          onClick={() => setPathNodes((current) => current.slice(0, -1))}
                        >
                          <Undo2 size={13} />
                          Undo node
                        </button>
                        <button
                          type="button"
                          disabled={pathNodes().length < (visualTool() === "path" ? 3 : 2)}
                          onClick={() => finishPathTool()}
                        >
                          Finish path
                        </button>
                      </Show>
                      <button
                        type="button"
                        onClick={() => {
                          setVisualPoints([]);
                          setPathNodes([]);
                          pendingPathNode = null;
                          pathNodePointerId = null;
                        }}
                      >
                        Cancel points
                      </button>
                    </Show>
                  }
                >
                  <button type="button" onClick={cancelMoveMode}>Cancel move</button>
                </Show>
                <Show when={
                  visualTool() === "edit"
                  && selectedEditPointIndex() !== null
                  && selectedPathPointRole()
                }>
                  <button
                    type="button"
                    disabled={selectedPathPointRole() !== "endpoint"}
                    title={
                      selectedPathPointRole() === "endpoint"
                        ? "Remove the selected path node"
                        : "Select a pink endpoint to remove a node"
                    }
                    onClick={removeSelectedPathNode}
                  >
                    <Trash2 size={13} />
                    Remove node
                  </button>
                </Show>
              </div>
            </div>
            <div
              class="pixel-art-preview-stage"
              classList={{
                "drawing-active": visualTool() !== "select",
                rotating: visualTool() === "rotate",
                moving: moveMode(),
                panning: previewPanning(),
              }}
              ref={previewStage}
              tabIndex={0}
              aria-label="Interactive pixel artwork viewport"
              onPointerDown={handlePreviewPointerDown}
              onPointerMove={handlePreviewPointerMove}
              onPointerUp={handlePreviewPointerUp}
              onPointerCancel={(event) => {
                previewPanDragState = null;
                moveDragState = null;
                editHandleDrag = null;
                pendingPathNode = null;
                pathNodePointerId = null;
                rotationState = null;
                setDragStart(null);
                setVisualPoints([]);
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
              }}
              onPointerLeave={() => {
                if (
                  !dragStart()
                  && !rotationState
                  && !editHandleDrag
                  && !pendingPathNode
                  && !moveDragState
                ) setPreviewCoordinate(null);
              }}
              onWheel={(event) => {
                if (!event.shiftKey) return;
                event.preventDefault();
                zoomPreview(event.deltaY < 0 ? 1.1 : 1 / 1.1);
              }}
            >
              <Show when={moveMode()}>
                <div class="pixel-art-move-mode-hint">
                  <Move size={15} />
                  <strong>Move selection</strong>
                  <span>Arrow keys move {moveSelectionCount()} active row{moveSelectionCount() === 1 ? "" : "s"} one pixel. Escape cancels.</span>
                </div>
              </Show>
              <div class="pixel-art-preview-canvas-stack" ref={previewStack}>
                <canvas
                  ref={preview}
                  width="32"
                  height="32"
                  tabIndex={0}
                  aria-label="Interactive pixel artwork preview"
                />
              </div>
              <canvas
                ref={previewOverlay}
                class="pixel-art-preview-overlay"
                aria-hidden="true"
              />
              <div class="pixel-art-preview-coordinate" aria-live="polite">
                <Show when={previewCoordinate()} fallback="x — · y —">
                  {(coordinate) => <>x {coordinate().x} · y {coordinate().y}</>}
                </Show>
              </div>
            </div>
            <div
              class="pixel-art-validation"
              classList={{ expanded: showValidationDetails() }}
              role="status"
              aria-live="polite"
            >
              <Show
                when={parsed().errors.length === 0}
                fallback={
                  <div class="pixel-art-validation-summary invalid">
                    <span class="pixel-art-validation-indicator" aria-hidden="true">!</span>
                    <span class="pixel-art-validation-message">
                      <strong>{parsed().errors.length} validation error{parsed().errors.length === 1 ? "" : "s"}</strong>
                      <span>{parsed().errors[0]}</span>
                    </span>
                    <button
                      type="button"
                      aria-expanded={showValidationDetails()}
                      onClick={() => setShowValidationDetails((expanded) => !expanded)}
                    >
                      {showValidationDetails() ? "Collapse" : "Expand"}
                    </button>
                  </div>
                }
              >
                <div class="pixel-art-validation-summary">
                  <span class="pixel-art-valid"><Check size={13} /> Valid PixelScript · {parsed().commands.length} commands</span>
                </div>
              </Show>
              <Show when={showValidationDetails() && parsed().errors.length > 0}>
                <div
                  class="pixel-art-validation-drawer"
                  role="region"
                  aria-label="PixelScript validation output"
                >
                  <div class="pixel-art-validation-details">
                    <p>Invalid lines are omitted from the preview.</p>
                    <ol>
                      <For each={parsed().errors}>
                        {(error) => <li>{error}</li>}
                      </For>
                    </ol>
                  </div>
                </div>
              </Show>
            </div>
          </section>
        </div>

        <div class="pixel-art-help">
          <code>canvas · {dimensions().width} × {dimensions().height}</code>
          <code>color name #rrggbb</code>
          <code>number name value</code>
          <code>linearGradient name x0 y0 x1 y1 color offset ...</code>
          <code>radialGradient name x0 y0 r0 x1 y1 r1 color offset ...</code>
          <code>rect x y w h color [alpha] [rotation]</code>
          <code>circle x y radius color [alpha]</code>
          <code>ellipse x y rx ry color [alpha] [rotation]</code>
          <code>triangle x1 y1 x2 y2 x3 y3 color [alpha]</code>
          <code>path paint [alpha] M x y L ... Q ... C ... Z</code>
          <code>strokePath width paint [alpha] M x y L ... Q ... C ...</code>
          <code>line x1 y1 x2 y2 width color [alpha]</code>
          <code>quadratic x1 y1 cx cy x2 y2 width color [alpha]</code>
          <code>bezier x1 y1 c1x c1y c2x c2y x2 y2 width color [alpha]</code>
          <code>cut circle|rect|ellipse|triangle|line|quadratic|bezier|path|strokePath ...</code>
          <code>effect blur amount ... endEffect</code>
          <code>math: + - * / % min max clamp abs round floor ceil</code>
        </div>

        <Show when={showReference()}>
          <div class="pixel-art-reference-overlay">
            <section
              class="pixel-art-reference-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="pixel-art-reference-title"
            >
              <header>
                <div>
                  <span class="pixel-art-editor-eyebrow">Language help</span>
                  <h3 id="pixel-art-reference-title">PixelScript reference</h3>
                </div>
                <button
                  class="gm-close-btn"
                  aria-label="Close PixelScript reference"
                  onClick={() => setShowReference(false)}
                >
                  <X size={19} />
                </button>
              </header>

              <div class="pixel-art-reference-content">
                <section>
                  <h4>Document setup</h4>
                  <div class="pixel-art-reference-command">
                    <code class="pixel-art-reference-syntax">Canvas is automatic</code>
                    <p>
                      The artwork category supplies the coordinate space. The current dimensions are shown above the
                      preview and are not written in PixelScript.
                    </p>
                  </div>
                  <ReferenceCommand
                    syntax="color name value"
                    description="Creates a local color alias. The value may be a hex color or another color alias."
                    parameters={[
                      ["name", "Letters, numbers, underscores, and hyphens; must begin with a letter or underscore"],
                      ["value", "#rrggbb or a previously declared color alias"],
                    ]}
                    example="color blade #aeb4ba"
                  />
                  <ReferenceCommand
                    syntax="number name expression"
                    description="Creates a local numeric variable for relational positioning, dimensions, alpha, or rotation. Definitions are evaluated from top to bottom."
                    parameters={[
                      ["name", "Letters, numbers, underscores, and hyphens; must begin with a letter or underscore"],
                      ["expression", "A number, numeric $variable, arithmetic expression, or supported math function"],
                    ]}
                    example={`number centerX 24
number bladeWidth 12
number bladeX $centerX-$bladeWidth/2`}
                  />
                  <ReferenceCommand
                    syntax="linearGradient name startX startY endX endY color offset [color offset ...]"
                    description="Defines a reusable linear gradient in canvas coordinates. Provide at least two color stops in ascending offset order."
                    parameters={[
                      ["name", "Name used anywhere a shape or stroke accepts a color"],
                      ["startX, startY", "Point where offset 0 begins"],
                      ["endX, endY", "Point where offset 1 ends"],
                      ["color", "Hex color, local color alias, or $variable"],
                      ["offset", "Stop position from 0 to 1; offsets must be ascending"],
                    ]}
                    example="linearGradient steel 8 0 40 0 #626a72 0 #e1e5e8 0.5 #aeb4ba 1"
                  />
                  <ReferenceCommand
                    syntax="radialGradient name innerX innerY innerRadius outerX outerY outerRadius color offset [color offset ...]"
                    description="Defines a reusable radial gradient between an inner and outer circle in canvas coordinates."
                    parameters={[
                      ["name", "Name used anywhere a shape or stroke accepts a color"],
                      ["innerX, innerY, innerRadius", "Starting circle; its radius may be 0"],
                      ["outerX, outerY, outerRadius", "Ending circle with a positive radius"],
                      ["color", "Hex color, local color alias, or $variable"],
                      ["offset", "Stop position from 0 to 1; offsets must be ascending"],
                    ]}
                    example="radialGradient aura 24 24 0 24 24 18 #ffffff 0 #957fb8 0.55 #626a72 1"
                  />
                </section>

                <section>
                  <h4>Shapes</h4>
                  <ReferenceCommand
                    syntax="pixels x y width height palette runs"
                    description="A native pixel layer. Use Pixel paint for brushes, eraser, fill and selections; scripted shapes remain editable."
                    parameters={[
                      ["x, y", "Integer layer origin"],
                      ["width, height", "Grid dimensions, 1–512 pixels"],
                      ["palette", "Comma-separated hex colors, color aliases or $variables; use - for no colors"],
                      ["runs", "Row-major index:count pairs; 0 is transparent and palette indices start at 1"],
                    ]}
                    example="pixels 0 0 4 2 #ff0000,$primary 0:1,1:3,2:2,0:2"
                  />
                  <ReferenceCommand
                    syntax="rect x y width height color [alpha] [rotation]"
                    description="Draws a filled rectangle from its top-left corner, optionally rotated around its center."
                    parameters={[
                      ["x, y", "Top-left position"],
                      ["width, height", "Rectangle dimensions"],
                      ["color", "Hex color, local alias, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1; defaults to 1"],
                      ["rotation", "Optional clockwise rotation in degrees; defaults to 0"],
                    ]}
                    example="rect 8 10 24 6 blade 1 35"
                  />
                  <ReferenceCommand
                    syntax="circle x y radius color [alpha]"
                    description="Draws a filled circle around a center point."
                    parameters={[
                      ["x, y", "Center position"],
                      ["radius", "Distance from center to edge"],
                      ["color", "Hex color, local alias, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1"],
                    ]}
                    example="circle 24 18 7 #98bb6c 0.9"
                  />
                  <ReferenceCommand
                    syntax="ellipse x y radiusX radiusY color [alpha] [rotation]"
                    description="Draws a filled oval around a center point, optionally rotated around that center."
                    parameters={[
                      ["x, y", "Center position"],
                      ["radiusX", "Horizontal radius"],
                      ["radiusY", "Vertical radius"],
                      ["color", "Hex color, local alias, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1"],
                      ["rotation", "Optional clockwise rotation in degrees; defaults to 0"],
                    ]}
                    example="ellipse 24 38 16 5 #626a72 0.6 25"
                  />
                  <ReferenceCommand
                    syntax="triangle x1 y1 x2 y2 x3 y3 color [alpha]"
                    description="Draws a filled triangle using three corner points."
                    parameters={[
                      ["x1 y1", "First corner."],
                      ["x2 y2", "Second corner."],
                      ["x3 y3", "Third corner."],
                      ["color", "Declared color alias or hex color."],
                      ["alpha", "Optional opacity from 0 to 1."],
                    ]}
                    example="triangle 24 6 8 38 40 38 primary"
                  />
                  <ReferenceCommand
                    syntax="path paint [alpha] M x y [L x y | Q cx cy x y | C c1x c1y c2x c2y x y | Z] ..."
                    description="Draws one complex filled shape from SVG-style path operations. Paths may contain multiple contours by using M again, and can be followed by cut commands."
                    parameters={[
                      ["paint", "Hex color, local color alias, gradient, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1; defaults to 1"],
                      ["M x y", "Move to a starting point; every path must begin with M"],
                      ["L x y", "Draw a straight edge to a point"],
                      ["Q cx cy x y", "Draw a quadratic edge using one control point"],
                      ["C c1x c1y c2x c2y x y", "Draw a cubic Bézier edge using two control points"],
                      ["Z", "Close the current contour"],
                    ]}
                    example="path steel 1 M 24 4 L 38 34 Q 24 44 10 34 L 18 12 Z"
                  />
                  <ReferenceCommand
                    syntax="strokePath width paint [alpha] M x y [L x y | Q cx cy x y | C c1x c1y c2x c2y x y | Z] ..."
                    description="Draws one continuous multi-segment stroke. It begins with M and may remain open; Z is optional and closes only the current contour."
                    parameters={[
                      ["width", "Stroke thickness"],
                      ["paint", "Hex color, local color alias, gradient, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1; defaults to 1"],
                      ["M x y", "Move to a starting point; every stroked path must begin with M"],
                      ["L x y", "Draw a straight segment to a point"],
                      ["Q cx cy x y", "Draw a quadratic segment using one control point"],
                      ["C c1x c1y c2x c2y x y", "Draw a cubic Bézier segment using two control points"],
                      ["Z", "Optionally close the current contour"],
                    ]}
                    example="strokePath 3 steel 1 M 6 32 L 12 12 Q 24 2 36 12 C 42 18 42 28 38 34"
                  />
                  <ReferenceCommand
                    syntax="line x1 y1 x2 y2 width color [alpha]"
                    description="Draws a straight stroked line between two points."
                    parameters={[
                      ["x1, y1", "Starting point"],
                      ["x2, y2", "Ending point"],
                      ["width", "Stroke thickness"],
                      ["color", "Hex color, local alias, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1"],
                    ]}
                    example="line 8 36 38 8 3 #e1e5e8"
                  />
                  <ReferenceCommand
                    syntax="quadratic x1 y1 controlX controlY x2 y2 width color [alpha]"
                    description="Draws a quadratic curve from the start point to the end point, bending toward one control point."
                    parameters={[
                      ["x1, y1", "Starting point"],
                      ["controlX, controlY", "Control point that determines the curve’s bend"],
                      ["x2, y2", "Ending point"],
                      ["width", "Stroke thickness"],
                      ["color", "Hex color, local alias, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1"],
                    ]}
                    example="quadratic 8 34 24 4 40 34 3 #e1e5e8"
                  />
                  <ReferenceCommand
                    syntax="bezier x1 y1 control1X control1Y control2X control2Y x2 y2 width color [alpha]"
                    description="Draws a cubic Bézier curve from the start point to the end point using two control points."
                    parameters={[
                      ["x1, y1", "Starting point"],
                      ["control1X, control1Y", "First control point"],
                      ["control2X, control2Y", "Second control point"],
                      ["x2, y2", "Ending point"],
                      ["width", "Stroke thickness"],
                      ["color", "Hex color, local alias, or $variable"],
                      ["alpha", "Optional opacity from 0 to 1"],
                    ]}
                    example="bezier 6 30 10 4 38 4 42 30 3 #957fb8 0.8"
                  />
                  <ReferenceCommand
                    syntax="cut circle|rect|ellipse|triangle|line|quadratic|bezier|path|strokePath ..."
                    description="Removes the cutting geometry from the immediately preceding drawing command. Filled cutters erase their enclosed area; line and curve cutters erase their stroke width. Multiple consecutive cuts may use different cutter types."
                    parameters={[
                      ["filled shapes", "circle, rect, ellipse, and triangle use their normal coordinates without color or alpha"],
                      ["line and curves", "line, quadratic, and bezier use their normal coordinates plus stroke width, without color or alpha"],
                      ["path", "Uses SVG-style M, L, Q, C, and Z operations without paint or alpha"],
                      ["strokePath", "Uses width followed by M, L, Q, C, and optional Z operations; open contours are supported"],
                      ["color and alpha", "Omitted because a cut removes pixels rather than drawing them"],
                    ]}
                    example={`rect 8 8 32 32 #aeb4ba
cut line 8 24 40 24 3
cut bezier 10 34 14 10 34 10 38 34 2
cut path M 18 16 L 30 16 L 24 28 Z`}
                  />
                </section>

                <section>
                  <h4>Effects</h4>
                  <ReferenceCommand
                    syntax="effect blur amount ... endEffect"
                    description="Composites every enclosed drawing command into one layer, then softens that layer’s edges. Grouping shapes into one block uses one blurred layer and is more efficient than separate blocks."
                    parameters={[
                      ["amount", "Blur radius in artwork pixels, from 0 to 32"],
                      ["drawing commands", "Shapes, paths, strokes, gradients, and cuts may be used inside the block"],
                      ["nesting", "Effect blocks cannot be nested"],
                    ]}
                    example={`color glow #957fb8
effect blur 1.5
circle 18 24 10 glow 0.7
circle 30 24 10 glow 0.7
endEffect`}
                  />
                  <p>
                    Shapes in one block are composited before blurring, so overlapping edges soften together.
                    Use separate blocks only when objects need independent blur boundaries.
                  </p>
                </section>

                <section>
                  <h4>Variables and comments</h4>
                  <p>
                    Declare colors directly in PixelScript with <code>color name value</code>, then use the name
                    anywhere a paint is accepted. Declare numeric values with <code>number name expression</code>
                    and reference them as <code>$name</code> in coordinates, dimensions, line width, alpha, or rotation.
                  </p>
                  <p>
                    Select one or more lines and use <code>Ctrl+/</code> or <code>Cmd+/</code> to toggle comments.
                    With no selection, the shortcut toggles the current line. Vim mode also supports <code>gcc</code>
                    for one line and <code>gc</code> with a motion or visual selection.
                  </p>
                  <pre>{`// A comment occupies the rest of its line
color metal #aeb4ba
color litMetal #e1e5e8
color darkMetal #626a72
color gem #98bb6c
rect 10 12 28 22 metal // Main body
rect 10 12 28 4 litMetal
rect 10 30 28 4 darkMetal
circle 24 20 4 gem`}</pre>

                  <h4 class="pixel-art-reference-subheading">Numeric expressions</h4>
                  <p>
                    Numeric parameters support <code>+</code>, <code>-</code>, <code>*</code>, <code>/</code>, and
                    <code>%</code>, parentheses, and numeric variables. Expressions must not contain spaces because
                    spaces separate command parameters.
                  </p>
                  <dl class="pixel-art-math-functions">
                    <dt><code>min(a,b,…)</code></dt><dd>Smallest value</dd>
                    <dt><code>max(a,b,…)</code></dt><dd>Largest value</dd>
                    <dt><code>clamp(value,min,max)</code></dt><dd>Restricts a value to a range</dd>
                    <dt><code>abs(value)</code></dt><dd>Absolute value</dd>
                    <dt><code>round(value)</code></dt><dd>Nearest whole number</dd>
                    <dt><code>floor(value)</code></dt><dd>Rounds downward</dd>
                    <dt><code>ceil(value)</code></dt><dd>Rounds upward</dd>
                  </dl>
                  <div class="pixel-art-reference-example">
                    <span>Upgrade alpha</span>
                    <code>{`number fade 6
color glow #957fb8
rect 8 8 24 24 glow clamp($fade/10,0,1)`}</code>
                  </div>
                  <div class="pixel-art-reference-example">
                    <span>Relational position</span>
                    <code>{`number centerX 24
number bladeWidth 12
color metal #aeb4ba
rect $centerX-$bladeWidth/2 8 $bladeWidth 30 metal`}</code>
                  </div>
                </section>

                <section>
                  <h4>Coordinate rules</h4>
                  <ul>
                    <li>The origin <code>0 0</code> is the canvas’s top-left corner.</li>
                    <li>X increases to the right; Y increases downward.</li>
                    <li>Shapes may use decimal values, though whole numbers produce the crispest pixel art.</li>
                    <li>Commands are painted in source order, so later shapes appear on top.</li>
                    <li>A document may contain up to 1,000 drawing commands.</li>
                  </ul>
                </section>
              </div>

              <footer>
                <button class="gm-btn primary" onClick={() => setShowReference(false)}>Close reference</button>
              </footer>
            </section>
          </div>
        </Show>
      </div>
    </div>
  );
}

function ReferenceCommand(props: {
  syntax: string;
  description: string;
  parameters: Array<[string, string]>;
  example: string;
}) {
  return (
    <article class="pixel-art-reference-command">
      <code class="pixel-art-reference-syntax">{props.syntax}</code>
      <p>{props.description}</p>
      <dl>
        <For each={props.parameters}>
          {([name, description]) => (
            <>
              <dt>{name}</dt>
              <dd>{description}</dd>
            </>
          )}
        </For>
      </dl>
      <div class="pixel-art-reference-example">
        <span>Example</span>
        <code>{props.example}</code>
      </div>
    </article>
  );
}
