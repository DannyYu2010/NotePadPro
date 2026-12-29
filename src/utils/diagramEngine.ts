// Pure TypeScript Diagram Engine for NotePadPro Whiteboard (Scheme A+)
// Zero external dependencies, 100% MIT original code & vector geometry.

import {
  exportStrokesToSvg,
  type InkStroke,
  type WhiteboardImage,
  type WhiteboardSticky,
  type WhiteboardText,
} from "./inkEngine";

export type DiagramNodeKind =
  // Sequence / Message Flow
  | "lifeline"
  | "lifelineActor"
  | "activation"
  | "seqFrame"
  | "seqDestroy"
  // Architecture & Infra
  | "container"
  | "swimlaneH"
  | "swimlaneV"
  | "service"
  | "gateway"
  | "loadBalancer"
  | "cluster"
  | "cache"
  | "queue"
  | "eventBus"
  | "cylinder"
  | "storage"
  | "server"
  | "firewall"
  | "browser"
  | "mobile"
  | "cloud"
  // Flowchart & Basic
  | "roundRect"
  | "rect"
  | "diamond"
  | "pill"
  | "parallelogram"
  | "subprocess"
  | "document"
  | "hexagon"
  | "delay"
  | "trapezoid"
  | "manualInput"
  | "circle"
  | "triangle"
  | "textBox"
  | "callout"
  // UML & State
  | "actor"
  | "umlClass"
  | "umlInterface"
  | "umlPackage"
  | "component"
  | "useCase"
  | "stateStart"
  | "stateEnd"
  | "forkJoin"
  | "note";

export type ShapeCategory = "sequence" | "arch" | "flow" | "uml";
export type PortSide = "top" | "right" | "bottom" | "left" | "spine";
export type EdgeRouting = "orthogonal" | "horizontal" | "straight" | "curved";
export type EdgeLineStyle = "solid" | "dashed" | "dotted" | "double";
export type MarkerType =
  | "none"
  | "filledArrow"
  | "openArrow"
  | "hollowTriangle"
  | "hollowDiamond"
  | "filledDiamond"
  | "circle";
export type ArrowStyle = "end" | "both" | "none"; // legacy compat
export type DiagramFontFamily = "sans" | "mono" | "serif";
export type DiagramTextAlign = "left" | "center" | "right";

export interface DiagramNode {
  id: string;
  kind: DiagramNodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sublabel?: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dashed?: boolean;
  textColor: string;
  fontSize: number;
  fontWeight?: "normal" | "bold";
  fontItalic?: boolean;
  fontUnderline?: boolean;
  fontFamily?: DiagramFontFamily;
  textAlign?: DiagramTextAlign;
  radius?: number;
  opacity?: number;
  zIndex?: number;
}

export interface DiagramEdge {
  id: string;
  fromNodeId?: string;
  fromPort?: PortSide;
  fromRatio?: number; // 0..1 along vertical lifeline spine or edge
  fromX: number;
  fromY: number;
  toNodeId?: string;
  toPort?: PortSide;
  toRatio?: number;
  toX: number;
  toY: number;
  routing: EdgeRouting;
  arrow: ArrowStyle; // legacy fallback
  startMarker?: MarkerType;
  endMarker?: MarkerType;
  lineStyle?: EdgeLineStyle;
  color: string;
  strokeWidth: number;
  dashed?: boolean; // legacy fallback
  label?: string;
  labelFontSize?: number;
  labelColor?: string;
  labelFontFamily?: DiagramFontFamily;
  midOffset?: number;
}

export interface ShapeTemplate {
  kind: DiagramNodeKind;
  category: ShapeCategory;
  nameZh: string;
  nameEn: string;
  defaultW: number;
  defaultH: number;
  defaultLabelZh: string;
  defaultLabelEn: string;
  defaultSublabelZh?: string;
  defaultSublabelEn?: string;
  fill: string;
  stroke: string;
  textColor: string;
  dashed?: boolean;
  zIndex?: number;
}

export interface DiagramThemePreset {
  id: string;
  nameZh: string;
  nameEn: string;
  fill: string;
  stroke: string;
  textColor: string;
}

export interface EdgeStylePreset {
  id: string;
  nameZh: string;
  nameEn: string;
  routing: EdgeRouting;
  lineStyle: EdgeLineStyle;
  startMarker: MarkerType;
  endMarker: MarkerType;
  color?: string;
}

