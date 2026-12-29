import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Search,
  CopyPlus,
  Trash2,
  ArrowUpToLine,
  ArrowDownToLine,
  CornerDownRight,
  Minus,
  Spline,
  MoveRight,
  ArrowLeftRight,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Underline,
  Sparkles,
} from "lucide-react";
import {
  computeEdgeGeometry,
  computeSnapAlignment,
  createNodeFromTemplate,
  DIAGRAM_THEME_PRESETS,
  EDGE_STYLE_PRESETS,
  findNearestPort,
  getLifelineHeaderHeight,
  getNodePortPoint,
  getStrokeDashArray,
  isLifelineKind,
  renderDiagramNodeSvgMarkup,
  renderEdgeMarkerSvgMarkup,
  resolveEdgeLineStyle,
  resolveEdgeMarkers,
  resolveFontFamilyCss,
  SHAPE_LIBRARY,
  type DiagramEdge,
  type DiagramFontFamily,
  type DiagramNode,
  type DiagramTextAlign,
  type EdgeLineStyle,
  type EdgeRouting,
  type MarkerType,
  type PortSide,
  type ShapeCategory,
  type ShapeTemplate,
  type SnapGuide,
} from "../utils/diagramEngine";

interface DiagramWorkspaceOverlayProps {
  isZh: boolean;
  visible?: boolean;
  interactive: boolean; // true when tool === "select"
  libraryOpen: boolean;
  onCloseLibrary: () => void;
  onRequestSelectTool: () => void;
  camera: { x: number; y: number; zoom: number };
  canvasDim: { w: number; h: number };
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  onCommitChange: (
    nextNodes: DiagramNode[],
    nextEdges: DiagramEdge[],
    saveHistory?: boolean
  ) => void;
  onBeginHistoryBatch: () => void;
}

type NodeResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

const EDGE_COLORS = [
  "#1e293b",
  "#2563eb",
  "#0891b2",
  "#059669",
  "#ea580c",
  "#e11d48",
  "#7c3aed",
];

const MARKER_OPTIONS: { id: MarkerType; zh: string; en: string }[] = [
  { id: "none", zh: "无端头", en: "None" },
  { id: "filledArrow", zh: "实心箭头 (同步)", en: "Filled Arrow" },
  { id: "openArrow", zh: "开放箭头 (异步)", en: "Open Arrow" },
  { id: "hollowTriangle", zh: "空心三角 (继承/实现)", en: "Hollow Triangle" },
  { id: "hollowDiamond", zh: "空心菱形 (聚合)", en: "Hollow Diamond" },
  { id: "filledDiamond", zh: "实心菱形 (组合)", en: "Filled Diamond" },
  { id: "circle", zh: "圆点端头", en: "Circle" },
];

function renderMiniShapeIcon(tpl: ShapeTemplate): string {
  const isTall = isLifelineKind(tpl.kind) || tpl.kind === "activation" || tpl.kind === "mobile";
  const isSquare =
    tpl.kind === "stateStart" ||
    tpl.kind === "stateEnd" ||
    tpl.kind === "seqDestroy" ||
    tpl.kind === "circle";
  const w = tpl.kind === "activation" ? 10 : isSquare ? 24 : isTall ? 32 : 52;
  const h = tpl.kind === "forkJoin" ? 6 : isSquare ? 24 : isTall ? 34 : 30;
  const x = (60 - w) / 2;
  const y = (40 - h) / 2;
  const previewNode: DiagramNode = {
    id: "preview",
    kind: tpl.kind,
    x,
    y,
    w,
    h,
    label: "",
    fill: tpl.fill === "transparent" ? "#f8fafc" : tpl.fill,
    stroke: tpl.stroke === "transparent" ? "#64748b" : tpl.stroke,
    strokeWidth: 1.5,
    dashed: tpl.dashed,
    textColor: tpl.textColor,
    fontSize: 9,
    radius: 5,
  };
  if (tpl.kind === "textBox") {
    return `<svg viewBox="0 0 60 40" class="w-full h-8"><text x="30" y="25" text-anchor="middle" font-size="14" font-weight="700" fill="#475569">Aa</text></svg>`;
  }
  const body = renderDiagramNodeSvgMarkup(previewNode);
  return `<svg viewBox="0 0 60 40" class="w-full h-8">${body}</svg>`;
}

