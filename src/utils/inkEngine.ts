import type { DiagramEdge, DiagramNode } from "./diagramEngine";

export type InkBrushType =
  | "select"
  | "lasso"
  | "pan"
  | "fountain"
  | "pen"
  | "highlighter"
  | "laser"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "text"
  | "sticky"
  | "eraser-partial"
  | "eraser-stroke";

export type DrawableBrush =
  | "fountain"
  | "pen"
  | "highlighter"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse";

export interface InkPoint {
  x: number;
  y: number;
  t: number;
  p: number; // 0.2 .. 1.0 simulated or stylus pressure
}

export interface InkStroke {
  id: string;
  brush: DrawableBrush;
  color: string;
  size: number;
  opacity: number;
  points: InkPoint[];
  snappedShape?: {
    kind: "line" | "arrow" | "rect" | "ellipse";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
}

export interface WhiteboardText {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export interface WhiteboardSticky {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  bgColor: string;
}

export interface WhiteboardImage {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dataUrl: string;
}

export interface WhiteboardSnapshot {
  strokes: InkStroke[];
  texts: WhiteboardText[];
  stickies: WhiteboardSticky[];
  images: WhiteboardImage[];
  nodes?: DiagramNode[];
  edges?: DiagramEdge[];
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export const STICKY_COLORS = [
  { name: "暖黄", bg: "#FEF3C7", border: "#F59E0B" },
  { name: "天蓝", bg: "#DBEAFE", border: "#3B82F6" },
  { name: "薄荷", bg: "#D1FAE5", border: "#10B981" },
  { name: "柔粉", bg: "#FCE7F3", border: "#EC4899" },
  { name: "淡紫", bg: "#EDE9FE", border: "#8B5CF6" },
];

/**
 * Lazy-brush + EMA stabilization with smooth velocity-simulated Apple Pencil pressure.
 * Filters sub-pixel mouse jitter while keeping fast Chinese strokes agile and crisp.
 */
export function appendStabilizedPoint(
  points: InkPoint[],
  rawX: number,
  rawY: number,
  rawPressure: number,
  stabilize = 0.62
): InkPoint | null {
  const now = performance.now();
  if (points.length === 0) {
    return {
      x: rawX,
      y: rawY,
      t: now,
      p: rawPressure > 0 && rawPressure !== 0.5 ? rawPressure : 0.72,
    };
  }
  const prev = points[points.length - 1];
  const rawDist = Math.hypot(rawX - prev.x, rawY - prev.y);
  // Subtle deadzone filters mouse micro-tremor without hurting fine strokes
  if (rawDist < 1.2) return null;

  const alpha = 1 - Math.min(Math.max(stabilize, 0), 0.85);
  const x = prev.x + (rawX - prev.x) * alpha;
  const y = prev.y + (rawY - prev.y) * alpha;

  const dt = Math.max(now - prev.t, 1);
  const dist = Math.hypot(x - prev.x, y - prev.y);
  const velocity = dist / dt;

  let targetP: number;
  if (rawPressure > 0 && rawPressure !== 0.5) {
    targetP = Math.min(Math.max(rawPressure, 0.2), 1.0);
  } else {
    // Fluid velocity-to-pressure curve: slow strokes richer, fast flicks sleek & tapered
    const vNorm = Math.min(velocity / 1.65, 1);
    targetP = 1.02 - Math.pow(vNorm, 0.75) * 0.58;
  }
  const p = prev.p * 0.76 + targetP * 0.24;
  return { x, y, t: now, p };
}

/** Light 1-pass Chaikin smoothing for silky curved ink strokes on mouse/trackpad. */
function smoothPointsForRender(points: InkPoint[]): InkPoint[] {
  if (points.length < 4) return points;
  const out: InkPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    out.push({
      x: prev.x * 0.2 + cur.x * 0.6 + next.x * 0.2,
      y: prev.y * 0.2 + cur.y * 0.6 + next.y * 0.2,
      t: cur.t,
      p: prev.p * 0.2 + cur.p * 0.6 + next.p * 0.2,
    });
  }
  out.push(points[points.length - 1]);
  return out;
}

export function recognizeHoldShape(
  points: InkPoint[]
): InkStroke["snappedShape"] | null {
  if (points.length < 8) return null;
  const first = points[0];
  const last = points[points.length - 1];

  let pathLen = 0;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      pathLen += Math.hypot(pt.x - points[i - 1].x, pt.y - points[i - 1].y);
    }
  }
  if (pathLen < 24) return null;