export const DIAGRAM_THEME_PRESETS: DiagramThemePreset[] = [
  { id: "blue", nameZh: "科技蓝", nameEn: "Blue", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { id: "teal", nameZh: "架构青", nameEn: "Teal", fill: "#ecfeff", stroke: "#0891b2", textColor: "#164e63" },
  { id: "green", nameZh: "服务绿", nameEn: "Green", fill: "#ecfdf5", stroke: "#059669", textColor: "#064e3b" },
  { id: "amber", nameZh: "网关橙", nameEn: "Amber", fill: "#fff7ed", stroke: "#ea580c", textColor: "#7c2d12" },
  { id: "violet", nameZh: "核心紫", nameEn: "Violet", fill: "#f5f3ff", stroke: "#7c3aed", textColor: "#4c1d95" },
  { id: "rose", nameZh: "告警红", nameEn: "Rose", fill: "#fff1f2", stroke: "#e11d48", textColor: "#881337" },
  { id: "slate", nameZh: "极简灰", nameEn: "Slate", fill: "#f8fafc", stroke: "#475569", textColor: "#0f172a" },
  { id: "dark", nameZh: "深邃黑", nameEn: "Dark", fill: "#1e293b", stroke: "#0f172a", textColor: "#f8fafc" },
];

export const EDGE_STYLE_PRESETS: EdgeStylePreset[] = [
  { id: "sync", nameZh: "同步调用", nameEn: "Sync Call", routing: "horizontal", lineStyle: "solid", startMarker: "none", endMarker: "filledArrow", color: "#1e293b" },
  { id: "async", nameZh: "异步消息", nameEn: "Async Msg", routing: "horizontal", lineStyle: "solid", startMarker: "none", endMarker: "openArrow", color: "#2563eb" },
  { id: "reply", nameZh: "返回虚线", nameEn: "Reply", routing: "horizontal", lineStyle: "dashed", startMarker: "none", endMarker: "openArrow", color: "#475569" },
  { id: "ortho", nameZh: "正交指向", nameEn: "Orthogonal", routing: "orthogonal", lineStyle: "solid", startMarker: "none", endMarker: "filledArrow" },
  { id: "duplex", nameZh: "双向通道", nameEn: "Duplex", routing: "orthogonal", lineStyle: "double", startMarker: "filledArrow", endMarker: "filledArrow", color: "#0891b2" },
  { id: "extends", nameZh: "UML 继承", nameEn: "Extends", routing: "orthogonal", lineStyle: "solid", startMarker: "none", endMarker: "hollowTriangle", color: "#334155" },
  { id: "implements", nameZh: "UML 实现", nameEn: "Implements", routing: "orthogonal", lineStyle: "dashed", startMarker: "none", endMarker: "hollowTriangle", color: "#334155" },
  { id: "compose", nameZh: "UML 组合", nameEn: "Composition", routing: "orthogonal", lineStyle: "solid", startMarker: "filledDiamond", endMarker: "none", color: "#334155" },
];

export const SHAPE_LIBRARY: ShapeTemplate[] = [
  // 1. Sequence / Message Flow Diagram
  { kind: "lifeline", category: "sequence", nameZh: "时序生命线", nameEn: "Lifeline", defaultW: 132, defaultH: 320, defaultLabelZh: "接入网关", defaultLabelEn: "Gateway", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { kind: "lifelineActor", category: "sequence", nameZh: "角色生命线", nameEn: "Actor Lifeline", defaultW: 108, defaultH: 320, defaultLabelZh: "客户端 / 用户", defaultLabelEn: "Client", fill: "#f8fafc", stroke: "#334155", textColor: "#0f172a" },
  { kind: "activation", category: "sequence", nameZh: "激活执行条", nameEn: "Activation", defaultW: 16, defaultH: 84, defaultLabelZh: "", defaultLabelEn: "", fill: "#dbeafe", stroke: "#2563eb", textColor: "#1e3a8a", zIndex: 5 },
  { kind: "seqFrame", category: "sequence", nameZh: "交互片段框", nameEn: "Alt / Loop", defaultW: 360, defaultH: 150, defaultLabelZh: "alt [风控通过]", defaultLabelEn: "alt [valid]", fill: "rgba(248,250,252,0.45)", stroke: "#64748b", textColor: "#334155", dashed: true, zIndex: -5 },
  { kind: "seqDestroy", category: "sequence", nameZh: "销毁标记 ×", nameEn: "Destroy ×", defaultW: 32, defaultH: 32, defaultLabelZh: "", defaultLabelEn: "", fill: "transparent", stroke: "#e11d48", textColor: "#e11d48", zIndex: 6 },

  // 2. System Architecture & Distributed Infra
  { kind: "container", category: "arch", nameZh: "系统分组框", nameEn: "Group / VPC", defaultW: 360, defaultH: 220, defaultLabelZh: "接入网关层 / VPC", defaultLabelEn: "Service Group", fill: "rgba(241,245,249,0.55)", stroke: "#64748b", textColor: "#334155", dashed: true, zIndex: -10 },
  { kind: "swimlaneH", category: "arch", nameZh: "横向泳道", nameEn: "H-Swimlane", defaultW: 440, defaultH: 150, defaultLabelZh: "泳道名称", defaultLabelEn: "Swimlane", fill: "rgba(248,250,252,0.7)", stroke: "#475569", textColor: "#1e293b", zIndex: -10 },
  { kind: "swimlaneV", category: "arch", nameZh: "纵向泳道", nameEn: "V-Swimlane", defaultW: 210, defaultH: 340, defaultLabelZh: "阶段 / 角色", defaultLabelEn: "Phase / Role", fill: "rgba(248,250,252,0.7)", stroke: "#475569", textColor: "#1e293b", zIndex: -10 },
  { kind: "service", category: "arch", nameZh: "微服务卡片", nameEn: "Microservice", defaultW: 176, defaultH: 76, defaultLabelZh: "OrderService", defaultLabelEn: "OrderService", defaultSublabelZh: "gRPC · 无状态集群", defaultSublabelEn: "gRPC · Stateless", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { kind: "gateway", category: "arch", nameZh: "API 网关", nameEn: "API Gateway", defaultW: 164, defaultH: 68, defaultLabelZh: "API Gateway", defaultLabelEn: "API Gateway", defaultSublabelZh: "TLS / 鉴权 / 限流", defaultSublabelEn: "TLS / Auth / Limit", fill: "#fff7ed", stroke: "#ea580c", textColor: "#7c2d12" },
  { kind: "loadBalancer", category: "arch", nameZh: "负载均衡", nameEn: "Load Balancer", defaultW: 156, defaultH: 66, defaultLabelZh: "Nginx / SLB", defaultLabelEn: "Load Balancer", defaultSublabelZh: "L4 / L7 分发", defaultSublabelEn: "L4 / L7", fill: "#ecfeff", stroke: "#0891b2", textColor: "#164e63" },
  { kind: "cluster", category: "arch", nameZh: "集群 / 副本组", nameEn: "Cluster", defaultW: 168, defaultH: 78, defaultLabelZh: "核心节点集群", defaultLabelEn: "Core Cluster", defaultSublabelZh: "3 节点主备", defaultSublabelEn: "3x Replicas", fill: "#eff6ff", stroke: "#1d4ed8", textColor: "#1e3a8a" },
  { kind: "cache", category: "arch", nameZh: "缓存 / Redis", nameEn: "Redis Cache", defaultW: 138, defaultH: 68, defaultLabelZh: "Redis Cache", defaultLabelEn: "Redis Cache", fill: "#fff1f2", stroke: "#e11d48", textColor: "#881337" },
  { kind: "queue", category: "arch", nameZh: "消息队列", nameEn: "Message Queue", defaultW: 154, defaultH: 56, defaultLabelZh: "Kafka / MQ", defaultLabelEn: "Message Queue", fill: "#ecfeff", stroke: "#0891b2", textColor: "#164e63" },
  { kind: "eventBus", category: "arch", nameZh: "事件总线", nameEn: "Event Bus", defaultW: 176, defaultH: 50, defaultLabelZh: "TCP / Event Bus", defaultLabelEn: "Event Bus", fill: "#f5f3ff", stroke: "#7c3aed", textColor: "#4c1d95" },
  { kind: "cylinder", category: "arch", nameZh: "数据库", nameEn: "Database", defaultW: 120, defaultH: 82, defaultLabelZh: "MySQL / DB", defaultLabelEn: "Database", fill: "#f5f3ff", stroke: "#7c3aed", textColor: "#4c1d95" },
  { kind: "storage", category: "arch", nameZh: "对象存储", nameEn: "Object Storage", defaultW: 142, defaultH: 74, defaultLabelZh: "OSS / S3", defaultLabelEn: "Object Storage", fill: "#ecfdf5", stroke: "#059669", textColor: "#064e3b" },
  { kind: "server", category: "arch", nameZh: "物理服务器", nameEn: "Server", defaultW: 146, defaultH: 76, defaultLabelZh: "Core Node", defaultLabelEn: "Server Node", fill: "#f8fafc", stroke: "#334155", textColor: "#0f172a" },
  { kind: "firewall", category: "arch", nameZh: "防火墙 / DMZ", nameEn: "Firewall", defaultW: 138, defaultH: 68, defaultLabelZh: "WAF / 防火墙", defaultLabelEn: "Firewall", fill: "#fff1f2", stroke: "#dc2626", textColor: "#7f1d1d" },
  { kind: "browser", category: "arch", nameZh: "Web 客户端", nameEn: "Web Client", defaultW: 154, defaultH: 82, defaultLabelZh: "Web 前端", defaultLabelEn: "Web Client", fill: "#f8fafc", stroke: "#2563eb", textColor: "#1e293b" },
  { kind: "mobile", category: "arch", nameZh: "移动 App", nameEn: "Mobile App", defaultW: 94, defaultH: 132, defaultLabelZh: "移动终端", defaultLabelEn: "Mobile App", fill: "#f8fafc", stroke: "#334155", textColor: "#0f172a" },
  { kind: "cloud", category: "arch", nameZh: "云端 / 公网", nameEn: "Cloud", defaultW: 156, defaultH: 86, defaultLabelZh: "云服务 / 公网", defaultLabelEn: "Cloud / Internet", fill: "#f0f9ff", stroke: "#0284c7", textColor: "#0c4a6e" },

  // 3. Flowchart & Basic Shapes
  { kind: "roundRect", category: "flow", nameZh: "圆角步骤", nameEn: "Process", defaultW: 150, defaultH: 60, defaultLabelZh: "处理步骤", defaultLabelEn: "Process", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { kind: "rect", category: "flow", nameZh: "直角矩形", nameEn: "Rectangle", defaultW: 150, defaultH: 60, defaultLabelZh: "模块节点", defaultLabelEn: "Module", fill: "#f8fafc", stroke: "#475569", textColor: "#0f172a" },
  { kind: "diamond", category: "flow", nameZh: "条件判断", nameEn: "Decision", defaultW: 140, defaultH: 84, defaultLabelZh: "条件判断?", defaultLabelEn: "Condition?", fill: "#fff7ed", stroke: "#ea580c", textColor: "#7c2d12" },
  { kind: "pill", category: "flow", nameZh: "开始 / 结束", nameEn: "Start / End", defaultW: 136, defaultH: 48, defaultLabelZh: "开始", defaultLabelEn: "Start", fill: "#ecfdf5", stroke: "#059669", textColor: "#064e3b" },
  { kind: "parallelogram", category: "flow", nameZh: "输入 / 输出", nameEn: "Data I/O", defaultW: 156, defaultH: 58, defaultLabelZh: "输入 / 输出", defaultLabelEn: "Input / Output", fill: "#ecfeff", stroke: "#0891b2", textColor: "#164e63" },
  { kind: "subprocess", category: "flow", nameZh: "子流程", nameEn: "Subprocess", defaultW: 156, defaultH: 60, defaultLabelZh: "调用子流程", defaultLabelEn: "Subprocess", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { kind: "document", category: "flow", nameZh: "文档 / 报文", nameEn: "Document", defaultW: 144, defaultH: 72, defaultLabelZh: "配置 / 报文", defaultLabelEn: "Document", fill: "#fefce8", stroke: "#ca8a04", textColor: "#713f12" },
  { kind: "hexagon", category: "flow", nameZh: "预处理", nameEn: "Preparation", defaultW: 148, defaultH: 64, defaultLabelZh: "预处理", defaultLabelEn: "Prepare", fill: "#f5f3ff", stroke: "#7c3aed", textColor: "#4c1d95" },
  { kind: "delay", category: "flow", nameZh: "等待 / 延迟", nameEn: "Delay", defaultW: 142, defaultH: 56, defaultLabelZh: "等待超时", defaultLabelEn: "Delay", fill: "#fff7ed", stroke: "#d97706", textColor: "#78350f" },
  { kind: "trapezoid", category: "flow", nameZh: "人工操作", nameEn: "Manual Op", defaultW: 150, defaultH: 58, defaultLabelZh: "人工复核", defaultLabelEn: "Manual", fill: "#fdf2f8", stroke: "#db2777", textColor: "#831843" },
  { kind: "manualInput", category: "flow", nameZh: "手工输入", nameEn: "Manual Input", defaultW: 150, defaultH: 60, defaultLabelZh: "参数录入", defaultLabelEn: "Input", fill: "#f0f9ff", stroke: "#0284c7", textColor: "#0c4a6e" },
  { kind: "circle", category: "flow", nameZh: "圆形节点", nameEn: "Circle", defaultW: 68, defaultH: 68, defaultLabelZh: "节点", defaultLabelEn: "Node", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { kind: "triangle", category: "flow", nameZh: "三角形", nameEn: "Triangle", defaultW: 96, defaultH: 82, defaultLabelZh: "分流", defaultLabelEn: "Split", fill: "#fefce8", stroke: "#ca8a04", textColor: "#713f12" },
  { kind: "textBox", category: "flow", nameZh: "纯文本标题", nameEn: "Text Label", defaultW: 168, defaultH: 38, defaultLabelZh: "架构说明标题", defaultLabelEn: "Diagram Title", fill: "transparent", stroke: "transparent", textColor: "#0f172a" },
  { kind: "callout", category: "flow", nameZh: "说明气泡", nameEn: "Callout", defaultW: 164, defaultH: 72, defaultLabelZh: "关键说明", defaultLabelEn: "Callout", fill: "#fff7ed", stroke: "#ea580c", textColor: "#7c2d12" },

  // 4. UML Class / Use Case / State Machine
  { kind: "actor", category: "uml", nameZh: "用户 / 角色", nameEn: "Actor", defaultW: 84, defaultH: 98, defaultLabelZh: "用户", defaultLabelEn: "Actor", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e293b" },
  { kind: "umlClass", category: "uml", nameZh: "UML 类框", nameEn: "UML Class", defaultW: 196, defaultH: 118, defaultLabelZh: "GatewaySession", defaultLabelEn: "GatewaySession", defaultSublabelZh: "+ sessionId: u64\n+ userId: u32\n---\n+ dispatch(frame)", defaultSublabelEn: "+ sessionId: u64\n+ userId: u32\n---\n+ dispatch(frame)", fill: "#ffffff", stroke: "#334155", textColor: "#0f172a" },
  { kind: "umlInterface", category: "uml", nameZh: "UML 接口", nameEn: "UML Interface", defaultW: 192, defaultH: 112, defaultLabelZh: "«interface»\nIRouter", defaultLabelEn: "«interface»\nIRouter", defaultSublabelZh: "+ route(msg): Result\n+ onHeartbeat()", defaultSublabelEn: "+ route(msg): Result\n+ onHeartbeat()", fill: "#f5f3ff", stroke: "#7c3aed", textColor: "#4c1d95" },
  { kind: "umlPackage", category: "uml", nameZh: "UML 包", nameEn: "UML Package", defaultW: 260, defaultH: 170, defaultLabelZh: "gateway::protocol", defaultLabelEn: "pkg::core", fill: "rgba(248,250,252,0.7)", stroke: "#475569", textColor: "#1e293b", zIndex: -8 },
  { kind: "component", category: "uml", nameZh: "UML 组件", nameEn: "Component", defaultW: 164, defaultH: 74, defaultLabelZh: "«component»\n路由引擎", defaultLabelEn: "«component»\nRouter", fill: "#ecfdf5", stroke: "#059669", textColor: "#064e3b" },
  { kind: "useCase", category: "uml", nameZh: "UML 用例", nameEn: "Use Case", defaultW: 152, defaultH: 66, defaultLabelZh: "极速委托下单", defaultLabelEn: "Place Order", fill: "#eff6ff", stroke: "#2563eb", textColor: "#1e3a8a" },
  { kind: "stateStart", category: "uml", nameZh: "状态起点 ●", nameEn: "Initial State", defaultW: 30, defaultH: 30, defaultLabelZh: "", defaultLabelEn: "", fill: "#0f172a", stroke: "#0f172a", textColor: "#0f172a" },
  { kind: "stateEnd", category: "uml", nameZh: "状态终点 ◉", nameEn: "Final State", defaultW: 34, defaultH: 34, defaultLabelZh: "", defaultLabelEn: "", fill: "#0f172a", stroke: "#0f172a", textColor: "#0f172a" },
  { kind: "forkJoin", category: "uml", nameZh: "并发分叉条", nameEn: "Fork / Join", defaultW: 150, defaultH: 10, defaultLabelZh: "", defaultLabelEn: "", fill: "#1e293b", stroke: "#0f172a", textColor: "#0f172a" },
  { kind: "note", category: "uml", nameZh: "折角注释", nameEn: "UML Note", defaultW: 168, defaultH: 82, defaultLabelZh: "设计备注：\n支持主备毫秒级切换", defaultLabelEn: "Design Note:\nSub-ms failover", fill: "#fef9c3", stroke: "#ca8a04", textColor: "#713f12" },
];

export function isLifelineKind(kind: DiagramNodeKind): boolean {
  return kind === "lifeline" || kind === "lifelineActor";
}

export function getLifelineHeaderHeight(node: DiagramNode): number {
  return node.kind === "lifelineActor" ? 72 : 44;
}

export function resolveFontFamilyCss(fam?: DiagramFontFamily): string {
  if (fam === "mono") {
    return "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
  }
  if (fam === "serif") {
    return "'Songti SC', 'Noto Serif SC', Georgia, 'Times New Roman', serif";
  }
  return "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif";
}

export function resolveEdgeLineStyle(edge: DiagramEdge): EdgeLineStyle {
  if (edge.lineStyle) return edge.lineStyle;
  return edge.dashed ? "dashed" : "solid";
}

export function resolveEdgeMarkers(edge: DiagramEdge): { start: MarkerType; end: MarkerType } {
  if (edge.startMarker !== undefined || edge.endMarker !== undefined) {
    return {
      start: edge.startMarker ?? "none",
      end: edge.endMarker ?? "none",
    };
  }
  if (edge.arrow === "both") return { start: "filledArrow", end: "filledArrow" };
  if (edge.arrow === "none") return { start: "none", end: "none" };
  return { start: "none", end: "filledArrow" };
}

export function createNodeFromTemplate(
  tpl: ShapeTemplate,
  cx: number,
  cy: number,
  isZh: boolean
): DiagramNode {
  const boldKinds: DiagramNodeKind[] = [
    "container",
    "swimlaneH",
    "swimlaneV",
    "service",
    "gateway",
    "loadBalancer",
    "cluster",
    "umlClass",
    "umlInterface",
    "umlPackage",
    "lifeline",
    "seqFrame",
  ];
  return {
    id: `dn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind: tpl.kind,
    x: Math.round(cx - tpl.defaultW / 2),
    y: Math.round(cy - tpl.defaultH / 2),
    w: tpl.defaultW,
    h: tpl.defaultH,
    label: isZh ? tpl.defaultLabelZh : tpl.defaultLabelEn,
    sublabel: isZh ? tpl.defaultSublabelZh : tpl.defaultSublabelEn,
    fill: tpl.fill,
    stroke: tpl.stroke,
    strokeWidth: tpl.kind === "textBox" ? 0 : 1.8,
    dashed: tpl.dashed,
    textColor: tpl.textColor,
    fontSize: tpl.kind === "textBox" ? 16 : 13,
    fontWeight: boldKinds.includes(tpl.kind) ? "bold" : "normal",
    fontItalic: false,
    fontUnderline: false,
    fontFamily: "sans",
    textAlign: "center",
    radius:
      tpl.kind === "roundRect" ||
      tpl.kind === "service" ||
      tpl.kind === "gateway" ||
      tpl.kind === "loadBalancer" ||
      tpl.kind === "cluster"
        ? 10
        : 4,
    opacity: 1,
    zIndex: tpl.zIndex ?? 0,
  };
}

export function getNodePortPoint(
  node: DiagramNode,
  side: PortSide,
  ratio = 0.5
): { x: number; y: number } {
  const r = Math.min(Math.max(ratio, 0.04), 0.96);
  if (isLifelineKind(node.kind) && (side === "spine" || side === "left" || side === "right")) {
    const headH = getLifelineHeaderHeight(node);
    const spineH = Math.max(24, node.h - headH);
    return {
      x: node.x + node.w / 2,
      y: node.y + headH + spineH * r,
    };
  }
  switch (side) {
    case "top":
      return { x: node.x + node.w * r, y: node.y };
    case "right":
      return { x: node.x + node.w, y: node.y + node.h * r };
    case "bottom":
      return { x: node.x + node.w * r, y: node.y + node.h };
    case "left":
      return { x: node.x, y: node.y + node.h * r };
    case "spine":
      return { x: node.x + node.w / 2, y: node.y + node.h * r };
  }
}

export function findNearestPort(
  nodes: DiagramNode[],
  wx: number,
  wy: number,
  excludeNodeId?: string,
  maxDist = 26,
  allowSelfLifeline = true
): { nodeId: string; port: PortSide; ratio: number; x: number; y: number } | null {
  let best: {
    nodeId: string;
    port: PortSide;
    ratio: number;
    x: number;
    y: number;
    dist: number;
  } | null = null;
  const sides: PortSide[] = ["top", "right", "bottom", "left"];

  for (const n of nodes) {
    const isSelf = n.id === excludeNodeId;
    if (isSelf && !(allowSelfLifeline && isLifelineKind(n.kind))) continue;

    // Lifelines accept arbitrary vertical Y attachment along their dashed spine!
    if (isLifelineKind(n.kind)) {
      const headH = getLifelineHeaderHeight(n);
      const spineX = n.x + n.w / 2;
      const spineTop = n.y + headH + 6;
      const spineBottom = n.y + n.h - 6;
      if (spineBottom > spineTop && wy >= spineTop - 16 && wy <= spineBottom + 16) {
        const clampedY = Math.min(Math.max(wy, spineTop), spineBottom);
        const d = Math.hypot(wx - spineX, wy - clampedY);
        const ratio = (clampedY - (n.y + headH)) / Math.max(1, n.h - headH);
        if (d <= maxDist + 8 && (!best || d < best.dist)) {
          best = { nodeId: n.id, port: "spine", ratio, x: spineX, y: clampedY, dist: d };
        }
      }
      if (isSelf) continue;
    }

    // Activation bars also allow snapping along left/right edges at cursor Y
    if (n.kind === "activation" && wy >= n.y - 10 && wy <= n.y + n.h + 10) {
      const clampedY = Math.min(Math.max(wy, n.y + 4), n.y + n.h - 4);
      const ratio = (clampedY - n.y) / Math.max(1, n.h);
      for (const side of ["left", "right"] as const) {
        const px = side === "left" ? n.x : n.x + n.w;
        const d = Math.hypot(wx - px, wy - clampedY);
        if (d <= maxDist && (!best || d < best.dist)) {
          best = { nodeId: n.id, port: side, ratio, x: px, y: clampedY, dist: d };
        }
      }
      continue;
    }

    for (const side of sides) {
      const pt = getNodePortPoint(n, side, 0.5);
      const d = Math.hypot(wx - pt.x, wy - pt.y);
      if (d <= maxDist && (!best || d < best.dist)) {
        best = { nodeId: n.id, port: side, ratio: 0.5, x: pt.x, y: pt.y, dist: d };
      }
    }
  }
  return best
    ? { nodeId: best.nodeId, port: best.port, ratio: best.ratio, x: best.x, y: best.y }
    : null;
}

export function resolveEdgeEndpoints(
  edge: DiagramEdge,
  nodeMap: Map<string, DiagramNode>
): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fromPort: PortSide;
  toPort: PortSide;
  isSelfCall: boolean;
} {
  let x1 = edge.fromX;
  let y1 = edge.fromY;
  let x2 = edge.toX;
  let y2 = edge.toY;
  const fromNode = edge.fromNodeId ? nodeMap.get(edge.fromNodeId) : undefined;
  const toNode = edge.toNodeId ? nodeMap.get(edge.toNodeId) : undefined;
  let fromPort: PortSide = edge.fromPort ?? "right";
  let toPort: PortSide = edge.toPort ?? "left";

  if (fromNode) {
    const p = getNodePortPoint(fromNode, fromPort, edge.fromRatio ?? 0.5);
    x1 = p.x;
    y1 = p.y;
  }
  if (toNode) {
    const p = getNodePortPoint(toNode, toPort, edge.toRatio ?? 0.5);
    x2 = p.x;
    y2 = p.y;
  }

  // Auto-resolve left/right direction for spine ports based on relative X
  if (fromPort === "spine") {
    fromPort = x2 >= x1 ? "right" : "left";
  }
  if (toPort === "spine") {
    toPort = x2 >= x1 ? "left" : "right";
  }

  const isSelfCall = Boolean(edge.fromNodeId && edge.fromNodeId === edge.toNodeId);
  return { x1, y1, x2, y2, fromPort, toPort, isSelfCall };
}

function portDir(port: PortSide): { dx: number; dy: number } {
  if (port === "right" || port === "spine") return { dx: 1, dy: 0 };
  if (port === "left") return { dx: -1, dy: 0 };
  if (port === "bottom") return { dx: 0, dy: 1 };
  return { dx: 0, dy: -1 };
}

export interface ComputedEdgeGeometry {
  pathD: string;
  points: { x: number; y: number }[];
  midX: number;
  midY: number;
  endAngle: number;
  startAngle: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isHorizontalMid: boolean;
}

export function computeEdgeGeometry(
  edge: DiagramEdge,
  nodeMap: Map<string, DiagramNode>
): ComputedEdgeGeometry {
  const { x1, y1, x2, y2, fromPort, toPort, isSelfCall } = resolveEdgeEndpoints(edge, nodeMap);
  const offset = edge.midOffset ?? 0;

  // UML Self-Call Loop (e.g. a lifeline calling itself)
  if (isSelfCall) {
    const loopW = Math.max(36, 52 + offset);
    const loopH = Math.max(28, Math.abs(y2 - y1) > 12 ? Math.abs(y2 - y1) : 34);
    const yEnd = y1 + loopH;
    const pts = [
      { x: x1, y: y1 },
      { x: x1 + loopW, y: y1 },
      { x: x1 + loopW, y: yEnd },
      { x: x1, y: yEnd },
    ];
    const pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${(x1 + loopW - 6).toFixed(1)} ${y1.toFixed(1)} Q ${(x1 + loopW).toFixed(1)} ${y1.toFixed(1)} ${(x1 + loopW).toFixed(1)} ${(y1 + 6).toFixed(1)} L ${(x1 + loopW).toFixed(1)} ${(yEnd - 6).toFixed(1)} Q ${(x1 + loopW).toFixed(1)} ${yEnd.toFixed(1)} ${(x1 + loopW - 6).toFixed(1)} ${yEnd.toFixed(1)} L ${x1.toFixed(1)} ${yEnd.toFixed(1)}`;
    return {
      pathD,
      points: pts,
      midX: x1 + loopW,
      midY: (y1 + yEnd) / 2,
      endAngle: Math.PI,
      startAngle: Math.PI,
      x1,
      y1,
      x2: x1,
      y2: yEnd,
      isHorizontalMid: false,
    };
  }

  // Sequence Diagram Horizontal Message Arrow (locks Y cleanly, midOffset shifts message Y!)
  if (edge.routing === "horizontal") {
    const hy = y1 + offset;
    const pts = [
      { x: x1, y: hy },
      { x: x2, y: hy },
    ];
    return {
      pathD: `M ${x1.toFixed(1)} ${hy.toFixed(1)} L ${x2.toFixed(1)} ${hy.toFixed(1)}`,
      points: pts,
      midX: (x1 + x2) / 2,
      midY: hy,
      endAngle: Math.atan2(0, x2 - x1),
      startAngle: Math.atan2(0, x1 - x2),
      x1,
      y1: hy,
      x2,
      y2: hy,
      isHorizontalMid: true,
    };
  }

  if (edge.routing === "straight") {
    const pts = [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ];
    return {
      pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      points: pts,
      midX: (x1 + x2) / 2,
      midY: (y1 + y2) / 2,
      endAngle: Math.atan2(y2 - y1, x2 - x1),
      startAngle: Math.atan2(y1 - y2, x1 - x2),
      x1,
      y1,
      x2,
      y2,
      isHorizontalMid: Math.abs(x2 - x1) >= Math.abs(y2 - y1),
    };
  }

  if (edge.routing === "curved") {
    const d1 = portDir(fromPort);
    const d2 = portDir(toPort);
    const dist = Math.max(42, Math.hypot(x2 - x1, y2 - y1) * 0.42);
    const c1x = x1 + d1.dx * dist;
    const c1y = y1 + d1.dy * dist + offset;
    const c2x = x2 + d2.dx * dist;
    const c2y = y2 + d2.dy * dist + offset;
    const midX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
    const midY = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2;
    return {
      pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      points: [
        { x: x1, y: y1 },
        { x: midX, y: midY },
        { x: x2, y: y2 },
      ],
      midX,
      midY,
      endAngle: Math.atan2(y2 - c2y, x2 - c2x),
      startAngle: Math.atan2(y1 - c1y, x1 - c1x),
      x1,
      y1,
      x2,
      y2,
      isHorizontalMid: true,
    };
  }

  // Orthogonal 90-degree rounded elbow routing
  const stub = 22;
  const d1 = portDir(fromPort);
  const d2 = portDir(toPort);
  const s1x = x1 + d1.dx * stub;
  const s1y = y1 + d1.dy * stub;
  const s2x = x2 + d2.dx * stub;
  const s2y = y2 + d2.dy * stub;

  const horizStart = fromPort === "left" || fromPort === "right" || fromPort === "spine";
  const horizEnd = toPort === "left" || toPort === "right" || toPort === "spine";
  const pts: { x: number; y: number }[] = [{ x: x1, y: y1 }];
  let isHorizontalMid = false;

  if (horizStart && horizEnd) {
    const midX = (s1x + s2x) / 2 + offset;
    const forward =
      (fromPort === "right" && x2 > x1 + stub * 1.5) ||
      (fromPort === "left" && x2 < x1 - stub * 1.5);
    if (forward && toPort !== fromPort) {
      pts.push({ x: midX, y: y1 }, { x: midX, y: y2 });
    } else {
      const midY = (y1 + y2) / 2 + offset;
      pts.push(
        { x: s1x, y: y1 },
        { x: s1x, y: midY },
        { x: s2x, y: midY },
        { x: s2x, y: y2 }
      );
      isHorizontalMid = true;
    }
  } else if (!horizStart && !horizEnd) {
    const midY = (s1y + s2y) / 2 + offset;
    const forward =
      (fromPort === "bottom" && y2 > y1 + stub * 1.5) ||
      (fromPort === "top" && y2 < y1 - stub * 1.5);
    if (forward && toPort !== fromPort) {
      pts.push({ x: x1, y: midY }, { x: x2, y: midY });
      isHorizontalMid = true;
    } else {
      const midX = (x1 + x2) / 2 + offset;
      pts.push(
        { x: x1, y: s1y },
        { x: midX, y: s1y },
        { x: midX, y: s2y },
        { x: x2, y: s2y }
      );
    }
  } else if (horizStart && !horizEnd) {
    pts.push({ x: s1x, y: y1 }, { x: x2, y: y1 });
    if (offset !== 0) {
      pts.splice(
        1,
        2,
        { x: s1x + offset, y: y1 },
        { x: s1x + offset, y: s2y },
        { x: x2, y: s2y }
      );
    }
  } else {
    pts.push({ x: x1, y: s1y }, { x: x1, y: y2 });
    if (offset !== 0) {
      pts.splice(
        1,
        2,
        { x: x1, y: s1y + offset },
        { x: s2x, y: s1y + offset },
        { x: s2x, y: y2 }
      );
    }
  }
  pts.push({ x: x2, y: y2 });

  const clean: { x: number; y: number }[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 0.5) {
      clean.push(pts[i]);
    }
  }

  const r = 6;
  let pathD = `M ${clean[0].x.toFixed(1)} ${clean[0].y.toFixed(1)}`;
  for (let i = 1; i < clean.length - 1; i++) {
    const p0 = clean[i - 1];
    const p1 = clean[i];
    const p2 = clean[i + 1];
    const dPrev = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const dNext = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const rad = Math.min(r, dPrev / 2, dNext / 2);
    if (rad < 1) {
      pathD += ` L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    } else {
      const ax = p1.x - ((p1.x - p0.x) / dPrev) * rad;
      const ay = p1.y - ((p1.y - p0.y) / dPrev) * rad;
      const bx = p1.x + ((p2.x - p1.x) / dNext) * rad;
      const by = p1.y + ((p2.y - p1.y) / dNext) * rad;
      pathD += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
    }
  }
  const last = clean[clean.length - 1];
  pathD += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < clean.length - 1; i++) {
    const l = Math.hypot(clean[i + 1].x - clean[i].x, clean[i + 1].y - clean[i].y);
    segLens.push(l);
    totalLen += l;
  }
  let midX = (x1 + x2) / 2;
  let midY = (y1 + y2) / 2;
  let walk = totalLen / 2;
  for (let i = 0; i < segLens.length; i++) {
    if (walk <= segLens[i] && segLens[i] > 0.1) {
      const ratio = walk / segLens[i];
      midX = clean[i].x + (clean[i + 1].x - clean[i].x) * ratio;
      midY = clean[i].y + (clean[i + 1].y - clean[i].y) * ratio;
      break;
    }
    walk -= segLens[i];
  }

  const prevLast = clean[clean.length - 2] ?? clean[0];
  const second = clean[1] ?? last;
  return {
    pathD,
    points: clean,
    midX,
    midY,
    endAngle: Math.atan2(last.y - prevLast.y, last.x - prevLast.x),
    startAngle: Math.atan2(clean[0].y - second.y, clean[0].x - second.x),
    x1,
    y1,
    x2,
    y2,
    isHorizontalMid,
  };
}

export function arrowPolygonPoints(tipX: number, tipY: number, angle: number, size = 9): string {
  const spread = Math.PI / 6.2;
  const xA = tipX - size * Math.cos(angle - spread);
  const yA = tipY - size * Math.sin(angle - spread);
  const xB = tipX - size * Math.cos(angle + spread);
  const yB = tipY - size * Math.sin(angle + spread);
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${xA.toFixed(1)},${yA.toFixed(1)} ${xB.toFixed(1)},${yB.toFixed(1)}`;
}

/**
 * Renders any of the 7 UML / Sequence / Architecture edge endpoint markers as pure SVG markup.
 */
export function renderEdgeMarkerSvgMarkup(
  tipX: number,
  tipY: number,
  angle: number,
  marker: MarkerType,
  color: string,
  strokeWidth = 1.8
): string {
  if (marker === "none") return "";
  const sz = Math.max(9, strokeWidth * 4.6);
  const c = escXml(color);

  if (marker === "filledArrow") {
    return `<polygon points="${arrowPolygonPoints(tipX, tipY, angle, sz)}" fill="${c}" />`;
  }
  if (marker === "hollowTriangle") {
    const pts = arrowPolygonPoints(tipX, tipY, angle, sz * 1.25);
    return `<polygon points="${pts}" fill="#ffffff" stroke="${c}" stroke-width="${Math.max(1.5, strokeWidth)}" stroke-linejoin="round" />`;
  }
  if (marker === "openArrow") {
    const spread = Math.PI / 5.5;
    const xA = tipX - sz * 1.1 * Math.cos(angle - spread);
    const yA = tipY - sz * 1.1 * Math.sin(angle - spread);
    const xB = tipX - sz * 1.1 * Math.cos(angle + spread);
    const yB = tipY - sz * 1.1 * Math.sin(angle + spread);
    return `<path d="M ${xA.toFixed(1)} ${yA.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${xB.toFixed(1)} ${yB.toFixed(1)}" fill="none" stroke="${c}" stroke-width="${Math.max(1.6, strokeWidth)}" stroke-linecap="round" stroke-linejoin="round" />`;
  }
  if (marker === "hollowDiamond" || marker === "filledDiamond") {
    const len = sz * 1.45;
    const halfW = sz * 0.52;
    const midX = tipX - (len / 2) * Math.cos(angle);
    const midY = tipY - (len / 2) * Math.sin(angle);
    const tailX = tipX - len * Math.cos(angle);
    const tailY = tipY - len * Math.sin(angle);
    const nx = -Math.sin(angle) * halfW;
    const ny = Math.cos(angle) * halfW;
    const pts = `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(midX + nx).toFixed(1)},${(midY + ny).toFixed(1)} ${tailX.toFixed(1)},${tailY.toFixed(1)} ${(midX - nx).toFixed(1)},${(midY - ny).toFixed(1)}`;
    const fill = marker === "filledDiamond" ? c : "#ffffff";
    return `<polygon points="${pts}" fill="${fill}" stroke="${c}" stroke-width="${Math.max(1.4, strokeWidth)}" stroke-linejoin="round" />`;
  }
  if (marker === "circle") {
    const r = Math.max(4, strokeWidth * 2.1);
    const cx = tipX - r * Math.cos(angle);
    const cy = tipY - r * Math.sin(angle);
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#ffffff" stroke="${c}" stroke-width="${Math.max(1.5, strokeWidth)}" />`;
  }
  return "";
}

export function getStrokeDashArray(style: EdgeLineStyle): string | undefined {
  if (style === "dashed") return "7 4.5";
  if (style === "dotted") return "2 4.5";
  return undefined;
}

export interface SnapGuide {
  axis: "x" | "y";
  pos: number;
  from: number;
  to: number;
}

export function computeSnapAlignment(
  moving: { x: number; y: number; w: number; h: number },
  others: DiagramNode[],
  threshold = 6
): { x: number; y: number; guides: SnapGuide[] } {
  let snappedX = moving.x;
  let snappedY = moving.y;
  let bestDx = threshold + 1;
  let bestDy = threshold + 1;
  let guideX: SnapGuide | null = null;
  let guideY: SnapGuide | null = null;

  const mXs = [moving.x, moving.x + moving.w / 2, moving.x + moving.w];
  const mYs = [moving.y, moving.y + moving.h / 2, moving.y + moving.h];

  for (const o of others) {
    const oXs = [o.x, o.x + o.w / 2, o.x + o.w];
    const oYs = [o.y, o.y + o.h / 2, o.y + o.h];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const dx = oXs[j] - mXs[i];
        if (Math.abs(dx) <= threshold && Math.abs(dx) < bestDx) {
          bestDx = Math.abs(dx);
          snappedX = moving.x + dx;
          guideX = {
            axis: "x",
            pos: oXs[j],
            from: Math.min(moving.y, o.y) - 24,
            to: Math.max(moving.y + moving.h, o.y + o.h) + 24,
          };
        }
        const dy = oYs[j] - mYs[i];
        if (Math.abs(dy) <= threshold && Math.abs(dy) < bestDy) {
          bestDy = Math.abs(dy);
          snappedY = moving.y + dy;
          guideY = {
            axis: "y",
            pos: oYs[j],
            from: Math.min(moving.x, o.x) - 24,
            to: Math.max(moving.x + moving.w, o.x + o.w) + 24,
          };
        }
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return { x: Math.round(snappedX), y: Math.round(snappedY), guides };
}

function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Pure SVG string representation of a DiagramNode (shared by live SVG canvas, mini palette & SVG export!).
 */
export function renderDiagramNodeSvgMarkup(n: DiagramNode): string {
  const {
    x,
    y,
    w,
    h,
    fill,
    stroke,
    strokeWidth,
    dashed,
    textColor,
    fontSize,
    fontWeight,
    fontItalic,
    fontUnderline,
    fontFamily,
    textAlign = "center",
    radius = 8,
  } = n;
  const dashAttr = dashed ? ` stroke-dasharray="6 4"` : "";
  const opAttr = n.opacity !== undefined && n.opacity < 1 ? ` opacity="${n.opacity}"` : "";
  const strokeAttr = `stroke="${escXml(stroke)}" stroke-width="${strokeWidth}"${dashAttr}`;
  const shapeParts: string[] = [];

  switch (n.kind) {
    // Sequence Diagram Shapes
    case "lifeline": {
      const headH = Math.min(44, h * 0.45);
      const cx = x + w / 2;
      shapeParts.push(
        `<line x1="${cx}" y1="${y + headH}" x2="${cx}" y2="${y + h}" stroke="${escXml(stroke)}" stroke-width="${Math.max(1.5, strokeWidth)}" stroke-dasharray="6 5" />`,
        `<rect x="${x}" y="${y}" width="${w}" height="${headH}" rx="8" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "lifelineActor": {
      const cx = x + w / 2;
      const headH = Math.min(72, h * 0.6);
      shapeParts.push(
        `<line x1="${cx}" y1="${y + headH}" x2="${cx}" y2="${y + h}" stroke="${escXml(stroke)}" stroke-width="${Math.max(1.5, strokeWidth)}" stroke-dasharray="6 5" />`,
        `<circle cx="${cx}" cy="${y + 13}" r="9" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<line x1="${cx}" y1="${y + 22}" x2="${cx}" y2="${y + 40}" ${strokeAttr} stroke-linecap="round" />`,
        `<line x1="${cx - 13}" y1="${y + 29}" x2="${cx + 13}" y2="${y + 29}" ${strokeAttr} stroke-linecap="round" />`,
        `<line x1="${cx}" y1="${y + 40}" x2="${cx - 10}" y2="${y + 52}" ${strokeAttr} stroke-linecap="round" />`,
        `<line x1="${cx}" y1="${y + 40}" x2="${cx + 10}" y2="${y + 52}" ${strokeAttr} stroke-linecap="round" />`
      );
      break;
    }
    case "activation": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "seqFrame": {
      const tagW = Math.min(w * 0.72, Math.max(88, (n.label?.length || 6) * 8 + 26));
      const tagH = 24;
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<polygon points="${x},${y} ${x + tagW},${y} ${x + tagW},${y + tagH - 7} ${x + tagW - 8},${y + tagH} ${x},${y + tagH}" fill="${escXml(stroke)}" fill-opacity="0.14" stroke="${escXml(stroke)}" stroke-width="${Math.max(1.2, strokeWidth * 0.85)}" />`
      );
      break;
    }
    case "seqDestroy": {
      const pad = Math.min(w, h) * 0.16;
      shapeParts.push(
        `<line x1="${x + pad}" y1="${y + pad}" x2="${x + w - pad}" y2="${y + h - pad}" stroke="${escXml(stroke)}" stroke-width="${Math.max(2.6, strokeWidth * 1.4)}" stroke-linecap="round" />`,
        `<line x1="${x + w - pad}" y1="${y + pad}" x2="${x + pad}" y2="${y + h - pad}" stroke="${escXml(stroke)}" stroke-width="${Math.max(2.6, strokeWidth * 1.4)}" stroke-linecap="round" />`
      );
      break;
    }

    // Basic & Flowchart
    case "rect":
      shapeParts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${escXml(fill)}" ${strokeAttr} />`);
      break;
    case "roundRect":
      shapeParts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${escXml(fill)}" ${strokeAttr} />`);
      break;
    case "pill":
      shapeParts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) / 2}" fill="${escXml(fill)}" ${strokeAttr} />`);
      break;
    case "circle":
      shapeParts.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${escXml(fill)}" ${strokeAttr} />`);
      break;
    case "triangle":
      shapeParts.push(`<polygon points="${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`);
      break;
    case "diamond": {
      const mx = x + w / 2;
      const my = y + h / 2;
      shapeParts.push(`<polygon points="${mx},${y} ${x + w},${my} ${mx},${y + h} ${x},${my}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`);
      break;
    }
    case "parallelogram": {
      const skew = Math.min(24, w * 0.18);
      shapeParts.push(`<polygon points="${x + skew},${y} ${x + w},${y} ${x + w - skew},${y + h} ${x},${y + h}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`);
      break;
    }
    case "subprocess": {
      const inset = Math.min(14, w * 0.12);
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<line x1="${x + inset}" y1="${y}" x2="${x + inset}" y2="${y + h}" ${strokeAttr} />`,
        `<line x1="${x + w - inset}" y1="${y}" x2="${x + w - inset}" y2="${y + h}" ${strokeAttr} />`
      );
      break;
    }
    case "delay": {
      const r = h / 2;
      shapeParts.push(
        `<path d="M ${x} ${y} L ${x + w - r} ${y} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} L ${x} ${y + h} Z" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "trapezoid": {
      const cut = Math.min(20, w * 0.16);
      shapeParts.push(`<polygon points="${x},${y} ${x + w},${y} ${x + w - cut},${y + h} ${x + cut},${y + h}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`);
      break;
    }
    case "manualInput": {
      const slope = Math.min(16, h * 0.28);
      shapeParts.push(`<polygon points="${x},${y + slope} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`);
      break;
    }
    case "hexagon": {
      const cut = Math.min(24, w * 0.18);
      const my = y + h / 2;
      shapeParts.push(`<polygon points="${x + cut},${y} ${x + w - cut},${y} ${x + w},${my} ${x + w - cut},${y + h} ${x + cut},${y + h} ${x},${my}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`);
      break;
    }
    case "cylinder": {
      const ry = Math.min(14, h * 0.18);
      shapeParts.push(
        `<path d="M ${x} ${y + ry} A ${w / 2} ${ry} 0 0 1 ${x + w} ${y + ry} L ${x + w} ${y + h - ry} A ${w / 2} ${ry} 0 0 1 ${x} ${y + h - ry} Z" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<ellipse cx="${x + w / 2}" cy="${y + ry}" rx="${w / 2}" ry="${ry}" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "storage": {
      const rx = Math.min(14, w * 0.14);
      shapeParts.push(
        `<path d="M ${x + rx} ${y} L ${x + w - rx} ${y} Q ${x + w} ${y + h / 2} ${x + w - rx} ${y + h} L ${x + rx} ${y + h} Q ${x} ${y + h / 2} ${x + rx} ${y} Z" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<path d="M ${x + w - rx} ${y} Q ${x + w - rx * 2} ${y + h / 2} ${x + w - rx} ${y + h}" fill="none" ${strokeAttr} />`
      );
      break;
    }
    case "document": {
      const wave = Math.min(14, h * 0.2);
      shapeParts.push(
        `<path d="M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h - wave} Q ${x + w * 0.75} ${y + h - wave * 2.1} ${x + w / 2} ${y + h - wave} T ${x} ${y + h - wave} Z" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "cloud": {
      shapeParts.push(
        `<path d="M ${x + w * 0.24} ${y + h * 0.82} C ${x + w * 0.04} ${y + h * 0.82} ${x + w * 0.02} ${y + h * 0.45} ${x + w * 0.2} ${y + h * 0.42} C ${x + w * 0.22} ${y + h * 0.12} ${x + w * 0.56} ${y + h * 0.06} ${x + w * 0.66} ${y + h * 0.26} C ${x + w * 0.86} ${y + h * 0.18} ${x + w * 0.98} ${y + h * 0.44} ${x + w * 0.88} ${y + h * 0.64} C ${x + w * 0.96} ${y + h * 0.78} ${x + w * 0.84} ${y + h * 0.84} ${x + w * 0.74} ${y + h * 0.82} Z" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "note": {
      const fold = 16;
      shapeParts.push(
        `<path d="M ${x} ${y} L ${x + w - fold} ${y} L ${x + w} ${y + fold} L ${x + w} ${y + h} L ${x} ${y + h} Z" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<path d="M ${x + w - fold} ${y} L ${x + w - fold} ${y + fold} L ${x + w} ${y + fold}" fill="none" ${strokeAttr} />`
      );
      break;
    }
    case "callout": {
      const tail = 14;
      shapeParts.push(
        `<path d="M ${x + 8} ${y} L ${x + w - 8} ${y} Q ${x + w} ${y} ${x + w} ${y + 8} L ${x + w} ${y + h - tail - 8} Q ${x + w} ${y + h - tail} ${x + w - 8} ${y + h - tail} L ${x + 34} ${y + h - tail} L ${x + 18} ${y + h} L ${x + 22} ${y + h - tail} L ${x + 8} ${y + h - tail} Q ${x} ${y + h - tail} ${x} ${y + h - tail - 8} L ${x} ${y + 8} Q ${x} ${y} ${x + 8} ${y} Z" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "container": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y}" width="${Math.min(w, 180)}" height="26" rx="10" fill="${escXml(stroke)}" fill-opacity="0.12" />`
      );
      break;
    }
    case "umlPackage": {
      const tabW = Math.min(w * 0.55, 130);
      const tabH = 24;
      shapeParts.push(
        `<path d="M ${x} ${y + 4} Q ${x} ${y} ${x + 4} ${y} L ${x + tabW - 6} ${y} L ${x + tabW} ${y + tabH} L ${x + w - 4} ${y + tabH} Q ${x + w} ${y + tabH} ${x + w} ${y + tabH + 4} L ${x + w} ${y + h - 4} Q ${x + w} ${y + h} ${x + w - 4} ${y + h} L ${x + 4} ${y + h} Q ${x} ${y + h} ${x} ${y + h - 4} Z" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<line x1="${x}" y1="${y + tabH}" x2="${x + tabW}" y2="${y + tabH}" ${strokeAttr} />`
      );
      break;
    }
    case "swimlaneH": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y}" width="36" height="${h}" rx="6" fill="${escXml(stroke)}" fill-opacity="0.12" />`,
        `<line x1="${x + 36}" y1="${y}" x2="${x + 36}" y2="${y + h}" ${strokeAttr} />`
      );
      break;
    }
    case "swimlaneV": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y}" width="${w}" height="32" rx="6" fill="${escXml(stroke)}" fill-opacity="0.12" />`,
        `<line x1="${x}" y1="${y + 32}" x2="${x + w}" y2="${y + 32}" ${strokeAttr} />`
      );
      break;
    }
    case "cluster": {
      shapeParts.push(
        `<rect x="${x + 8}" y="${y}" width="${w - 8}" height="${h - 8}" rx="10" fill="${escXml(fill)}" ${strokeAttr} opacity="0.65" />`,
        `<rect x="${x + 4}" y="${y + 4}" width="${w - 8}" height="${h - 8}" rx="10" fill="${escXml(fill)}" ${strokeAttr} opacity="0.82" />`,
        `<rect x="${x}" y="${y + 8}" width="${w - 8}" height="${h - 8}" rx="10" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "service":
    case "gateway":
    case "loadBalancer":
    case "cache":
    case "server":
    case "browser": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y}" width="${w}" height="${n.kind === "browser" ? 20 : 6}" rx="4" fill="${escXml(stroke)}" fill-opacity="${n.kind === "browser" ? "0.18" : "0.85"}" />`
      );
      if (n.kind === "browser") {
        shapeParts.push(
          `<circle cx="${x + 12}" cy="${y + 10}" r="3" fill="${escXml(stroke)}" opacity="0.55" />`,
          `<circle cx="${x + 22}" cy="${y + 10}" r="3" fill="${escXml(stroke)}" opacity="0.4" />`,
          `<circle cx="${x + 32}" cy="${y + 10}" r="3" fill="${escXml(stroke)}" opacity="0.28" />`
        );
      }
      break;
    }
    case "mobile": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<line x1="${x + w * 0.34}" y1="${y + 10}" x2="${x + w * 0.66}" y2="${y + 10}" stroke="${escXml(stroke)}" stroke-width="2" stroke-linecap="round" opacity="0.55" />`,
        `<line x1="${x + w * 0.35}" y1="${y + h - 9}" x2="${x + w * 0.65}" y2="${y + h - 9}" stroke="${escXml(stroke)}" stroke-width="2.2" stroke-linecap="round" opacity="0.55" />`
      );
      break;
    }
    case "firewall": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<line x1="${x}" y1="${y + h * 0.33}" x2="${x + w}" y2="${y + h * 0.33}" stroke="${escXml(stroke)}" stroke-opacity="0.25" stroke-width="1" />`,
        `<line x1="${x}" y1="${y + h * 0.66}" x2="${x + w}" y2="${y + h * 0.66}" stroke="${escXml(stroke)}" stroke-opacity="0.25" stroke-width="1" />`
      );
      break;
    }
    case "eventBus": {
      const tip = 14;
      shapeParts.push(
        `<polygon points="${x + tip},${y} ${x + w - tip},${y} ${x + w},${y + h / 2} ${x + w - tip},${y + h} ${x + tip},${y + h} ${x},${y + h / 2}" fill="${escXml(fill)}" ${strokeAttr} stroke-linejoin="round" />`
      );
      break;
    }
    case "queue": {
      const rx = 12;
      shapeParts.push(
        `<path d="M ${x + rx} ${y} L ${x + w - rx} ${y} A ${rx} ${h / 2} 0 0 1 ${x + w - rx} ${y + h} L ${x + rx} ${y + h} A ${rx} ${h / 2} 0 0 1 ${x + rx} ${y} Z" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<ellipse cx="${x + w - rx}" cy="${y + h / 2}" rx="${rx}" ry="${h / 2}" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "actor": {
      const cx = x + w / 2;
      shapeParts.push(
        `<circle cx="${cx}" cy="${y + 18}" r="12" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<line x1="${cx}" y1="${y + 30}" x2="${cx}" y2="${y + 56}" ${strokeAttr} stroke-linecap="round" />`,
        `<line x1="${cx - 18}" y1="${y + 40}" x2="${cx + 18}" y2="${y + 40}" ${strokeAttr} stroke-linecap="round" />`,
        `<line x1="${cx}" y1="${y + 56}" x2="${cx - 14}" y2="${y + 74}" ${strokeAttr} stroke-linecap="round" />`,
        `<line x1="${cx}" y1="${y + 56}" x2="${cx + 14}" y2="${y + 74}" ${strokeAttr} stroke-linecap="round" />`
      );
      break;
    }
    case "umlClass":
    case "umlInterface": {
      const headerH = n.kind === "umlInterface" ? 40 : 30;
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y}" width="${w}" height="${headerH}" rx="5" fill="${escXml(stroke)}" fill-opacity="0.10" />`,
        `<line x1="${x}" y1="${y + headerH}" x2="${x + w}" y2="${y + headerH}" ${strokeAttr} />`
      );
      break;
    }
    case "component": {
      shapeParts.push(
        `<rect x="${x + 8}" y="${y}" width="${w - 8}" height="${h}" rx="6" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y + 14}" width="16" height="10" rx="2" fill="${escXml(fill)}" ${strokeAttr} />`,
        `<rect x="${x}" y="${y + 34}" width="16" height="10" rx="2" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "useCase": {
      shapeParts.push(
        `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${escXml(fill)}" ${strokeAttr} />`
      );
      break;
    }
    case "stateStart": {
      const r = Math.min(w, h) / 2;
      shapeParts.push(`<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${r}" fill="${escXml(fill)}" />`);
      break;
    }
    case "stateEnd": {
      const r = Math.min(w, h) / 2;
      shapeParts.push(
        `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${r}" fill="#ffffff" stroke="${escXml(stroke)}" stroke-width="2" />`,
        `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${r * 0.58}" fill="${escXml(fill)}" />`
      );
      break;
    }
    case "forkJoin": {
      shapeParts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) / 2}" fill="${escXml(fill)}" />`
      );
      break;
    }
    case "textBox":
      break;
  }

  // Render typography cleanly
  const fw = fontWeight === "bold" ? "700" : "500";
  const fStyle = fontItalic ? ` font-style="italic"` : "";
  const fDec = fontUnderline ? ` text-decoration="underline"` : "";
  const fontFam = escXml(resolveFontFamilyCss(fontFamily));
  const anchor = textAlign === "left" ? "start" : textAlign === "right" ? "end" : "middle";
  const alignX =
    textAlign === "left" ? x + 12 : textAlign === "right" ? x + w - 12 : x + w / 2;
  const lines = (n.label || "").split("\n");

  if (!n.label && !n.sublabel) {
    return `<g${opAttr}>${shapeParts.join("")}</g>`;
  }

  if (n.kind === "lifeline") {
    const headH = Math.min(44, h * 0.45);
    const lineH = fontSize * 1.25;
    const startY = y + headH / 2 - ((lines.length - 1) * lineH) / 2 + fontSize * 0.35;
    lines.forEach((ln, idx) => {
      shapeParts.push(
        `<text x="${x + w / 2}" y="${(startY + idx * lineH).toFixed(1)}" text-anchor="middle" font-family="${fontFam}" font-size="${fontSize}" font-weight="${fw}"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(ln)}</text>`
      );
    });
  } else if (n.kind === "lifelineActor") {
    shapeParts.push(
      `<text x="${x + w / 2}" y="${y + 66}" text-anchor="middle" font-family="${fontFam}" font-size="${Math.max(11, fontSize - 1)}" font-weight="${fw}"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(n.label)}</text>`
    );
  } else if (n.kind === "seqFrame" || n.kind === "container" || n.kind === "umlPackage") {
    shapeParts.push(
      `<text x="${x + 10}" y="${y + 16}" font-family="${fontFam}" font-size="${Math.max(11, fontSize - 1)}" font-weight="700"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(n.label)}</text>`
    );
  } else if (n.kind === "swimlaneV") {
    shapeParts.push(
      `<text x="${x + w / 2}" y="${y + 21}" text-anchor="middle" font-family="${fontFam}" font-size="${fontSize}" font-weight="700"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(n.label)}</text>`
    );
  } else if (n.kind === "swimlaneH") {
    shapeParts.push(
      `<text x="${x + 18}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="middle" transform="rotate(-90 ${x + 18} ${y + h / 2})" font-family="${fontFam}" font-size="${fontSize}" font-weight="700"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(n.label)}</text>`
    );
  } else if (n.kind === "actor") {
    shapeParts.push(
      `<text x="${x + w / 2}" y="${y + h - 6}" text-anchor="middle" font-family="${fontFam}" font-size="${fontSize}" font-weight="${fw}"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(n.label)}</text>`
    );
  } else if (n.kind === "umlClass" || n.kind === "umlInterface") {
    const headerH = n.kind === "umlInterface" ? 40 : 30;
    const headLineH = Math.max(13, fontSize * 1.15);
    const headStartY = y + headerH / 2 - ((lines.length - 1) * headLineH) / 2 + fontSize * 0.34;
    lines.forEach((ln, idx) => {
      shapeParts.push(
        `<text x="${x + w / 2}" y="${(headStartY + idx * headLineH).toFixed(1)}" text-anchor="middle" font-family="${fontFam}" font-size="${idx === 0 && n.kind === "umlInterface" ? Math.max(10, fontSize - 2) : fontSize}" font-weight="${idx === 0 && n.kind === "umlInterface" ? "500" : "700"}"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(ln)}</text>`
      );
    });
    const subLines = (n.sublabel || "").split("\n");
    subLines.forEach((sl, idx) => {
      shapeParts.push(
        `<text x="${x + 10}" y="${y + headerH + 17 + idx * 16}" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="${escXml(textColor)}" opacity="0.88">${escXml(sl)}</text>`
      );
    });
  } else {
    const lineH = fontSize * 1.35;
    const hasSub = Boolean(n.sublabel?.trim());
    const totalH = lines.length * lineH + (hasSub ? 16 : 0);
    const startY = y + h / 2 - totalH / 2 + fontSize * 0.85;
    lines.forEach((ln, idx) => {
      shapeParts.push(
        `<text x="${alignX}" y="${(startY + idx * lineH).toFixed(1)}" text-anchor="${anchor}" font-family="${fontFam}" font-size="${fontSize}" font-weight="${fw}"${fStyle}${fDec} fill="${escXml(textColor)}">${escXml(ln)}</text>`
      );
    });
    if (hasSub) {
      shapeParts.push(
        `<text x="${alignX}" y="${(startY + lines.length * lineH + 2).toFixed(1)}" text-anchor="${anchor}" font-family="${fontFam}" font-size="${Math.max(10, fontSize - 2)}" fill="${escXml(textColor)}" opacity="0.72">${escXml(n.sublabel!)}</text>`
      );
    }
  }

  return `<g${opAttr}>${shapeParts.join("")}</g>`;
}