export const DiagramWorkspaceOverlay: React.FC<DiagramWorkspaceOverlayProps> = ({
  isZh,
  visible = true,
  interactive,
  libraryOpen,
  onCloseLibrary,
  onRequestSelectTool,
  camera,
  canvasDim,
  nodes,
  edges,
  onCommitChange,
  onBeginHistoryBatch,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredSpineRatio, setHoveredSpineRatio] = useState<number>(0.35);
  const [activeCategory, setActiveCategory] = useState<"all" | ShapeCategory>("all");
  const [shapeQuery, setShapeQuery] = useState("");
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);

  // Inline text editor for double-clicked node or edge
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);

  const dragNodeRef = useRef<{
    id: string;
    startWx: number;
    startWy: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const resizeNodeRef = useRef<{
    id: string;
    handle: NodeResizeHandle;
    startWx: number;
    startWy: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const dragEdgeMidRef = useRef<{
    id: string;
    startWx: number;
    startWy: number;
    origOffset: number;
    isHoriz: boolean;
  } | null>(null);

  const [connecting, setConnecting] = useState<{
    fromNodeId: string;
    fromPort: PortSide;
    fromRatio: number;
    fromX: number;
    fromY: number;
    curX: number;
    curY: number;
    defaultRouting: EdgeRouting;
    snapTarget: { nodeId: string; port: PortSide; ratio: number; x: number; y: number } | null;
  } | null>(null);

  const placeOffsetRef = useRef(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const libraryAsideRef = useRef<HTMLElement | null>(null);
  const [draggingPalette, setDraggingPalette] = useState<{
    tpl: ShapeTemplate;
    startX: number;
    startY: number;
    clientX: number;
    clientY: number;
    active: boolean;
  } | null>(null);
  const draggingPaletteRef = useRef(draggingPalette);
  draggingPaletteRef.current = draggingPalette;

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const sortedNodes = useMemo(
    () => [...nodes].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)),
    [nodes]
  );

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;
  const selectedEdge = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) ?? null : null;

  useEffect(() => {
    if (!interactive || !visible) {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setEditingNodeId(null);
      setEditingEdgeId(null);
      setConnecting(null);
      setSnapGuides([]);
    }
  }, [interactive, visible]);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      const sx = rect ? clientX - rect.left : clientX;
      const sy = rect ? clientY - rect.top : clientY;
      return {
        x: (sx - camera.x) / camera.zoom,
        y: (sy - camera.y) / camera.zoom,
      };
    },
    [camera]
  );

  const worldToScreen = useCallback(
    (wx: number, wy: number) => ({
      x: wx * camera.zoom + camera.x,
      y: wy * camera.zoom + camera.y,
    }),
    [camera]
  );

  const placeTemplateAt = useCallback(
    (tpl: ShapeTemplate, worldX?: number, worldY?: number) => {
      const offset = (placeOffsetRef.current % 6) * 24;
      placeOffsetRef.current += 1;
      const cx = worldX ?? (canvasDim.w / 2 - camera.x) / camera.zoom + offset;
      const cy = worldY ?? (canvasDim.h / 2 - camera.y) / camera.zoom + offset;
      const node = createNodeFromTemplate(tpl, cx, cy, isZh);
      onCommitChange([...nodesRef.current, node], edgesRef.current, true);
      setSelectedNodeId(node.id);
      setSelectedEdgeId(null);
      onRequestSelectTool();
    },
    [canvasDim, camera, isZh, onCommitChange, onRequestSelectTool]
  );

  // 1-Click Starter Sequence / Message Flow Diagram Template!
  const insertSequenceStarter = useCallback(() => {
    const cx = (canvasDim.w / 2 - camera.x) / camera.zoom;
    const cy = (canvasDim.h / 2 - camera.y) / camera.zoom;
    const baseY = Math.round(cy - 170);
    const ts = Date.now().toString(36);
    const id1 = `dn_${ts}_l1`;
    const id2 = `dn_${ts}_l2`;
    const id3 = `dn_${ts}_l3`;
    const act2 = `dn_${ts}_a2`;
    const act3 = `dn_${ts}_a3`;

    const lfTpl = SHAPE_LIBRARY.find((s) => s.kind === "lifeline")!;
    const actorTpl = SHAPE_LIBRARY.find((s) => s.kind === "lifelineActor")!;
    const actTpl = SHAPE_LIBRARY.find((s) => s.kind === "activation")!;

    const n1: DiagramNode = {
      ...createNodeFromTemplate(actorTpl, cx - 220, baseY + 170, isZh),
      id: id1,
      y: baseY,
      h: 340,
      label: isZh ? "客户端 / SDK" : "Client SDK",
    };
    const n2: DiagramNode = {
      ...createNodeFromTemplate(lfTpl, cx, baseY + 170, isZh),
      id: id2,
      y: baseY,
      h: 340,
      label: isZh ? "接入网关" : "API Gateway",
      fill: "#eff6ff",
      stroke: "#2563eb",
      textColor: "#1e3a8a",
    };
    const n3: DiagramNode = {
      ...createNodeFromTemplate(lfTpl, cx + 220, baseY + 170, isZh),
      id: id3,
      y: baseY,
      h: 340,
      label: isZh ? "撮合 / 业务核心" : "Core Engine",
      fill: "#ecfdf5",
      stroke: "#059669",
      textColor: "#064e3b",
    };
    const a2: DiagramNode = {
      ...createNodeFromTemplate(actTpl, n2.x + n2.w / 2, baseY + 150, isZh),
      id: act2,
      h: 140,
      zIndex: 5,
    };
    const a3: DiagramNode = {
      ...createNodeFromTemplate(actTpl, n3.x + n3.w / 2, baseY + 160, isZh),
      id: act3,
      h: 84,
      fill: "#d1fae5",
      stroke: "#059669",
      zIndex: 5,
    };

    const e1: DiagramEdge = {
      id: `de_${ts}_1`,
      fromNodeId: id1,
      fromPort: "spine",
      fromRatio: 0.14,
      fromX: n1.x + n1.w / 2,
      fromY: baseY + 105,
      toNodeId: id2,
      toPort: "spine",
      toRatio: 0.2,
      toX: n2.x + n2.w / 2,
      toY: baseY + 105,
      routing: "horizontal",
      arrow: "end",
      startMarker: "none",
      endMarker: "filledArrow",
      lineStyle: "solid",
      color: "#1e293b",
      strokeWidth: 1.8,
      label: isZh ? "1. 下单请求 (WS JSON)" : "1. Request",
      midOffset: 0,
    };
    const e2: DiagramEdge = {
      id: `de_${ts}_2`,
      fromNodeId: id2,
      fromPort: "spine",
      fromRatio: 0.34,
      fromX: n2.x + n2.w / 2,
      fromY: baseY + 145,
      toNodeId: id3,
      toPort: "spine",
      toRatio: 0.34,
      toX: n3.x + n3.w / 2,
      toY: baseY + 145,
      routing: "horizontal",
      arrow: "end",
      startMarker: "none",
      endMarker: "filledArrow",
      lineStyle: "solid",
      color: "#2563eb",
      strokeWidth: 1.8,
      label: isZh ? "2. 二进制转发 (TCP)" : "2. Forward",
      midOffset: 0,
    };
    const e3: DiagramEdge = {
      id: `de_${ts}_3`,
      fromNodeId: id3,
      fromPort: "spine",
      fromRatio: 0.58,
      fromX: n3.x + n3.w / 2,
      fromY: baseY + 210,
      toNodeId: id2,
      toPort: "spine",
      toRatio: 0.58,
      toX: n2.x + n2.w / 2,
      toY: baseY + 210,
      routing: "horizontal",
      arrow: "end",
      startMarker: "none",
      endMarker: "openArrow",
      lineStyle: "dashed",
      color: "#059669",
      strokeWidth: 1.8,
      label: isZh ? "3. 成交回报 ACK" : "3. ACK Reply",
      midOffset: 0,
    };
    const e4: DiagramEdge = {
      id: `de_${ts}_4`,
      fromNodeId: id2,
      fromPort: "spine",
      fromRatio: 0.76,
      fromX: n2.x + n2.w / 2,
      fromY: baseY + 265,
      toNodeId: id1,
      toPort: "spine",
      toRatio: 0.72,
      toX: n1.x + n1.w / 2,
      toY: baseY + 265,
      routing: "horizontal",
      arrow: "end",
      startMarker: "none",
      endMarker: "openArrow",
      lineStyle: "dashed",
      color: "#475569",
      strokeWidth: 1.8,
      label: isZh ? "4. 推送回包" : "4. Push Response",
      midOffset: 0,
    };

    onCommitChange(
      [...nodesRef.current, n1, n2, n3, a2, a3],
      [...edgesRef.current, e1, e2, e3, e4],
      true
    );
    setSelectedNodeId(id2);
    setSelectedEdgeId(null);
    onRequestSelectTool();
  }, [canvasDim, camera, isZh, onCommitChange, onRequestSelectTool]);

  const updateSelectedNode = useCallback(
    (patch: Partial<DiagramNode>, saveHistory = true) => {
      if (!selectedNodeId) return;
      const next = nodesRef.current.map((n) => (n.id === selectedNodeId ? { ...n, ...patch } : n));
      onCommitChange(next, edgesRef.current, saveHistory);
    },
    [selectedNodeId, onCommitChange]
  );

  const updateSelectedEdge = useCallback(
    (patch: Partial<DiagramEdge>, saveHistory = true) => {
      if (!selectedEdgeId) return;
      const next = edgesRef.current.map((e) => (e.id === selectedEdgeId ? { ...e, ...patch } : e));
      onCommitChange(nodesRef.current, next, saveHistory);
    },
    [selectedEdgeId, onCommitChange]
  );

  const reverseSelectedEdge = useCallback(() => {
    if (!selectedEdgeId) return;
    const next = edgesRef.current.map((e) =>
      e.id === selectedEdgeId
        ? {
            ...e,
            fromNodeId: e.toNodeId,
            fromPort: e.toPort,
            fromRatio: e.toRatio,
            fromX: e.toX,
            fromY: e.toY,
            toNodeId: e.fromNodeId,
            toPort: e.fromPort,
            toRatio: e.fromRatio,
            toX: e.fromX,
            toY: e.fromY,
          }
        : e
    );
    onCommitChange(nodesRef.current, next, true);
  }, [selectedEdgeId, onCommitChange]);

  const deleteSelected = useCallback(() => {
    if (selectedNodeId) {
      const nextNodes = nodesRef.current.filter((n) => n.id !== selectedNodeId);
      const nextEdges = edgesRef.current.filter(
        (e) => e.fromNodeId !== selectedNodeId && e.toNodeId !== selectedNodeId
      );
      onCommitChange(nextNodes, nextEdges, true);
      setSelectedNodeId(null);
      setEditingNodeId(null);
    } else if (selectedEdgeId) {
      const nextEdges = edgesRef.current.filter((e) => e.id !== selectedEdgeId);
      onCommitChange(nodesRef.current, nextEdges, true);
      setSelectedEdgeId(null);
      setEditingEdgeId(null);
    }
  }, [selectedNodeId, selectedEdgeId, onCommitChange]);

  const duplicateSelectedNode = useCallback(() => {
    if (!selectedNode) return;
    const copy: DiagramNode = {
      ...selectedNode,
      id: `dn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      x: selectedNode.x + 28,
      y: selectedNode.y + 28,
    };
    onCommitChange([...nodesRef.current, copy], edgesRef.current, true);
    setSelectedNodeId(copy.id);
  }, [selectedNode, onCommitChange]);

  const changeZOrder = useCallback(
    (dir: "front" | "back") => {
      if (!selectedNode) return;
      const zs = nodesRef.current.map((n) => n.zIndex ?? 0);
      const targetZ = dir === "front" ? Math.max(...zs, 0) + 1 : Math.min(...zs, 0) - 1;
      updateSelectedNode({ zIndex: targetZ }, true);
    },
    [selectedNode, updateSelectedNode]
  );

  // Keyboard shortcuts for selected Diagram Node / Edge
  useEffect(() => {
    if (!interactive || !visible || (!selectedNodeId && !selectedEdgeId)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        deleteSelected();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d" && selectedNodeId) {
        e.preventDefault();
        e.stopPropagation();
        duplicateSelectedNode();
      } else if (
        selectedNodeId &&
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 12 : 2;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const next = nodesRef.current.map((n) =>
          n.id === selectedNodeId ? { ...n, x: n.x + dx, y: n.y + dy } : n
        );
        onCommitChange(next, edgesRef.current, true);
      } else if (e.key === "Escape") {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setEditingNodeId(null);
        setEditingEdgeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    interactive,
    visible,
    selectedNodeId,
    selectedEdgeId,
    deleteSelected,
    duplicateSelectedNode,
    onCommitChange,
  ]);

  // Global pointermove / pointerup for node drag, node resize, edge midpoint drag & connector drawing
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (dragNodeRef.current) {
        const d = dragNodeRef.current;
        const w = clientToWorld(e.clientX, e.clientY);
        const rawX = d.origX + (w.x - d.startWx);
        const rawY = d.origY + (w.y - d.startWy);
        if (!d.moved && Math.hypot(rawX - d.origX, rawY - d.origY) > 2) {
          d.moved = true;
          onBeginHistoryBatch();
        }
        if (d.moved) {
          const cur = nodesRef.current.find((n) => n.id === d.id);
          if (!cur) return;
          const others = nodesRef.current.filter((n) => n.id !== d.id);
          const snapped = computeSnapAlignment(
            { x: rawX, y: rawY, w: cur.w, h: cur.h },
            others,
            6
          );
          setSnapGuides(snapped.guides);
          const next = nodesRef.current.map((n) =>
            n.id === d.id ? { ...n, x: snapped.x, y: snapped.y } : n
          );
          onCommitChange(next, edgesRef.current, false);
        }
        return;
      }

      if (resizeNodeRef.current) {
        const r = resizeNodeRef.current;
        const w = clientToWorld(e.clientX, e.clientY);
        const dx = w.x - r.startWx;
        const dy = w.y - r.startWy;
        const curNode = nodesRef.current.find((n) => n.id === r.id);
        const minW = curNode?.kind === "activation" ? 12 : curNode?.kind === "stateStart" || curNode?.kind === "stateEnd" ? 20 : 40;
        const minH = curNode?.kind === "forkJoin" ? 8 : 24;
        let nx = r.origX;
        let ny = r.origY;
        let nw = r.origW;
        let nh = r.origH;
        if (r.handle.includes("e")) nw = Math.max(minW, r.origW + dx);
        if (r.handle.includes("s")) nh = Math.max(minH, r.origH + dy);
        if (r.handle.includes("w")) {
          const nextW = Math.max(minW, r.origW - dx);
          nx = r.origX + (r.origW - nextW);
          nw = nextW;
        }
        if (r.handle.includes("n")) {
          const nextH = Math.max(minH, r.origH - dy);
          ny = r.origY + (r.origH - nextH);
          nh = nextH;
        }
        const next = nodesRef.current.map((n) =>
          n.id === r.id
            ? { ...n, x: Math.round(nx), y: Math.round(ny), w: Math.round(nw), h: Math.round(nh) }
            : n
        );
        onCommitChange(next, edgesRef.current, false);
        return;
      }

      if (dragEdgeMidRef.current) {
        const m = dragEdgeMidRef.current;
        const w = clientToWorld(e.clientX, e.clientY);
        const delta = m.isHoriz ? w.y - m.startWy : w.x - m.startWx;
        const nextEdges = edgesRef.current.map((edge) =>
          edge.id === m.id ? { ...edge, midOffset: Math.round(m.origOffset + delta) } : edge
        );
        onCommitChange(nodesRef.current, nextEdges, false);
        return;
      }

      if (connecting) {
        const w = clientToWorld(e.clientX, e.clientY);
        const snap = findNearestPort(
          nodesRef.current,
          w.x,
          w.y,
          connecting.fromNodeId,
          28,
          true
        );
        setConnecting((prev) =>
          prev
            ? {
                ...prev,
                curX: snap ? snap.x : w.x,
                curY: snap ? snap.y : w.y,
                snapTarget: snap,
              }
            : null
        );
      }
    };

    const onUp = () => {
      if (dragNodeRef.current) {
        dragNodeRef.current = null;
        setSnapGuides([]);
      }
      if (resizeNodeRef.current) {
        resizeNodeRef.current = null;
      }
      if (dragEdgeMidRef.current) {
        dragEdgeMidRef.current = null;
      }
      if (connecting) {
        const c = connecting;
        setConnecting(null);
        const dist = Math.hypot(c.curX - c.fromX, c.curY - c.fromY);
        if (dist > 14 || c.snapTarget) {
          const isSelf = c.snapTarget?.nodeId === c.fromNodeId;
          const toNode = c.snapTarget
            ? nodesRef.current.find((n) => n.id === c.snapTarget!.nodeId)
            : undefined;
          const isSeqConnection =
            c.defaultRouting === "horizontal" ||
            Boolean(toNode && (isLifelineKind(toNode.kind) || toNode.kind === "activation"));
          const newEdge: DiagramEdge = {
            id: `de_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            fromNodeId: c.fromNodeId,
            fromPort: c.fromPort,
            fromRatio: c.fromRatio,
            fromX: c.fromX,
            fromY: c.fromY,
            toNodeId: c.snapTarget?.nodeId,
            toPort: c.snapTarget?.port,
            toRatio: c.snapTarget?.ratio ?? 0.5,
            toX: c.snapTarget ? c.snapTarget.x : Math.round(c.curX),
            toY: c.snapTarget ? c.snapTarget.y : Math.round(c.curY),
            routing: isSelf || isSeqConnection ? "horizontal" : "orthogonal",
            arrow: "end",
            startMarker: "none",
            endMarker: "filledArrow",
            lineStyle: "solid",
            color: "#1e293b",
            strokeWidth: 1.8,
            dashed: false,
            label: "",
            midOffset: 0,
          };
          onCommitChange(nodesRef.current, [...edgesRef.current, newEdge], true);
          setSelectedEdgeId(newEdge.id);
          setSelectedNodeId(null);
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [clientToWorld, connecting, onBeginHistoryBatch, onCommitChange]);

  // Pointer-based drag-and-drop from left shape palette directly onto the canvas (works reliably in WKWebView/WebView2)
  useEffect(() => {
    if (!draggingPalette) return;
    const onMove = (e: PointerEvent) => {
      const cur = draggingPaletteRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.active || dist >= 6;
      setDraggingPalette({
        ...cur,
        clientX: e.clientX,
        clientY: e.clientY,
        active,
      });
    };
    const onUp = (e: PointerEvent) => {
      const cur = draggingPaletteRef.current;
      setDraggingPalette(null);
      if (!cur) return;
      if (!cur.active) {
        // Short click (< 6px drag) -> insert at center
        placeTemplateAt(cur.tpl);
        return;
      }
      const svgRect = svgRef.current?.getBoundingClientRect();
      const asideRect = libraryAsideRef.current?.getBoundingClientRect();
      const insideAside =
        asideRect &&
        e.clientX >= asideRect.left &&
        e.clientX <= asideRect.right &&
        e.clientY >= asideRect.top &&
        e.clientY <= asideRect.bottom;
      const insideCanvas =
        svgRect &&
        e.clientX >= svgRect.left &&
        e.clientX <= svgRect.right &&
        e.clientY >= svgRect.top &&
        e.clientY <= svgRect.bottom;
      if (insideCanvas && !insideAside) {
        const pt = clientToWorld(e.clientX, e.clientY);
        placeTemplateAt(cur.tpl, pt.x, pt.y);
      }
    };
    const onCancel = () => setDraggingPalette(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [Boolean(draggingPalette), clientToWorld, placeTemplateAt]);

  // Clear selection when user clicks blank canvas underneath, and accept shape drop from wrapRef
  useEffect(() => {
    const onCanvasClear = () => {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setEditingNodeId(null);
      setEditingEdgeId(null);
    };
    const onDropShape = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind: string; clientX: number; clientY: number }>).detail;
      if (!detail?.kind) return;
      const tpl = SHAPE_LIBRARY.find((s) => s.kind === detail.kind);
      if (!tpl) return;
      const pt = clientToWorld(detail.clientX, detail.clientY);
      placeTemplateAt(tpl, pt.x, pt.y);
    };
    window.addEventListener("np-wb-deselect-diagram", onCanvasClear);
    window.addEventListener("np-wb-drop-shape", onDropShape);
    return () => {
      window.removeEventListener("np-wb-deselect-diagram", onCanvasClear);
      window.removeEventListener("np-wb-drop-shape", onDropShape);
    };
  }, [clientToWorld, placeTemplateAt]);

  const filteredShapes = useMemo(() => {
    const q = shapeQuery.trim().toLowerCase();
    return SHAPE_LIBRARY.filter((s) => {
      if (activeCategory !== "all" && s.category !== activeCategory) return false;
      if (!q) return true;
      return (
        s.nameZh.toLowerCase().includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        s.kind.toLowerCase().includes(q)
      );
    });
  }, [shapeQuery, activeCategory]);

  const editingNode = editingNodeId ? nodeMap.get(editingNodeId) ?? null : null;
  const editingEdge = editingEdgeId ? edges.find((e) => e.id === editingEdgeId) ?? null : null;
  const editingEdgeGeom = editingEdge ? computeEdgeGeometry(editingEdge, nodeMap) : null;

  const previewEdgeGeom = useMemo(() => {
    if (!connecting) return null;
    const tempEdge: DiagramEdge = {
      id: "_preview",
      fromNodeId: connecting.fromNodeId,
      fromPort: connecting.fromPort,
      fromRatio: connecting.fromRatio,
      fromX: connecting.fromX,
      fromY: connecting.fromY,
      toNodeId: connecting.snapTarget?.nodeId,
      toPort: connecting.snapTarget?.port,
      toRatio: connecting.snapTarget?.ratio ?? 0.5,
      toX: connecting.curX,
      toY: connecting.curY,
      routing: connecting.defaultRouting,
      arrow: "end",
      startMarker: "none",
      endMarker: "filledArrow",
      lineStyle: "solid",
      color: "#2563eb",
      strokeWidth: 2,
    };
    return computeEdgeGeometry(tempEdge, nodeMap);
  }, [connecting, nodeMap]);

  const selectedEdgeMarkers = selectedEdge ? resolveEdgeMarkers(selectedEdge) : null;
  const selectedEdgeLineStyle = selectedEdge ? resolveEdgeLineStyle(selectedEdge) : "solid";

  return (
    <>
      {/* Layer 1: Camera-Synced Interactive Diagram SVG Layer */}
      {visible && (
        <svg
          ref={svgRef}
          style={{
            width: canvasDim.w,
            height: canvasDim.h,
            pointerEvents: "none",
          }}
          className="absolute inset-0 z-10 overflow-visible select-none"
        >
          <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`}>
            {/* 1. Diagram Nodes */}
            {sortedNodes.map((n) => {
              const isSel = interactive && selectedNodeId === n.id;
              const isHov = interactive && hoveredNodeId === n.id;
              const isLife = isLifelineKind(n.kind);
              const showPorts = interactive && (isSel || isHov || Boolean(connecting));
              const markup = renderDiagramNodeSvgMarkup(n);
              const headH = isLife ? getLifelineHeaderHeight(n) : 0;

              return (
                <g
                  key={n.id}
                  style={{
                    pointerEvents: interactive ? "auto" : "none",
                    cursor: interactive ? "move" : "default",
                  }}
                  onPointerEnter={() => setHoveredNodeId(n.id)}
                  onPointerMove={(e) => {
                    if (isLife && interactive) {
                      const w = clientToWorld(e.clientX, e.clientY);
                      const spineH = Math.max(24, n.h - headH);
                      const r = Math.min(Math.max((w.y - (n.y + headH)) / spineH, 0.06), 0.94);
                      setHoveredSpineRatio(r);
                    }
                  }}
                  onPointerLeave={() => setHoveredNodeId((cur) => (cur === n.id ? null : cur))}
                  onPointerDown={(e) => {
                    if (!interactive || e.button !== 0) return;
                    e.stopPropagation();
                    setSelectedNodeId(n.id);
                    setSelectedEdgeId(null);
                    setEditingEdgeId(null);
                    const w = clientToWorld(e.clientX, e.clientY);
                    dragNodeRef.current = {
                      id: n.id,
                      startWx: w.x,
                      startWy: w.y,
                      origX: n.x,
                      origY: n.y,
                      moved: false,
                    };
                  }}
                  onDoubleClick={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                    setSelectedNodeId(n.id);
                    setEditingNodeId(n.id);
                  }}
                >
                  {/* Hit area: for lifelines cover header + wider vertical band around dashed spine */}
                  {isLife ? (
                    <>
                      <rect x={n.x} y={n.y} width={n.w} height={headH} fill="transparent" />
                      <rect
                        x={n.x + n.w / 2 - 18}
                        y={n.y + headH}
                        width={36}
                        height={Math.max(10, n.h - headH)}
                        fill="transparent"
                      />
                    </>
                  ) : (
                    <rect x={n.x} y={n.y} width={n.w} height={n.h} fill="transparent" />
                  )}
                  <g dangerouslySetInnerHTML={{ __html: markup }} />

                  {/* Selection Frame & 8 Resize Handles */}
                  {isSel && (
                    <>
                      <rect
                        x={n.x - 2}
                        y={n.y - 2}
                        width={n.w + 4}
                        height={n.h + 4}
                        rx={4}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth={1.5 / camera.zoom}
                        strokeDasharray={`${4 / camera.zoom} ${3 / camera.zoom}`}
                        pointerEvents="none"
                      />
                      {(
                        [
                          { h: "nw", cx: n.x, cy: n.y, cur: "nwse-resize" },
                          { h: "n", cx: n.x + n.w / 2, cy: n.y, cur: "ns-resize" },
                          { h: "ne", cx: n.x + n.w, cy: n.y, cur: "nesw-resize" },
                          { h: "e", cx: n.x + n.w, cy: n.y + n.h / 2, cur: "ew-resize" },
                          { h: "se", cx: n.x + n.w, cy: n.y + n.h, cur: "nwse-resize" },
                          { h: "s", cx: n.x + n.w / 2, cy: n.y + n.h, cur: "ns-resize" },
                          { h: "sw", cx: n.x, cy: n.y + n.h, cur: "nesw-resize" },
                          { h: "w", cx: n.x, cy: n.y + n.h / 2, cur: "ew-resize" },
                        ] as { h: NodeResizeHandle; cx: number; cy: number; cur: string }[]
                      ).map((pt) => {
                        const sz = 7.5 / camera.zoom;
                        return (
                          <rect
                            key={pt.h}
                            x={pt.cx - sz / 2}
                            y={pt.cy - sz / 2}
                            width={sz}
                            height={sz}
                            rx={1.5 / camera.zoom}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={1.5 / camera.zoom}
                            style={{ cursor: pt.cur, pointerEvents: "auto" }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onBeginHistoryBatch();
                              const w = clientToWorld(e.clientX, e.clientY);
                              resizeNodeRef.current = {
                                id: n.id,
                                handle: pt.h,
                                startWx: w.x,
                                startWy: w.y,
                                origX: n.x,
                                origY: n.y,
                                origW: n.w,
                                origH: n.h,
                              };
                            }}
                          />
                        );
                      })}
                    </>
                  )}

                  {/* Magnetic Connector Ports */}
                  {showPorts &&
                    (isLife ? (
                      // Dynamic sliding blue port right along the dashed lifeline spine!
                      (() => {
                        const pt = getNodePortPoint(n, "spine", isHov ? hoveredSpineRatio : 0.32);
                        const isSnapped =
                          connecting?.snapTarget?.nodeId === n.id &&
                          connecting.snapTarget.port === "spine";
                        const r = (isSnapped ? 7.5 : 5.5) / camera.zoom;
                        return (
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={r}
                            fill={isSnapped ? "#10b981" : "#2563eb"}
                            stroke="#ffffff"
                            strokeWidth={1.8 / camera.zoom}
                            style={{ cursor: "crosshair", pointerEvents: "auto" }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const ratio = isHov ? hoveredSpineRatio : 0.32;
                              const startPt = getNodePortPoint(n, "spine", ratio);
                              setConnecting({
                                fromNodeId: n.id,
                                fromPort: "spine",
                                fromRatio: ratio,
                                fromX: startPt.x,
                                fromY: startPt.y,
                                curX: startPt.x,
                                curY: startPt.y,
                                defaultRouting: "horizontal",
                                snapTarget: null,
                              });
                            }}
                          />
                        );
                      })()
                    ) : (
                      (["top", "right", "bottom", "left"] as PortSide[]).map((side) => {
                        const pt = getNodePortPoint(n, side, 0.5);
                        const isSnapped =
                          connecting?.snapTarget?.nodeId === n.id &&
                          connecting.snapTarget.port === side;
                        const r = (isSnapped ? 7 : 4.8) / camera.zoom;
                        return (
                          <circle
                            key={side}
                            cx={pt.x}
                            cy={pt.y}
                            r={r}
                            fill={isSnapped ? "#10b981" : "#2563eb"}
                            stroke="#ffffff"
                            strokeWidth={1.6 / camera.zoom}
                            style={{ cursor: "crosshair", pointerEvents: "auto" }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setConnecting({
                                fromNodeId: n.id,
                                fromPort: side,
                                fromRatio: 0.5,
                                fromX: pt.x,
                                fromY: pt.y,
                                curX: pt.x,
                                curY: pt.y,
                                defaultRouting:
                                  n.kind === "activation" ? "horizontal" : "orthogonal",
                                snapTarget: null,
                              });
                            }}
                          />
                        );
                      })
                    ))}
                </g>
              );
            })}

            {/* 2. Diagram Connectors (Edges) */}
            {edges.map((edge) => {
              const g = computeEdgeGeometry(edge, nodeMap);
              const isSel = interactive && selectedEdgeId === edge.id;
              const strokeCol = isSel ? "#2563eb" : edge.color;
              const ls = resolveEdgeLineStyle(edge);
              const dash = getStrokeDashArray(ls);
              const markers = resolveEdgeMarkers(edge);
              const endMarkerMarkup =
                markers.end !== "none"
                  ? renderEdgeMarkerSvgMarkup(
                      g.x2,
                      g.y2,
                      g.endAngle,
                      markers.end,
                      strokeCol,
                      edge.strokeWidth
                    )
                  : "";
              const startMarkerMarkup =
                markers.start !== "none"
                  ? renderEdgeMarkerSvgMarkup(
                      g.x1,
                      g.y1,
                      g.startAngle,
                      markers.start,
                      strokeCol,
                      edge.strokeWidth
                    )
                  : "";
              const lSize = edge.labelFontSize ?? 11.5;
              const lColor = edge.labelColor ?? edge.color;
              const lFam = resolveFontFamilyCss(edge.labelFontFamily);
              const labelY = edge.routing === "horizontal" ? g.midY - (lSize + 10) / 2 - 4 : g.midY;

              return (
                <g
                  key={edge.id}
                  style={{
                    pointerEvents: interactive ? "auto" : "none",
                    cursor: interactive ? "pointer" : "default",
                  }}
                  onPointerDown={(e) => {
                    if (!interactive || e.button !== 0) return;
                    e.stopPropagation();
                    setSelectedEdgeId(edge.id);
                    setSelectedNodeId(null);
                    setEditingNodeId(null);
                  }}
                  onDoubleClick={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                    setSelectedEdgeId(edge.id);
                    setEditingEdgeId(edge.id);
                  }}
                >
                  {/* Wide invisible hit path */}
                  <path
                    d={g.pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14 / camera.zoom}
                  />
                  {ls === "double" ? (
                    <>
                      <path
                        d={g.pathD}
                        fill="none"
                        stroke={strokeCol}
                        strokeWidth={(isSel ? edge.strokeWidth + 0.6 : edge.strokeWidth) * 2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={g.pathD}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={Math.max(1.2, edge.strokeWidth * 0.9)}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  ) : (
                    <path
                      d={g.pathD}
                      fill="none"
                      stroke={strokeCol}
                      strokeWidth={isSel ? edge.strokeWidth + 0.8 : edge.strokeWidth}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {endMarkerMarkup && (
                    <g dangerouslySetInnerHTML={{ __html: endMarkerMarkup }} />
                  )}
                  {startMarkerMarkup && (
                    <g dangerouslySetInnerHTML={{ __html: startMarkerMarkup }} />
                  )}

                  {/* Edge Label Pill */}
                  {edge.label?.trim() && (
                    <g>
                      <rect
                        x={g.midX - Math.max(36, edge.label.trim().length * (lSize * 0.78) + 16) / 2}
                        y={labelY - Math.max(20, lSize + 10) / 2}
                        width={Math.max(36, edge.label.trim().length * (lSize * 0.78) + 16)}
                        height={Math.max(20, lSize + 10)}
                        rx={5}
                        fill="#ffffff"
                        stroke={isSel ? "#2563eb" : lColor}
                        strokeOpacity={isSel ? 0.9 : 0.35}
                        strokeWidth={1}
                      />
                      <text
                        x={g.midX}
                        y={labelY + lSize * 0.35}
                        textAnchor="middle"
                        fontSize={lSize}
                        fontWeight={500}
                        fontFamily={lFam}
                        fill={lColor}
                      >
                        {edge.label.trim()}
                      </text>
                    </g>
                  )}

                  {/* Draggable Midpoint Handle (moves bend offset or vertical Y of horizontal sequence message!) */}
                  {isSel && edge.routing !== "straight" && (
                    <rect
                      x={g.midX - 5 / camera.zoom}
                      y={g.midY - 5 / camera.zoom}
                      width={10 / camera.zoom}
                      height={10 / camera.zoom}
                      transform={`rotate(45 ${g.midX} ${g.midY})`}
                      fill="#2563eb"
                      stroke="#ffffff"
                      strokeWidth={1.5 / camera.zoom}
                      style={{
                        cursor: g.isHorizontalMid ? "ns-resize" : "ew-resize",
                        pointerEvents: "auto",
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onBeginHistoryBatch();
                        const w = clientToWorld(e.clientX, e.clientY);
                        dragEdgeMidRef.current = {
                          id: edge.id,
                          startWx: w.x,
                          startWy: w.y,
                          origOffset: edge.midOffset ?? 0,
                          isHoriz: g.isHorizontalMid,
                        };
                      }}
                    />
                  )}
                </g>
              );
            })}

            {/* 3. Live Connector Preview */}
            {connecting && previewEdgeGeom && (
              <g pointerEvents="none">
                <path
                  d={previewEdgeGeom.pathD}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  strokeLinecap="round"
                />
                <g
                  dangerouslySetInnerHTML={{
                    __html: renderEdgeMarkerSvgMarkup(
                      previewEdgeGeom.x2,
                      previewEdgeGeom.y2,
                      previewEdgeGeom.endAngle,
                      "filledArrow",
                      "#2563eb",
                      2
                    ),
                  }}
                />
              </g>
            )}

            {/* 4. Smart Magnetic Alignment Guides */}
            {snapGuides.map((g, idx) =>
              g.axis === "x" ? (
                <line
                  key={idx}
                  x1={g.pos}
                  y1={g.from}
                  x2={g.pos}
                  y2={g.to}
                  stroke="#ef4444"
                  strokeWidth={1.2 / camera.zoom}
                  strokeDasharray={`${4 / camera.zoom} ${3 / camera.zoom}`}
                  pointerEvents="none"
                />
              ) : (
                <line
                  key={idx}
                  x1={g.from}
                  y1={g.pos}
                  x2={g.to}
                  y2={g.pos}
                  stroke="#ef4444"
                  strokeWidth={1.2 / camera.zoom}
                  strokeDasharray={`${4 / camera.zoom} ${3 / camera.zoom}`}
                  pointerEvents="none"
                />
              )
            )}
          </g>
        </svg>
      )}

      {/* Inline Double-Click Node Text Editor */}
      {visible && editingNode && (() => {
        const pos = worldToScreen(editingNode.x, editingNode.y);
        const showSub =
          editingNode.kind === "service" ||
          editingNode.kind === "gateway" ||
          editingNode.kind === "loadBalancer" ||
          editingNode.kind === "cluster" ||
          editingNode.kind === "umlClass" ||
          editingNode.kind === "umlInterface";
        return (
          <div
            style={{
              left: Math.max(12, Math.min(canvasDim.w - 250, pos.x)),
              top: Math.max(52, Math.min(canvasDim.h - 150, pos.y)),
              minWidth: Math.max(190, editingNode.w * camera.zoom),
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="absolute z-40 rounded-xl bg-[var(--bg-surface)] border-2 border-[var(--accent)] shadow-2xl p-2 space-y-1.5 text-xs"
          >
            <textarea
              autoFocus
              rows={2}
              value={editingNode.label}
              onChange={(e) => updateSelectedNode({ label: e.target.value }, false)}
              onKeyDown={(e) => {
                if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
                  setEditingNodeId(null);
                }
              }}
              placeholder={isZh ? "节点标题..." : "Node label..."}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-none"
            />
            {showSub && (
              <textarea
                rows={editingNode.kind === "umlClass" || editingNode.kind === "umlInterface" ? 4 : 2}
                value={editingNode.sublabel || ""}
                onChange={(e) => updateSelectedNode({ sublabel: e.target.value }, false)}
                placeholder={
                  editingNode.kind === "umlClass" || editingNode.kind === "umlInterface"
                    ? "+ field: type\n---\n+ method()"
                    : isZh
                    ? "副标题 / 协议说明..."
                    : "Subtitle / protocol..."
                }
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-[11px] font-mono text-[var(--text-secondary)] outline-none focus:border-[var(--accent)] resize-none"
              />
            )}
            <div className="flex justify-end">
              <button
                onClick={() => setEditingNodeId(null)}
                className="px-2.5 py-0.5 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium cursor-pointer"
              >
                {isZh ? "完成" : "Done"}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Inline Double-Click Edge Label Editor */}
      {visible && editingEdge && editingEdgeGeom && (() => {
        const pos = worldToScreen(editingEdgeGeom.midX, editingEdgeGeom.midY);
        return (
          <div
            style={{
              left: Math.max(12, Math.min(canvasDim.w - 230, pos.x - 105)),
              top: Math.max(52, Math.min(canvasDim.h - 60, pos.y - 24)),
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="absolute z-40 flex items-center gap-1 rounded-xl bg-[var(--bg-surface)] border-2 border-[var(--accent)] shadow-xl p-1.5"
          >
            <input
              autoFocus
              type="text"
              value={editingEdge.label || ""}
              onChange={(e) => updateSelectedEdge({ label: e.target.value }, false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  setEditingEdgeId(null);
                }
              }}
              placeholder={isZh ? "消息 / 协议名（如 1. 下单 TCP）" : "Message / protocol..."}
              className="w-44 px-2 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none"
            />
            <button
              onClick={() => setEditingEdgeId(null)}
              className="px-2 py-1 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium cursor-pointer"
            >
              {isZh ? "确定" : "OK"}
            </button>
          </div>
        );
      })()}

      {/* Left Collapsible Categorized Shape Library Drawer (44 Shapes + Sequence Starter) */}
      {libraryOpen && (
        <aside
          ref={libraryAsideRef}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute left-3 top-14 bottom-16 z-30 w-[252px] rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl flex flex-col overflow-hidden text-xs select-none"
        >
          <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <span className="font-semibold text-[var(--text-primary)]">
              {isZh ? `图形库 (${SHAPE_LIBRARY.length})` : `Shapes (${SHAPE_LIBRARY.length})`}
            </span>
            <button
              onClick={onCloseLibrary}
              className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-2.5 pt-2 pb-1.5 space-y-1.5 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <input
                value={shapeQuery}
                onChange={(e) => setShapeQuery(e.target.value)}
                placeholder={isZh ? "搜图形（时序/生命线/网关/UML）" : "Search shapes..."}
                className="w-full bg-transparent text-[11px] text-[var(--text-primary)] outline-none"
              />
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {(
                [
                  { id: "all", zh: "全部", en: "All" },
                  { id: "sequence", zh: "时序消息", en: "Seq" },
                  { id: "arch", zh: "架构", en: "Arch" },
                  { id: "flow", zh: "流程", en: "Flow" },
                  { id: "uml", zh: "UML", en: "UML" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveCategory(tab.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium shrink-0 cursor-pointer transition-colors ${
                    activeCategory === tab.id
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "bg-[var(--bg-app)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {isZh ? tab.zh : tab.en}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
            {/* Quick 1-click Sequence / Message Flow Starter */}
            {(activeCategory === "all" || activeCategory === "sequence") && !shapeQuery.trim() && (
              <button
                onClick={insertSequenceStarter}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-dashed border-[var(--accent)] bg-[var(--accent-soft)]/50 hover:bg-[var(--accent-soft)] text-[var(--accent)] font-medium text-[11px] cursor-pointer transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isZh ? "一键生成 3 泳道消息时序图模板" : "Insert Sequence Flow Template"}</span>
              </button>
            )}

            {(
              [
                { id: "sequence", zh: "时序 / 消息流程图", en: "Sequence & Message Flow" },
                { id: "arch", zh: "系统架构与网络", en: "Architecture & Infra" },
                { id: "flow", zh: "基础与流程图", en: "Flowchart & Basic" },
                { id: "uml", zh: "UML 类图 / 状态机", en: "UML & State Machine" },
              ] as const
            ).map((cat) => {
              const items = filteredShapes.filter((s) => s.category === cat.id);
              if (items.length === 0) return null;
              return (
                <div key={cat.id} className="space-y-1.5">
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {isZh ? cat.zh : cat.en}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {items.map((tpl) => (
                      <button
                        key={tpl.kind}
                        type="button"
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          e.preventDefault();
                          setDraggingPalette({
                            tpl,
                            startX: e.clientX,
                            startY: e.clientY,
                            clientX: e.clientX,
                            clientY: e.clientY,
                            active: false,
                          });
                        }}
                        title={
                          isZh
                            ? `点击插入，或直接拖入画布任意位置：${tpl.nameZh}`
                            : `Click to insert or drag onto canvas: ${tpl.nameEn}`
                        }
                        className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 flex flex-col items-center gap-1 cursor-grab active:cursor-grabbing transition-colors touch-none"
                      >
                        <div
                          className="w-full pointer-events-none"
                          dangerouslySetInnerHTML={{ __html: renderMiniShapeIcon(tpl) }}
                        />
                        <span className="text-[10px] text-[var(--text-secondary)] truncate w-full text-center pointer-events-none">
                          {isZh ? tpl.nameZh : tpl.nameEn}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="px-3 py-1.5 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] leading-snug">
            {isZh
              ? "时序生命线悬停虚线任意高度拉出水平消息箭线；双击节点或连线改字"
              : "Hover lifelines at any Y to drag horizontal message arrows; dbl-click to edit"}
          </div>
        </aside>
      )}

      {/* Contextual Right Property Inspector (Full Typography + Rich UML/Sequence Connectors!) */}
      {visible && interactive && (selectedNode || selectedEdge) && (
        <aside
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute right-3 top-14 max-h-[calc(100%-130px)] overflow-y-auto z-30 w-[248px] rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl p-3 space-y-3 text-xs select-none"
        >
          {selectedNode && (
            <>
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  {isZh ? "节点与字体样式" : "Node & Typography"}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={duplicateSelectedNode}
                    title={isZh ? "复制 (⌘D)" : "Duplicate"}
                    className="p-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={deleteSelected}
                    title={isZh ? "删除 (Del)" : "Delete"}
                    className="p-1 rounded-md hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Quick Theme Presets */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  {isZh ? "配色方案" : "Color Theme"}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {DIAGRAM_THEME_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() =>
                        updateSelectedNode({
                          fill: p.fill,
                          stroke: p.stroke,
                          textColor: p.textColor,
                        })
                      }
                      title={isZh ? p.nameZh : p.nameEn}
                      style={{ backgroundColor: p.fill, borderColor: p.stroke }}
                      className="h-6 rounded-md border-2 hover:scale-105 transition-transform cursor-pointer"
                    />
                  ))}
                </div>
              </div>

              {/* Independent Fill / Stroke / Text Color */}
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] cursor-pointer">
                  <span className="text-[10px] text-[var(--text-muted)]">{isZh ? "填充" : "Fill"}</span>
                  <input
                    type="color"
                    value={selectedNode.fill.startsWith("#") ? selectedNode.fill : "#ffffff"}
                    onChange={(e) => updateSelectedNode({ fill: e.target.value })}
                    className="w-6 h-4 border-0 bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] cursor-pointer">
                  <span className="text-[10px] text-[var(--text-muted)]">{isZh ? "边框" : "Stroke"}</span>
                  <input
                    type="color"
                    value={selectedNode.stroke.startsWith("#") ? selectedNode.stroke : "#334155"}
                    onChange={(e) => updateSelectedNode({ stroke: e.target.value })}
                    className="w-6 h-4 border-0 bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] cursor-pointer">
                  <span className="text-[10px] text-[var(--text-muted)]">{isZh ? "文字" : "Text"}</span>
                  <input
                    type="color"
                    value={selectedNode.textColor.startsWith("#") ? selectedNode.textColor : "#0f172a"}
                    onChange={(e) => updateSelectedNode({ textColor: e.target.value })}
                    className="w-6 h-4 border-0 bg-transparent cursor-pointer"
                  />
                </label>
              </div>

              {/* Typography Controls: Font Family, Size, B/I/U, Alignment */}
              <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  {isZh ? "字体与排版" : "Typography"}
                </div>

                {/* Font Family */}
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: "sans", zh: "无衬线", en: "Sans" },
                      { id: "mono", zh: "等宽码", en: "Mono" },
                      { id: "serif", zh: "宋体/衬线", en: "Serif" },
                    ] as { id: DiagramFontFamily; zh: string; en: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => updateSelectedNode({ fontFamily: f.id })}
                      className={`py-1 rounded-lg border text-[10px] cursor-pointer ${
                        (selectedNode.fontFamily ?? "sans") === f.id
                          ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-medium"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {isZh ? f.zh : f.en}
                    </button>
                  ))}
                </div>

                {/* Font Size + B / I / U */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        updateSelectedNode({
                          fontSize: Math.max(10, selectedNode.fontSize - 1),
                        })
                      }
                      className="w-6 h-6 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer font-bold"
                    >
                      -
                    </button>
                    <span className="font-mono text-[11px] w-7 text-center text-[var(--text-primary)]">
                      {selectedNode.fontSize}
                    </span>
                    <button
                      onClick={() =>
                        updateSelectedNode({
                          fontSize: Math.min(36, selectedNode.fontSize + 1),
                        })
                      }
                      className="w-6 h-6 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer font-bold"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        updateSelectedNode({
                          fontWeight: selectedNode.fontWeight === "bold" ? "normal" : "bold",
                        })
                      }
                      title={isZh ? "加粗" : "Bold"}
                      className={`p-1.5 rounded-md border cursor-pointer ${
                        selectedNode.fontWeight === "bold"
                          ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <Bold className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => updateSelectedNode({ fontItalic: !selectedNode.fontItalic })}
                      title={isZh ? "斜体" : "Italic"}
                      className={`p-1.5 rounded-md border cursor-pointer ${
                        selectedNode.fontItalic
                          ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <Italic className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() =>
                        updateSelectedNode({ fontUnderline: !selectedNode.fontUnderline })
                      }
                      title={isZh ? "下划线" : "Underline"}
                      className={`p-1.5 rounded-md border cursor-pointer ${
                        selectedNode.fontUnderline
                          ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <Underline className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Text Alignment */}
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: "left", icon: <AlignLeft className="w-3.5 h-3.5" />, label: "左" },
                      { id: "center", icon: <AlignCenter className="w-3.5 h-3.5" />, label: "中" },
                      { id: "right", icon: <AlignRight className="w-3.5 h-3.5" />, label: "右" },
                    ] as { id: DiagramTextAlign; icon: React.ReactNode; label: string }[]
                  ).map((al) => (
                    <button
                      key={al.id}
                      onClick={() => updateSelectedNode({ textAlign: al.id })}
                      className={`flex items-center justify-center py-1 rounded-lg border cursor-pointer ${
                        (selectedNode.textAlign ?? "center") === al.id
                          ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {al.icon}
                    </button>
                  ))}
                </div>
              </div>

              {/* Border Style & Width */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                <button
                  onClick={() => updateSelectedNode({ dashed: !selectedNode.dashed })}
                  className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${
                    selectedNode.dashed
                      ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]"
                      : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isZh ? "虚线框" : "Dashed"}
                </button>
                <div className="flex items-center gap-1.5 flex-1">
                  <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                    {isZh ? "线宽" : "W"}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={4.5}
                    step={0.5}
                    value={selectedNode.strokeWidth}
                    onChange={(e) => updateSelectedNode({ strokeWidth: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] cursor-pointer"
                  />
                </div>
              </div>

              {/* Z-Order */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => changeZOrder("front")}
                  className="flex items-center justify-center gap-1 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5" />
                  <span>{isZh ? "置于顶层" : "Front"}</span>
                </button>
                <button
                  onClick={() => changeZOrder("back")}
                  className="flex items-center justify-center gap-1 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  <span>{isZh ? "置于底层" : "Back"}</span>
                </button>
              </div>
            </>
          )}

          {selectedEdge && selectedEdgeMarkers && (
            <>
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  {isZh ? "连线与消息箭线" : "Connector Style"}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={reverseSelectedEdge}
                    title={isZh ? "翻转箭头方向" : "Reverse direction"}
                    className="p-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={deleteSelected}
                    title={isZh ? "删除 (Del)" : "Delete"}
                    className="p-1 rounded-md hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* 8 Quick UML / Sequence Edge Presets */}
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  {isZh ? "常用连线预设（一键切换）" : "Quick Connector Presets"}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {EDGE_STYLE_PRESETS.map((pr) => (
                    <button
                      key={pr.id}
                      onClick={() =>
                        updateSelectedEdge({
                          routing: pr.routing,
                          lineStyle: pr.lineStyle,
                          dashed: pr.lineStyle === "dashed",
                          startMarker: pr.startMarker,
                          endMarker: pr.endMarker,
                          ...(pr.color ? { color: pr.color } : {}),
                        })
                      }
                      className="px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[10px] text-left truncate cursor-pointer transition-colors"
                    >
                      {isZh ? pr.nameZh : pr.nameEn}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4 Routing Modes */}
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  {isZh ? "路由方式" : "Routing"}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: "orthogonal", zh: "正交", en: "Ortho", icon: <CornerDownRight className="w-3 h-3" /> },
                      { id: "horizontal", zh: "水平", en: "Seq", icon: <MoveRight className="w-3 h-3" /> },
                      { id: "straight", zh: "直线", en: "Line", icon: <Minus className="w-3 h-3" /> },
                      { id: "curved", zh: "曲线", en: "Curve", icon: <Spline className="w-3 h-3" /> },
                    ] as { id: EdgeRouting; zh: string; en: string; icon: React.ReactNode }[]
                  ).map((rt) => (
                    <button
                      key={rt.id}
                      onClick={() => updateSelectedEdge({ routing: rt.id })}
                      className={`flex flex-col items-center gap-0.5 py-1 rounded-lg border text-[10px] cursor-pointer ${
                        selectedEdge.routing === rt.id
                          ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {rt.icon}
                      <span>{isZh ? rt.zh : rt.en}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 4 Line Styles */}
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  {isZh ? "线型" : "Line Style"}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: "solid", zh: "实线", en: "Solid" },
                      { id: "dashed", zh: "虚线", en: "Dash" },
                      { id: "dotted", zh: "点线", en: "Dot" },
                      { id: "double", zh: "双线", en: "Double" },
                    ] as { id: EdgeLineStyle; zh: string; en: string }[]
                  ).map((ls) => (
                    <button
                      key={ls.id}
                      onClick={() =>
                        updateSelectedEdge({
                          lineStyle: ls.id,
                          dashed: ls.id === "dashed",
                        })
                      }
                      className={`py-1 rounded-lg border text-[10px] cursor-pointer ${
                        selectedEdgeLineStyle === ls.id
                          ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-medium"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {isZh ? ls.zh : ls.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Independent Start & End Marker Selectors (7 UML/Sequence markers!) */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="space-y-0.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {isZh ? "起点端头" : "Start Marker"}
                  </div>
                  <select
                    value={selectedEdgeMarkers.start}
                    onChange={(e) =>
                      updateSelectedEdge({ startMarker: e.target.value as MarkerType })
                    }
                    className="w-full rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] px-1.5 py-1 text-[10px] text-[var(--text-primary)] outline-none"
                  >
                    {MARKER_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {isZh ? m.zh : m.en}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-0.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {isZh ? "终点端头" : "End Marker"}
                  </div>
                  <select
                    value={selectedEdgeMarkers.end}
                    onChange={(e) =>
                      updateSelectedEdge({ endMarker: e.target.value as MarkerType })
                    }
                    className="w-full rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] px-1.5 py-1 text-[10px] text-[var(--text-primary)] outline-none"
                  >
                    {MARKER_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {isZh ? m.zh : m.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Line Color & Width */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    {EDGE_COLORS.map((c) => (
                      <button
                        key={c}
                        onClick={() => updateSelectedEdge({ color: c })}
                        style={{ backgroundColor: c }}
                        className={`w-4 h-4 rounded-full border border-black/15 cursor-pointer ${
                          selectedEdge.color === c ? "ring-2 ring-offset-1 ring-[var(--accent)]" : ""
                        }`}
                      />
                    ))}
                  </div>
                  <input
                    type="color"
                    value={selectedEdge.color}
                    onChange={(e) => updateSelectedEdge({ color: e.target.value })}
                    className="w-5 h-5 border-0 bg-transparent cursor-pointer"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {isZh ? "线宽" : "Width"}
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={4.5}
                    step={0.3}
                    value={selectedEdge.strokeWidth}
                    onChange={(e) => updateSelectedEdge({ strokeWidth: Number(e.target.value) })}
                    className="flex-1 accent-[var(--accent)] cursor-pointer"
                  />
                </div>
              </div>

              {/* Edge Label & Label Typography */}
              <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  {isZh ? "消息 / 协议文字" : "Edge Label"}
                </div>
                <input
                  type="text"
                  value={selectedEdge.label || ""}
                  onChange={(e) => updateSelectedEdge({ label: e.target.value }, false)}
                  placeholder={isZh ? "如 1. gRPC / TCP 下单..." : "e.g. HTTP/2..."}
                  className="w-full px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    {(["sans", "mono"] as DiagramFontFamily[]).map((f) => (
                      <button
                        key={f}
                        onClick={() => updateSelectedEdge({ labelFontFamily: f })}
                        className={`px-2 py-0.5 rounded-md border text-[10px] cursor-pointer ${
                          (selectedEdge.labelFontFamily ?? "sans") === f
                            ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]"
                            : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {f === "mono" ? "等宽" : "默认"}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        updateSelectedEdge({
                          labelFontSize: Math.max(9, (selectedEdge.labelFontSize ?? 11.5) - 1),
                        })
                      }
                      className="w-5 h-5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[10px] cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-mono text-[10px] w-6 text-center">
                      {Math.round(selectedEdge.labelFontSize ?? 11.5)}
                    </span>
                    <button
                      onClick={() =>
                        updateSelectedEdge({
                          labelFontSize: Math.min(22, (selectedEdge.labelFontSize ?? 11.5) + 1),
                        })
                      }
                      className="w-5 h-5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[10px] cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </aside>
      )}

      {/* Floating Ghost Preview while dragging a UML / Architecture shape from the palette */}
      {draggingPalette?.active && (
        <div
          style={{
            position: "fixed",
            left: draggingPalette.clientX,
            top: draggingPalette.clientY,
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
          }}
          className="z-[90] px-3 py-2 rounded-xl bg-[var(--bg-surface)]/95 border-2 border-[var(--accent)] shadow-2xl flex flex-col items-center gap-1 min-w-[110px] backdrop-blur-sm"
        >
          <div
            className="w-[88px]"
            dangerouslySetInnerHTML={{ __html: renderMiniShapeIcon(draggingPalette.tpl) }}
          />
          <span className="text-[11px] font-medium text-[var(--accent)] whitespace-nowrap">
            {isZh ? draggingPalette.tpl.nameZh : draggingPalette.tpl.nameEn}
          </span>
        </div>
      )}
    </>
  );
};