  const directDist = Math.hypot(last.x - first.x, last.y - first.y);
  const bw = maxX - minX;
  const bh = maxY - minY;
  const diag = Math.hypot(bw, bh);

  if (directDist / pathLen > 0.88 && directDist > 20) {
    return { kind: "line", x1: first.x, y1: first.y, x2: last.x, y2: last.y };
  }

  if (directDist < diag * 0.38 && bw > 18 && bh > 18) {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = bw / 2;
    const ry = bh / 2;

    let ellipseErr = 0;
    let rectErr = 0;
    for (const pt of points) {
      const ex = (pt.x - cx) / Math.max(rx, 1);
      const ey = (pt.y - cy) / Math.max(ry, 1);
      ellipseErr += Math.abs(Math.hypot(ex, ey) - 1);

      const dEdge = Math.min(
        Math.abs(pt.x - minX),
        Math.abs(maxX - pt.x),
        Math.abs(pt.y - minY),
        Math.abs(maxY - pt.y)
      );
      rectErr += dEdge / Math.max(Math.min(bw, bh), 1);
    }
    ellipseErr /= points.length;
    rectErr /= points.length;

    if (ellipseErr < rectErr * 1.15 && ellipseErr < 0.24) {
      return { kind: "ellipse", x1: minX, y1: minY, x2: maxX, y2: maxY };
    }
    if (rectErr < 0.22) {
      return { kind: "rect", x1: minX, y1: minY, x2: maxX, y2: maxY };
    }
  }
  return null;
}

export function getStrokeBBox(stroke: InkStroke): BBox {
  const pad = Math.max(stroke.size * (stroke.brush === "highlighter" ? 1.8 : 1), 4);
  if (stroke.snappedShape) {
    const { x1, y1, x2, y2 } = stroke.snappedShape;
    const minX = Math.min(x1, x2) - pad;
    const minY = Math.min(y1, y2) - pad;
    const maxX = Math.max(x1, x2) + pad;
    const maxY = Math.max(y1, y2) + pad;
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function getTextBBox(item: WhiteboardText): BBox {
  const lines = (item.text || " ").split("\n");
  const maxChars = Math.max(
    1,
    ...lines.map((l) =>
      [...l].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 1.05 : 0.62), 0)
    )
  );
  const w = Math.max(48, maxChars * item.fontSize + 16);
  const h = Math.max(item.fontSize * 1.4, lines.length * item.fontSize * 1.42 + 8);
  return {
    minX: item.x - 4,
    minY: item.y - 4,
    maxX: item.x + w,
    maxY: item.y + h,
    width: w + 4,
    height: h + 4,
  };
}

export function getRectBBox(x: number, y: number, w: number, h: number): BBox {
  return { minX: x, minY: y, maxX: x + w, maxY: y + h, width: w, height: h };
}