/**
 * Exports ALL Diagram Nodes + Edges + Freehand Ink + Stickies + Texts into one
 * standalone vector SVG with embedded editable NotePadPro metadata (<metadata id="np-whiteboard-data">).
 */
export function exportWhiteboardToEditableSvg(params: {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  strokes: InkStroke[];
  texts: WhiteboardText[];
  stickies: WhiteboardSticky[];
  images: WhiteboardImage[];
  paper: string;
  camera: { x: number; y: number; zoom: number };
  padding?: number;
}): string {
  const pad = params.padding ?? 36;
  const nodeMap = new Map(params.nodes.map((n) => [n.id, n]));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const n of params.nodes) {
    expand(n.x, n.y);
    expand(n.x + n.w, n.y + n.h);
  }
  for (const e of params.edges) {
    const geom = computeEdgeGeometry(e, nodeMap);
    for (const p of geom.points) expand(p.x, p.y);
  }
  for (const s of params.strokes) {
    for (const p of s.points) expand(p.x, p.y);
    if (s.snappedShape) {
      expand(s.snappedShape.x1, s.snappedShape.y1);
      expand(s.snappedShape.x2, s.snappedShape.y2);
    }
  }
  for (const t of params.texts) {
    expand(t.x, t.y);
    expand(t.x + 180, t.y + 40);
  }
  for (const st of params.stickies) {
    expand(st.x, st.y);
    expand(st.x + st.w, st.y + st.h);
  }
  for (const im of params.images) {
    expand(im.x, im.y);
    expand(im.x + im.w, im.y + im.h);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 640;
    maxY = 360;
  }

  const vx = Math.floor(minX - pad);
  const vy = Math.floor(minY - pad);
  const vw = Math.max(240, Math.ceil(maxX - minX + pad * 2));
  const vh = Math.max(160, Math.ceil(maxY - minY + pad * 2));

  const sortedNodes = [...params.nodes].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const nodeSvg = sortedNodes.map(renderDiagramNodeSvgMarkup).join("\n  ");

  const edgeSvg = params.edges
    .map((e) => {
      const g = computeEdgeGeometry(e, nodeMap);
      const ls = resolveEdgeLineStyle(e);
      const dash = getStrokeDashArray(ls);
      const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
      const markers = resolveEdgeMarkers(e);
      const parts: string[] = [];

      if (ls === "double") {
        parts.push(
          `<path d="${g.pathD}" fill="none" stroke="${escXml(e.color)}" stroke-width="${(e.strokeWidth * 2.5).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`,
          `<path d="${g.pathD}" fill="none" stroke="#ffffff" stroke-width="${Math.max(1.2, e.strokeWidth * 0.9).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`
        );
      } else {
        parts.push(
          `<path d="${g.pathD}" fill="none" stroke="${escXml(e.color)}" stroke-width="${e.strokeWidth}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`
        );
      }

      if (markers.end !== "none") {
        parts.push(renderEdgeMarkerSvgMarkup(g.x2, g.y2, g.endAngle, markers.end, e.color, e.strokeWidth));
      }
      if (markers.start !== "none") {
        parts.push(renderEdgeMarkerSvgMarkup(g.x1, g.y1, g.startAngle, markers.start, e.color, e.strokeWidth));
      }

      if (e.label?.trim()) {
        const lbl = e.label.trim();
        const lSize = e.labelFontSize ?? 11.5;
        const lColor = e.labelColor ?? e.color;
        const lFam = escXml(resolveFontFamilyCss(e.labelFontFamily));
        const boxW = Math.max(36, lbl.length * (lSize * 0.78) + 16);
        const boxH = Math.max(20, lSize + 10);
        const labelY = e.routing === "horizontal" ? g.midY - boxH / 2 - 4 : g.midY;
        parts.push(
          `<rect x="${(g.midX - boxW / 2).toFixed(1)}" y="${(labelY - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="5" fill="#ffffff" stroke="${escXml(lColor)}" stroke-width="1" stroke-opacity="0.3" />`,
          `<text x="${g.midX.toFixed(1)}" y="${(labelY + lSize * 0.35).toFixed(1)}" text-anchor="middle" font-family="${lFam}" font-size="${lSize}" font-weight="500" fill="${escXml(lColor)}">${escXml(lbl)}</text>`
        );
      }
      return `<g>${parts.join("")}</g>`;
    })
    .join("\n  ");

  let inkInner = "";
  if (
    params.strokes.length > 0 ||
    params.texts.length > 0 ||
    params.stickies.length > 0 ||
    params.images.length > 0
  ) {
    const rawInkSvg = exportStrokesToSvg(params.strokes, 0, {
      texts: params.texts,
      stickies: params.stickies,
      images: params.images,
    });
    const m = rawInkSvg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
    if (m) {
      inkInner = m[1].replace(/<rect[^>]*fill="#ffffff"[^>]*\/>/i, "");
    }
  }

  const payloadJson = JSON.stringify({
    version: 2,
    type: "notepadpro-whiteboard",
    paper: params.paper,
    camera: params.camera,
    nodes: params.nodes,
    edges: params.edges,
    strokes: params.strokes,
    texts: params.texts,
    stickies: params.stickies,
    images: params.images,
  });
  const utf8Bytes = new TextEncoder().encode(payloadJson);
  let bin = "";
  for (let i = 0; i < utf8Bytes.length; i++) bin += String.fromCharCode(utf8Bytes[i]);
  const b64 = btoa(bin);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">
  <metadata id="np-whiteboard-data">${b64}</metadata>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#ffffff" />
  <g id="np-diagram-nodes">
  ${nodeSvg}
  </g>
  <g id="np-diagram-edges">
  ${edgeSvg}
  </g>
  <g id="np-ink-layer">
  ${inkInner}
  </g>