export function mergeBBoxes(boxes: BBox[]): BBox | null {
  if (boxes.length === 0) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const b of boxes) {
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function pointInPolygon(
  x: number,
  y: number,
  poly: { x: number; y: number }[]
): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isStrokeInLasso(
  stroke: InkStroke,
  poly: { x: number; y: number }[]
): boolean {
  if (stroke.snappedShape) {
    const b = getStrokeBBox(stroke);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    return (
      pointInPolygon(cx, cy, poly) ||
      pointInPolygon(b.minX, b.minY, poly) ||
      pointInPolygon(b.maxX, b.maxY, poly)
    );
  }
  if (stroke.points.length === 0) return false;
  let hits = 0;
  const step = Math.max(1, Math.floor(stroke.points.length / 16));
  let sampled = 0;
  for (let i = 0; i < stroke.points.length; i += step) {
    sampled++;
    if (pointInPolygon(stroke.points[i].x, stroke.points[i].y, poly)) hits++;
  }
  return hits >= Math.max(1, Math.ceil(sampled * 0.35));
}

export function isBBoxInLasso(
  b: BBox,
  poly: { x: number; y: number }[]
): boolean {
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return (
    pointInPolygon(cx, cy, poly) ||
    pointInPolygon(b.minX + 6, b.minY + 6, poly) ||
    pointInPolygon(b.maxX - 6, b.maxY - 6, poly)
  );
}

export function translateStroke(stroke: InkStroke, dx: number, dy: number): InkStroke {
  return {
    ...stroke,
    points: stroke.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
    snappedShape: stroke.snappedShape
      ? {
          ...stroke.snappedShape,
          x1: stroke.snappedShape.x1 + dx,
          y1: stroke.snappedShape.y1 + dy,
          x2: stroke.snappedShape.x2 + dx,
          y2: stroke.snappedShape.y2 + dy,
        }
      : undefined,
  };
}

export function scaleStrokeFromBox(
  stroke: InkStroke,
  oldBox: BBox,
  newBox: BBox
): InkStroke {
  const sx = newBox.width / Math.max(oldBox.width, 1);
  const sy = newBox.height / Math.max(oldBox.height, 1);
  const mapX = (x: number) => newBox.minX + (x - oldBox.minX) * sx;
  const mapY = (y: number) => newBox.minY + (y - oldBox.minY) * sy;

  return {
    ...stroke,
    points: stroke.points.map((pt) => ({ ...pt, x: mapX(pt.x), y: mapY(pt.y) })),
    snappedShape: stroke.snappedShape
      ? {
          ...stroke.snappedShape,
          x1: mapX(stroke.snappedShape.x1),
          y1: mapY(stroke.snappedShape.y1),
          x2: mapX(stroke.snappedShape.x2),
          y2: mapY(stroke.snappedShape.y2),
        }
      : undefined,
  };
}

export function eraseStrokePartially(
  stroke: InkStroke,
  ex: number,
  ey: number,
  radius: number
): InkStroke[] {
  if (stroke.snappedShape) {
    return hitTestStroke(stroke, ex, ey, radius) ? [] : [stroke];
  }
  const r = Math.max(radius, stroke.size * 0.7);
  let touched = false;
  const segments: InkPoint[][] = [];
  let current: InkPoint[] = [];

  for (const pt of stroke.points) {
    if (Math.hypot(pt.x - ex, pt.y - ey) <= r) {
      touched = true;
      if (current.length >= 2) segments.push(current);
      current = [];
    } else {
      current.push(pt);
    }
  }
  if (current.length >= 2) segments.push(current);

  if (!touched) return [stroke];
  return segments.map((pts, i) => ({
    ...stroke,
    id: `${stroke.id}_seg${i}_${Math.random().toString(36).slice(2, 6)}`,
    points: pts,
  }));
}

/**
 * Apple Pencil / perfect-freehand-inspired distance-tapered variable-width polygon ink.
 * Produces crisp, calligraphic start/end tapers and silky curves even from a standard mouse.
 */
function renderVariableWidthInk(
  ctx: CanvasRenderingContext2D,
  rawPoints: InkPoint[],
  baseSize: number
) {
  if (rawPoints.length === 0) return;
  const points = smoothPointsForRender(rawPoints);
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, (baseSize * points[0].p) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // Precompute cumulative arc lengths for organic distance-based start & end tapering
  const cumLen: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cumLen.push(
      cumLen[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    );
  }
  const totalLen = cumLen[cumLen.length - 1] || 1;
  const taperStartLen = Math.min(totalLen * 0.16, baseSize * 2.8);
  const taperEndLen = Math.min(totalLen * 0.24, baseSize * 4.8);

  const leftPts: { x: number; y: number }[] = [];
  const rightPts: { x: number; y: number }[] = [];

  for (let i = 0; i < points.length; i++) {
    const cur = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const dStart = cumLen[i];
    const dEnd = totalLen - dStart;
    let taper = 1;
    if (taperStartLen > 0 && dStart < taperStartLen) {
      taper = Math.min(taper, 0.35 + 0.65 * Math.sin((dStart / taperStartLen) * (Math.PI / 2)));
    }
    if (taperEndLen > 0 && dEnd < taperEndLen) {
      taper = Math.min(taper, 0.18 + 0.82 * Math.sin((dEnd / taperEndLen) * (Math.PI / 2)));
    }

    const safeP = Math.min(Math.max(Number.isFinite(cur.p) ? cur.p : 0.7, 0.2), 1.0);
    const radius = Math.max(0.45, (baseSize * safeP * taper) / 2);
    leftPts.push({ x: cur.x + nx * radius, y: cur.y + ny * radius });
    rightPts.push({ x: cur.x - nx * radius, y: cur.y - ny * radius });
  }

  ctx.beginPath();
  ctx.moveTo(leftPts[0].x, leftPts[0].y);
  for (let i = 1; i < leftPts.length - 1; i++) {
    const mx = (leftPts[i].x + leftPts[i + 1].x) / 2;
    const my = (leftPts[i].y + leftPts[i + 1].y) / 2;
    ctx.quadraticCurveTo(leftPts[i].x, leftPts[i].y, mx, my);
  }
  const lastL = leftPts[leftPts.length - 1];
  const lastR = rightPts[rightPts.length - 1];
  const lastP = points[points.length - 1];
  ctx.lineTo(lastL.x, lastL.y);
  ctx.quadraticCurveTo(lastP.x, lastP.y, lastR.x, lastR.y);

  for (let i = rightPts.length - 2; i >= 1; i--) {
    const mx = (rightPts[i].x + rightPts[i - 1].x) / 2;
    const my = (rightPts[i].y + rightPts[i - 1].y) / 2;
    ctx.quadraticCurveTo(rightPts[i].x, rightPts[i].y, mx, my);
  }
  ctx.lineTo(rightPts[0].x, rightPts[0].y);
  ctx.quadraticCurveTo(points[0].x, points[0].y, leftPts[0].x, leftPts[0].y);
  ctx.closePath();
  ctx.fill();
}

function renderSmoothUniformStroke(
  ctx: CanvasRenderingContext2D,
  rawPoints: InkPoint[],
  width: number,
  cap: CanvasLineCap
) {
  if (rawPoints.length === 0) return;
  const points = smoothPointsForRender(rawPoints);
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (points.length === 1) {
    ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, mx, my);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

export function renderInkStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  scaleX = 1,
  scaleY = 1
) {
  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.globalAlpha = stroke.opacity;
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;

  if (stroke.snappedShape) {
    const { kind, x1, y1, x2, y2 } = stroke.snappedShape;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (kind === "line") {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (kind === "arrow") {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(12, stroke.size * 3.8);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    } else if (kind === "rect") {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      const r = Math.min(10, rw * 0.14, rh * 0.14);
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(rx, ry, rw, rh, r);
        ctx.stroke();
      } else {
        ctx.strokeRect(rx, ry, rw, rh);
      }
    } else if (kind === "ellipse") {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      ctx.ellipse(
        cx,
        cy,
        Math.max(1, Math.abs(x2 - x1) / 2),
        Math.max(1, Math.abs(y2 - y1) / 2),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (stroke.brush === "fountain") {
    renderVariableWidthInk(ctx, stroke.points, stroke.size);
  } else if (stroke.brush === "highlighter") {
    ctx.globalCompositeOperation = "multiply";
    renderSmoothUniformStroke(ctx, stroke.points, stroke.size * 3.4, "round");
  } else {
    renderSmoothUniformStroke(ctx, stroke.points, stroke.size, "round");
  }
  ctx.restore();
}

export function renderStickyOnCanvas(
  ctx: CanvasRenderingContext2D,
  sticky: WhiteboardSticky
) {
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.14)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = sticky.bgColor || "#FEF3C7";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(sticky.x, sticky.y, sticky.w, sticky.h, 12);
  } else {
    ctx.rect(sticky.x, sticky.y, sticky.w, sticky.h);
  }
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Render wrapped text cleanly inside sticky note
  ctx.fillStyle = "#1e293b";
  const fontSize = 15;
  ctx.font = `500 ${fontSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textBaseline = "top";
  const pad = 14;
  const maxW = Math.max(20, sticky.w - pad * 2);
  let y = sticky.y + pad;
  const lineH = fontSize * 1.48;
  const paragraphs = (sticky.text || "").split("\n");
  for (const para of paragraphs) {
    let line = "";
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, sticky.x + pad, y);
        y += lineH;
        line = ch;
      } else {
        line = test;
      }
      if (y > sticky.y + sticky.h - pad - fontSize) break;
    }
    if (line && y <= sticky.y + sticky.h - pad - fontSize) {
      ctx.fillText(line, sticky.x + pad, y);
      y += lineH;
    }
  }
  ctx.restore();
}

export function renderTextOnCanvas(
  ctx: CanvasRenderingContext2D,
  item: WhiteboardText
) {
  if (!item.text.trim()) return;
  ctx.save();
  ctx.fillStyle = item.color || "#0f172a";
  ctx.font = `500 ${item.fontSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textBaseline = "top";
  const lines = item.text.split("\n");
  const lh = item.fontSize * 1.42;
  lines.forEach((ln, i) => {
    ctx.fillText(ln, item.x, item.y + i * lh);
  });
  ctx.restore();
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Export complete board (images, stickies, highlighters, vector strokes, text) as clean SVG. */
export function exportStrokesToSvg(
  strokes: InkStroke[],
  padding = 36,
  extras?: {
    texts?: WhiteboardText[];
    stickies?: WhiteboardSticky[];
    images?: WhiteboardImage[];
  }
): string {
  const texts = extras?.texts ?? [];
  const stickies = extras?.stickies ?? [];
  const images = extras?.images ?? [];

  const boxes: BBox[] = [
    ...strokes.map(getStrokeBBox),
    ...texts.map(getTextBBox),
    ...stickies.map((s) => getRectBBox(s.x, s.y, s.w, s.h)),
    ...images.map((im) => getRectBBox(im.x, im.y, im.w, im.h)),
  ];
  const merged = mergeBBoxes(boxes);
  if (!merged) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="100%" height="100%" fill="#ffffff"/></svg>`;
  }

  const vx = Math.floor(merged.minX - padding);
  const vy = Math.floor(merged.minY - padding);
  const vw = Math.ceil(merged.width + padding * 2);
  const vh = Math.ceil(merged.height + padding * 2);

  const imgEls = images.map(
    (im) =>
      `<image href="${im.dataUrl}" x="${im.x.toFixed(1)}" y="${im.y.toFixed(1)}" width="${im.w.toFixed(1)}" height="${im.h.toFixed(1)}" preserveAspectRatio="none"/>`
  );

  const stickyEls = stickies.map((st) => {
    const lines = (st.text || "").split("\n");
    const tspans = lines
      .map(
        (ln, i) =>
          `<tspan x="${(st.x + 14).toFixed(1)}" dy="${i === 0 ? 0 : 22}">${escapeXml(ln)}</tspan>`
      )
      .join("");
    return `<g><rect x="${st.x.toFixed(1)}" y="${st.y.toFixed(1)}" width="${st.w.toFixed(1)}" height="${st.h.toFixed(1)}" rx="12" fill="${st.bgColor}" stroke="rgba(15,23,42,0.14)"/><text x="${(st.x + 14).toFixed(1)}" y="${(st.y + 28).toFixed(1)}" fill="#1e293b" font-size="15" font-family="-apple-system,PingFang SC,sans-serif">${tspans}</text></g>`;
  });

  // Render highlighters below regular strokes
  const orderedStrokes = [
    ...strokes.filter((s) => s.brush === "highlighter"),
    ...strokes.filter((s) => s.brush !== "highlighter"),
  ];

  const strokeEls = orderedStrokes.map((s) => {
    const op = s.opacity < 1 ? ` opacity="${s.opacity.toFixed(2)}"` : "";
    if (s.snappedShape) {
      const { kind, x1, y1, x2, y2 } = s.snappedShape;
      if (kind === "line") {
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round"${op}/>`;
      }
      if (kind === "arrow") {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const h = Math.max(12, s.size * 3.8);
        const a1x = x2 - h * Math.cos(angle - Math.PI / 6);
        const a1y = y2 - h * Math.sin(angle - Math.PI / 6);
        const a2x = x2 - h * Math.cos(angle + Math.PI / 6);
        const a2y = y2 - h * Math.sin(angle + Math.PI / 6);
        return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} M${x2.toFixed(1)} ${y2.toFixed(1)} L${a1x.toFixed(1)} ${a1y.toFixed(1)} M${x2.toFixed(1)} ${y2.toFixed(1)} L${a2x.toFixed(1)} ${a2y.toFixed(1)}" fill="none" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round"${op}/>`;
      }
      if (kind === "rect") {
        return `<rect x="${Math.min(x1, x2).toFixed(1)}" y="${Math.min(y1, y2).toFixed(1)}" width="${Math.abs(x2 - x1).toFixed(1)}" height="${Math.abs(y2 - y1).toFixed(1)}" rx="8" fill="none" stroke="${s.color}" stroke-width="${s.size}"${op}/>`;
      }
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      return `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(Math.abs(x2 - x1) / 2).toFixed(1)}" ry="${(Math.abs(y2 - y1) / 2).toFixed(1)}" fill="none" stroke="${s.color}" stroke-width="${s.size}"${op}/>`;
    }

    const pts = smoothPointsForRender(s.points);
    if (pts.length === 0) return "";
    let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      d += ` Q${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    d += ` L${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    const sw = s.brush === "highlighter" ? s.size * 3.4 : s.size;
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${sw.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${op}/>`;
  });

  const textEls = texts.map((tx) => {
    const lines = (tx.text || "").split("\n");
    const tspans = lines
      .map(
        (ln, i) =>
          `<tspan x="${tx.x.toFixed(1)}" dy="${i === 0 ? 0 : (tx.fontSize * 1.42).toFixed(1)}">${escapeXml(ln)}</tspan>`
      )
      .join("");
    return `<text x="${tx.x.toFixed(1)}" y="${(tx.y + tx.fontSize).toFixed(1)}" fill="${tx.color}" font-size="${tx.fontSize}" font-weight="500" font-family="-apple-system,PingFang SC,sans-serif">${tspans}</text>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}"><rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#ffffff"/>${imgEls.join("")}${stickyEls.join("")}${strokeEls.join("")}${textEls.join("")}</svg>`;
}

export function hitTestStroke(
  stroke: InkStroke,
  x: number,
  y: number,
  tolerance = 12
): boolean {
  const r = Math.max(tolerance, stroke.size * 1.5);
  if (stroke.snappedShape) {
    const { kind, x1, y1, x2, y2 } = stroke.snappedShape;
    if (kind === "line" || kind === "arrow") {
      return distToSegment(x, y, x1, y1, x2, y2) <= r;
    }
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    if (kind === "rect") {
      return (
        distToSegment(x, y, minX, minY, maxX, minY) <= r ||
        distToSegment(x, y, maxX, minY, maxX, maxY) <= r ||
        distToSegment(x, y, maxX, maxY, minX, maxY) <= r ||
        distToSegment(x, y, minX, maxY, minX, minY) <= r
      );
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = Math.max(1, (maxX - minX) / 2);
    const ry = Math.max(1, (maxY - minY) / 2);
    const norm = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(norm - 1) <= r / Math.min(rx, ry);
  }

  const pts = stroke.points;
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) {
      if (Math.hypot(x - pts[0].x, y - pts[0].y) <= r) return true;
    } else if (
      distToSegment(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= r
    ) {
      return true;
    }
  }
  return false;
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