</svg>`;
}

export interface DiagramOverlayPayload {
  dataUrl: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Exports ONLY the UML / Architecture diagram layer (nodes + edges, transparent background)
 * as a compact UTF-8 Base64 SVG Data URL with exact world bounds for live mobile projection.
 */
export function exportDiagramLayerSvgFragment(
  nodes: DiagramNode[],
  edges: DiagramEdge[],
  padding = 40
): DiagramOverlayPayload | null {
  if (nodes.length === 0 && edges.length === 0) return null;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const n of nodes) {
    expand(n.x, n.y);
    expand(n.x + n.w, n.y + n.h);
  }
  for (const e of edges) {
    const geom = computeEdgeGeometry(e, nodeMap);
    for (const p of geom.points) expand(p.x, p.y);
    if (e.label?.trim()) {
      expand(geom.midX - 90, geom.midY - 24);
      expand(geom.midX + 90, geom.midY + 24);
    }
  }
  if (!Number.isFinite(minX)) return null;

  const vx = Math.floor(minX - padding);
  const vy = Math.floor(minY - padding);
  const vw = Math.max(80, Math.ceil(maxX - minX + padding * 2));
  const vh = Math.max(80, Math.ceil(maxY - minY + padding * 2));

  const sortedNodes = [...nodes].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const nodeSvg = sortedNodes.map(renderDiagramNodeSvgMarkup).join("");

  const edgeSvg = edges
    .map((e) => {
      const g = computeEdgeGeometry(e, nodeMap);
      const ls = resolveEdgeLineStyle(e);
      const dash = getStrokeDashArray(ls);
      const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
      const markers = resolveEdgeMarkers(e);
      const parts: string[] = [];

      if (ls === "double") {
        parts.push(
          `<path d="${g.pathD}" fill="none" stroke="${escXml(e.color)}" stroke-width="${(e.strokeWidth * 2.5).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`,
          `<path d="${g.pathD}" fill="none" stroke="#ffffff" stroke-width="${Math.max(1.2, e.strokeWidth * 0.9).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`
        );
      } else {
        parts.push(
          `<path d="${g.pathD}" fill="none" stroke="${escXml(e.color)}" stroke-width="${e.strokeWidth}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`
        );
      }

      if (markers.end !== "none") {
        parts.push(renderEdgeMarkerSvgMarkup(g.x2, g.y2, g.endAngle, markers.end, e.color, e.strokeWidth));
      }
      if (markers.start !== "none") {
        parts.push(renderEdgeMarkerSvgMarkup(g.x1, g.y1, g.startAngle, markers.start, e.color, e.strokeWidth));
      }

      if (e.label?.trim()) {
        const lbl = e.label.trim();
        const lSize = e.labelFontSize ?? 11.5;
        const lColor = e.labelColor ?? e.color;
        const lFam = escXml(resolveFontFamilyCss(e.labelFontFamily));
        const boxW = Math.max(36, lbl.length * (lSize * 0.78) + 16);
        const boxH = Math.max(20, lSize + 10);
        const labelY = e.routing === "horizontal" ? g.midY - boxH / 2 - 4 : g.midY;
        parts.push(
          `<rect x="${(g.midX - boxW / 2).toFixed(1)}" y="${(labelY - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="5" fill="#ffffff" stroke="${escXml(lColor)}" stroke-width="1" stroke-opacity="0.3" />`,
          `<text x="${g.midX.toFixed(1)}" y="${(labelY + lSize * 0.35).toFixed(1)}" text-anchor="middle" font-family="${lFam}" font-size="${lSize}" font-weight="500" fill="${escXml(lColor)}">${escXml(lbl)}</text>`
        );
      }
      return `<g>${parts.join("")}</g>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}"><g>${nodeSvg}</g><g>${edgeSvg}</g></svg>`;
  const utf8Bytes = new TextEncoder().encode(svg);
  let bin = "";
  for (let i = 0; i < utf8Bytes.length; i++) bin += String.fromCharCode(utf8Bytes[i]);
  return {
    dataUrl: `data:image/svg+xml;base64,${btoa(bin)}`,
    x: vx,
    y: vy,
    w: vw,
    h: vh,
  };
}

export function parseEditableSvgPayload(raw: string): string | null {
  const m = raw.match(/<metadata\s+id="np-whiteboard-data">([A-Za-z0-9+/=\s]+)<\/metadata>/);
  if (!m || !m[1]) return null;
  try {
    const bin = atob(m[1].replace(/\s+/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}
