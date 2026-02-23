import type {
  DragCanvasOptions,
  DragEdge,
  DragNode,
  FlowNodeSnapshot,
  FlowSnapshot,
  SettingsField
} from "./types";

// 地图点类型，所有字段可选
type MapPoint = {
  type?: string;
  detour?: boolean;
  night?: boolean;
  pos?: number[]; // 新格式
  position?: number[]; // 兼容旧格式
  next: string[];
};

const knownBlockIds = new Set(["enter-stage", "sortie", "resupply", "group", "fleet", "return-port"]);
let lastDragMeta: { label?: string; blockId?: string; flowId?: string } = {};
let flowLookup: ((flowId: string) => FlowSnapshot | undefined) | null = null;

export const setLastDragMeta = (meta: { label?: string; blockId?: string; flowId?: string }) => {
  lastDragMeta = meta;
};

export const setFlowLookup = (lookup: (flowId: string) => FlowSnapshot | undefined) => {
  flowLookup = lookup;
};

type DropCandidate =
  | { type: "append"; targetNodeId: string }
  | { type: "branch"; targetNodeId: string; zone: "top" | "bottom" }
  | { type: "insert"; edgeIndex: number; sourceId: string; targetId: string }
  | { type: "group"; targetNodeId: string }
  | null;

export class DragCanvas {
  private host: HTMLElement;
  private options: DragCanvasOptions;
  private nodesLayer: HTMLDivElement;
  private connectionsLayer: SVGSVGElement;
  private dragGhost: HTMLDivElement | null = null;
  private currentDropTarget: DropCandidate = null;
  private nodes: DragNode[] = [];
  private edges: DragEdge[] = [];
  private activeNodeId: string | null = null;
  private movingNodeId: string | null = null;
  private lastPointerWorld = { x: 0, y: 0 };
  private guide: { fromX: number; fromY: number; toX: number; toY: number } | null = null;
  private hoverNodeId: string | null = null;
  private branchBaseId: string | null = null;
  private nodeSizes = new Map<string, { width: number; height: number; labelWidth: number }>();
  private measuredSizes = new Map<string, { width: number; height: number; labelWidth: number }>();
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private breadcrumb: HTMLDivElement;
  private flowStack: Array<{ label: string; nodes: DragNode[]; edges: DragEdge[] }> = [];
  private mapData: Record<string, { position: number[]; next: string[] }> | null = null;
  private mapStage: string | null = null;
  private mapMode = false;
  private mapParentNodeId: string | null = null;
  private forcedDepth = new Map<string, number>();
  private arrowId = `arrow-${Math.random().toString(16).slice(2)}`;
  private midline = 120;
  private midlineOverride: number | null = null;
  private pendingCenterNodeId: string | null = null;

  constructor(host: HTMLElement, options: DragCanvasOptions) {
    this.host = host;
    this.options = options;

    this.ensureStartNode();

    this.host.classList.add("demo-canvas");

    this.breadcrumb = document.createElement("div");
    this.breadcrumb.className = "canvas-breadcrumb";
    this.host.appendChild(this.breadcrumb);
    this.updateBreadcrumb();

    this.connectionsLayer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.connectionsLayer.classList.add("demo-connections");
    this.nodesLayer = document.createElement("div");
    this.nodesLayer.classList.add("demo-nodes");

    this.host.appendChild(this.connectionsLayer);
    this.host.appendChild(this.nodesLayer);

    this.init();
  }

  private init() {
    this.ensureStartNode();
    this.layout();
    this.render();
    this.centerStartNode();
    this.host.addEventListener("dragover", this.handleDragOver);
    this.host.addEventListener("drop", this.handleDrop);
    this.host.addEventListener("dragleave", this.handleDragLeave);
    this.host.addEventListener("click", this.handleCanvasClick);
    this.host.addEventListener("mousedown", this.handlePanStart);
    window.addEventListener("mousemove", this.handlePanMove);
    window.addEventListener("mouseup", this.handlePanEnd);
    this.host.addEventListener("wheel", this.handleZoom, { passive: false });
  }

  private isDragAcceptable(dataTransfer: DataTransfer) {
    if (this.mapMode) {
      return false;
    }
    const types = Array.from(dataTransfer.types ?? []);
    if (types.includes(this.options.dragType)) {
      return true;
    }
    if (this.options.dragType === "text/plain") {
      return types.includes("text") || types.includes("Text") || types.includes("text/label") || types.length === 0;
    }
    if (this.options.dragType === "text/flow") {
      return types.includes("text/label") || types.includes("text/plain") || types.length === 0;
    }
    return types.length === 0;
  }

  private applyViewport() {
    const transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    this.nodesLayer.style.transform = transform;
    this.connectionsLayer.style.transform = transform;
  }

  private toWorld(clientX: number, clientY: number) {
    const rect = this.host.getBoundingClientRect();
    const scrollLeft = this.host.scrollLeft || 0;
    const scrollTop = this.host.scrollTop || 0;
    return {
      x: (clientX - rect.left + scrollLeft - this.panX) / this.zoom,
      y: (clientY - rect.top + scrollTop - this.panY) / this.zoom
    };
  }

  private ensureGhost(label: string) {
    if (!this.dragGhost) {
      this.dragGhost = document.createElement("div");
      this.dragGhost.className = "drag-ghost";
      this.host.appendChild(this.dragGhost);
    }
    this.dragGhost.textContent = label;
    this.dragGhost.style.width = `${this.options.nodeWidth}px`;
    this.dragGhost.style.height = `${this.options.nodeHeight}px`;
  }

  private updateGhostPosition(event: DragEvent) {
    if (!this.dragGhost) {
      return;
    }
    const rect = this.host.getBoundingClientRect();
    const scrollLeft = this.host.scrollLeft || 0;
    const scrollTop = this.host.scrollTop || 0;
    this.dragGhost.style.left = `${event.clientX - rect.left + scrollLeft}px`;
    this.dragGhost.style.top = `${event.clientY - rect.top + scrollTop}px`;
  }

  private clearGhost() {
    this.dragGhost?.remove();
    this.dragGhost = null;
  }

  private resetHighlights() {
    this.nodesLayer.querySelectorAll(".demo-node").forEach((node) => {
      node.classList.remove("drop-append", "drop-branch-top", "drop-branch-bottom");
    });
    this.connectionsLayer.querySelectorAll(".demo-connection").forEach((line) => {
      line.classList.remove("highlight");
    });
    this.guide = null;
    this.hoverNodeId = null;
    this.branchBaseId = null;
  }

  private handleDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!event.dataTransfer || !this.isDragAcceptable(event.dataTransfer)) {
      return;
    }

    const label = event.dataTransfer.getData("text/label") || lastDragMeta.label || "块";
    this.ensureGhost(label);
    this.updateGhostPosition(event);

    const { x: mouseX, y: mouseY } = this.toWorld(event.clientX, event.clientY);
    this.lastPointerWorld = { x: mouseX, y: mouseY };

    this.currentDropTarget = this.findDropCandidate(mouseX, mouseY);
    this.hoverNodeId = this.currentDropTarget?.type === "branch"
      ? this.getNearestNodeInColumn(mouseX, mouseY)?.id ?? null
      : null;
    this.branchBaseId = this.currentDropTarget?.type === "branch" ? this.currentDropTarget.targetNodeId : null;
    if (!this.currentDropTarget && this.nodes.length > 0) {
      const fallback = this.pickAppendTarget(mouseX, mouseY);
      if (fallback) {
        this.currentDropTarget = { type: "append", targetNodeId: fallback.id };
      }
    }
    this.updateFeedback(this.currentDropTarget);
    this.renderGuide();
  };

  private handleDrop = (event: DragEvent) => {
    event.preventDefault();
    this.clearGhost();
    this.resetHighlights();

    if (!event.dataTransfer || !this.isDragAcceptable(event.dataTransfer)) {
      return;
    }

    const flowId = event.dataTransfer.getData("text/flow") || lastDragMeta.flowId || "";
    let label = event.dataTransfer.getData("text/label") || event.dataTransfer.getData("text/plain") || lastDragMeta.label || "";
    const isGroupFlow = flowId === "group";
    if (isGroupFlow) {
      label = "任务组";
    }
    if (!label) {
      label = "块";
    }
    const moveNode = this.movingNodeId ? this.nodes.find((node) => node.id === this.movingNodeId) : null;
    const moveLabel = moveNode?.label ?? null;
    const moveBlockId = moveNode?.blockId;
    const flowSnapshot = flowId && flowId !== "group" ? flowLookup?.(flowId) : undefined;
    const rawBlockId = event.dataTransfer.getData("text/block") || lastDragMeta.blockId || event.dataTransfer.getData("text/plain");
    let dragBlockId = rawBlockId && knownBlockIds.has(rawBlockId) ? rawBlockId : undefined;
    if (!dragBlockId && isGroupFlow) {
      dragBlockId = "group";
    }
    if (!dragBlockId && label.trim() === "任务组") {
      dragBlockId = "group";
    }
    const { x: mouseX, y: mouseY } = this.toWorld(event.clientX, event.clientY);
    const isNewNode = !this.movingNodeId;
    const newId = this.movingNodeId ?? `node_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const effectiveBlockId = flowSnapshot ? "group" : (moveBlockId ?? dragBlockId);
    const newNode: DragNode = {
      id: newId,
      label: moveLabel ?? label,
      x: 0,
      y: 0,
      preferredY: mouseY,
      blockId: effectiveBlockId,
      settings: moveNode?.settings ?? this.initNodeSettings(effectiveBlockId),
      groupFlow: moveNode?.groupFlow ?? (flowSnapshot ? this.fromSnapshot(flowSnapshot) : undefined)
    };

    const resolvedTarget = this.findDropCandidate(mouseX, mouseY) ?? this.currentDropTarget;
    if (!resolvedTarget && this.nodes.length > 0) {
      const fallback = this.pickAppendTarget(mouseX, mouseY);
      this.currentDropTarget = fallback ? { type: "append", targetNodeId: fallback.id } : null;
    } else {
      this.currentDropTarget = resolvedTarget;
    }

    if (!this.currentDropTarget) {
      if (this.nodes.length === 0) {
        this.nodes.push(newNode);
        this.layout();
        this.render();
        window.requestAnimationFrame(() => {
          this.centerOnNode(newNode.id);
        });
      }
      return;
    }

    if (this.movingNodeId) {
      if (
        (this.currentDropTarget.type === "append" && this.currentDropTarget.targetNodeId === this.movingNodeId) ||
        (this.currentDropTarget.type === "branch" && this.currentDropTarget.targetNodeId === this.movingNodeId) ||
        (this.currentDropTarget.type === "insert" && (this.currentDropTarget.sourceId === this.movingNodeId || this.currentDropTarget.targetId === this.movingNodeId))
      ) {
        this.movingNodeId = null;
        this.layout();
        this.render();
        return;
      }
      this.nodes = this.nodes.filter((node) => node.id !== this.movingNodeId);
      this.edges = this.edges.filter((edge) => edge.from !== this.movingNodeId && edge.to !== this.movingNodeId);
      this.movingNodeId = null;
    }

    const candidate = this.currentDropTarget;
    if (candidate.type === "group") {
      const groupNode = this.nodes.find((node) => node.id === candidate.targetNodeId);
      if (groupNode) {
        if (!groupNode.groupFlow) {
          groupNode.groupFlow = { nodes: [], edges: [] };
        }
        this.appendToFlow(groupNode.groupFlow, newNode);
      }
    } else if (candidate.type === "append") {
      this.nodes.push(newNode);
      this.edges.push({ from: candidate.targetNodeId, to: newId });
    } else if (candidate.type === "branch") {
      this.nodes.push(newNode);
      this.edges.push({ from: candidate.targetNodeId, to: newId });
    } else if (candidate.type === "insert") {
      this.nodes.push(newNode);
      const oldEdge = this.edges[candidate.edgeIndex];
      if (oldEdge) {
        this.edges.splice(candidate.edgeIndex, 1);
        this.edges.push({ from: oldEdge.from, to: newId });
        this.edges.push({ from: newId, to: oldEdge.to });
      }
    }

    this.currentDropTarget = null;
    this.forcedDepth.clear();
    this.layout();
    this.render();
    if (isNewNode && candidate.type !== "group") {
      window.requestAnimationFrame(() => {
        this.centerOnNode(newId);
      });
    }
  };

  private handleDragLeave = () => {
    this.clearGhost();
    this.resetHighlights();
    this.renderGuide();
  };

  private handleCanvasClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".demo-node")) {
      return;
    }
    if (this.activeNodeId) {
      this.clearNodeSize(this.activeNodeId);
      this.activeNodeId = null;
      this.layout();
      this.render();
      window.requestAnimationFrame(() => {
        this.render();
      });
    }
  };

  private centerOnNode(nodeId: string) {
    this.alignMidlineToViewport();
    const node = this.nodes.find((item) => item.id === nodeId);
    if (!node) {
      return;
    }
    const size = this.getNodeSize(nodeId);
    const rect = this.host.getBoundingClientRect();
    const scrollLeft = this.host.scrollLeft || 0;
    const scrollTop = this.host.scrollTop || 0;
    const centerX = node.x + size.width / 2;
    const centerY = node.y + size.height / 2;
    this.panX = scrollLeft + rect.width / 2 - centerX * this.zoom;
    this.panY = scrollTop + rect.height / 2 - centerY * this.zoom;
    this.applyViewport();
  }

  private clearNodeSize(nodeId: string) {
    this.measuredSizes.delete(nodeId);
    this.nodeSizes.delete(nodeId);
  }

  private handlePanStart = (event: MouseEvent) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest(".demo-node")) {
      return;
    }
    this.isPanning = true;
    this.panStartX = event.clientX - this.panX;
    this.panStartY = event.clientY - this.panY;
    this.host.classList.add("is-panning");
  };

  private handlePanMove = (event: MouseEvent) => {
    if (!this.isPanning) {
      return;
    }
    this.panX = event.clientX - this.panStartX;
    this.panY = event.clientY - this.panStartY;
    this.applyViewport();
  };

  private handlePanEnd = () => {
    if (!this.isPanning) {
      return;
    }
    this.isPanning = false;
    this.host.classList.remove("is-panning");
  };

  private handleZoom = (event: WheelEvent) => {
    event.preventDefault();
    const direction = event.deltaY > 0 ? -1 : 1;
    const factor = direction > 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(2, Math.max(0.5, this.zoom * factor));
    const { x: worldX, y: worldY } = this.toWorld(event.clientX, event.clientY);
    this.zoom = nextZoom;
    this.panX = event.clientX - this.host.getBoundingClientRect().left - worldX * this.zoom;
    this.panY = event.clientY - this.host.getBoundingClientRect().top - worldY * this.zoom;
    this.applyViewport();
  };

  private getIncomingParent(nodeId: string) {
    const edge = this.edges.find((item) => item.to === nodeId);
    return edge?.from ?? null;
  }

  private normalizePoint(value?: string) {
    if (!value) {
      return "";
    }
    return value.endsWith("点") ? value.slice(0, -1) : value;
  }

  private getPreviousBattlePoint(node: DragNode) {
    let currentId = this.getIncomingParent(node.id);
    while (currentId) {
      const prev = this.nodes.find((item) => item.id === currentId);
      if (!prev) {
        return "0";
      }
      if (prev.blockId === "enter-stage") {
        return "0";
      }
      const prevPoint = typeof prev.settings?.battlePoint === "string" ? prev.settings?.battlePoint : "";
      if (prevPoint) {
        return this.normalizePoint(prevPoint);
      }
      currentId = this.getIncomingParent(prev.id);
    }
    return "0";
  }

  private getBattlePointOptions(node: DragNode) {
    if (this.mapMode && node.mapKey) {
      return [`${node.mapKey}点`];
    }
    if (!this.mapData || this.options.dragType !== "text/plain") {
      return ["A点", "B点", "C点", "D点", "E点", "F点", "G点", "H点", "I点", "J点", "K点", "L点", "M点", "N点", "O点"];
    }
    const prevPoint = this.getPreviousBattlePoint(node);
    const next = this.mapData[prevPoint]?.next ?? [];
    if (next.length === 0) {
      return [];
    }
    return next.map((point) => `${point}点`);
  }

  private mergeBattleNode(node: DragNode) {
    if (this.mapMode) {
      return false;
    }
    if (this.options.dragType !== "text/plain") {
      return false;
    }
    const battlePoint = typeof node.settings?.battlePoint === "string" ? node.settings?.battlePoint : "";
    if (!battlePoint) {
      return false;
    }
    const normalized = this.normalizePoint(battlePoint);
    const candidates = this.nodes.filter(
      (item) => item.blockId === "sortie" && this.normalizePoint(item.settings?.battlePoint as string) === normalized
    );
    if (candidates.length <= 1) {
      return false;
    }
    const depthMap = new Map<string, number>();
    const adj: Record<string, string[]> = {};
    this.nodes.forEach((item) => {
      adj[item.id] = [];
    });
    this.edges.forEach((edge) => {
      adj[edge.from]?.push(edge.to);
    });
    const incoming = new Set(this.edges.map((edge) => edge.to));
    const roots = this.nodes.filter((item) => !incoming.has(item.id));
    const queue: Array<{ id: string; depth: number }> = roots.map((root) => ({ id: root.id, depth: 0 }));
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) {
        continue;
      }
      const existing = depthMap.get(current.id);
      if (existing !== undefined && existing <= current.depth) {
        continue;
      }
      depthMap.set(current.id, current.depth);
      (adj[current.id] ?? []).forEach((child) => queue.push({ id: child, depth: current.depth + 1 }));
    }
    const hasSettings = (item: DragNode) => {
      const battlePoint = item.settings?.battlePoint as string | undefined;
      const formation = item.settings?.formation as string | undefined;
      return !!(battlePoint || formation);
    };
    const minDepth = Math.min(...candidates.map((item) => depthMap.get(item.id) ?? Number.POSITIVE_INFINITY));
    const keep = candidates.reduce((acc, item) => {
      const depth = depthMap.get(item.id) ?? Number.POSITIVE_INFINITY;
      if (!acc) {
        return { item, depth };
      }
      const accHas = hasSettings(acc.item);
      const itemHas = hasSettings(item);
      if (itemHas !== accHas) {
        return itemHas ? { item, depth } : acc;
      }
      return depth < acc.depth ? { item, depth } : acc;
    }, null as { item: DragNode; depth: number } | null)!.item;
    if (Number.isFinite(minDepth)) {
      this.forcedDepth.set(keep.id, minDepth);
    }

    const toRemove = candidates.filter((item) => item.id !== keep.id);
    toRemove.forEach((removeNode) => {
      const incomingEdges = this.edges.filter((edge) => edge.to === removeNode.id).map((edge) => edge.from);
      const outgoingEdges = this.edges.filter((edge) => edge.from === removeNode.id);
      this.edges = this.edges.filter((edge) => edge.from !== removeNode.id && edge.to !== removeNode.id);
      incomingEdges.forEach((from) => {
        if (!this.edges.some((edge) => edge.from === from && edge.to === keep.id)) {
          this.edges.push({ from, to: keep.id });
        }
      });
      outgoingEdges.forEach((edge) => {
        if (!this.edges.some((item) => item.from === keep.id && item.to === edge.to)) {
          this.edges.push({ from: keep.id, to: edge.to });
        }
      });
      this.nodes = this.nodes.filter((item) => item.id !== removeNode.id);
    });

    return true;
  }

  private getNearestNodeInColumn(x: number, y: number) {
    if (this.nodes.length === 0) {
      return null;
    }
    const columnWidth = this.options.nodeWidth + this.options.gapX;
    const columnIndex = Math.round((x - 80) / columnWidth);
    const candidates = this.nodes
      .map((node) => ({ node, idx: Math.round((node.x - 80) / columnWidth) }))
      .filter((entry) => entry.idx === columnIndex);
    if (candidates.length === 0) {
      return null;
    }
    return candidates.reduce(
      (acc, entry) => {
        const size = this.getNodeSize(entry.node.id);
        const dist = Math.abs(entry.node.y + size.height / 2 - y);
        return dist < acc.dist ? { node: entry.node, dist } : acc;
      },
      { node: candidates[0].node, dist: Number.POSITIVE_INFINITY }
    ).node;
  }

  private pickAppendTarget(mouseX: number, mouseY: number) {
    if (this.nodes.length === 0) {
      return null;
    }
    return this.nodes.reduce(
      (acc, node) => {
        const size = this.getNodeSize(node.id);
        const width = size.width;
        const height = size.height;
        const anchorX = node.x + width;
        const anchorY = node.y + height / 2;
        const dist = Math.hypot(anchorX - mouseX, anchorY - mouseY);
        return dist < acc.dist ? { node, dist } : acc;
      },
      { node: this.nodes[0], dist: Number.POSITIVE_INFINITY }
    ).node;
  }

  private findDropCandidate(x: number, y: number): DropCandidate {
    const nodeHitMargin = 26;
    const lineHitDist = 18;

    const nearestNode = this.nodes.reduce<{ node: DragNode; dist: number } | null>((acc, node) => {
      const size = this.getNodeSize(node.id);
      const dx = Math.max(node.x - x, 0, x - (node.x + size.width));
      const dy = Math.max(node.y - y, 0, y - (node.y + size.height));
      const dist = Math.hypot(dx, dy);
      if (!acc || dist < acc.dist) {
        return { node, dist };
      }
      return acc;
    }, null);

    if (nearestNode !== null && nearestNode.dist <= nodeHitMargin) {
      const node = nearestNode.node;
      const width = this.getNodeSize(node.id).width;
      const isAppendZone = x > node.x + width * 0.7;
      if (node.blockId === "group" && !isAppendZone) {
        return { type: "group", targetNodeId: node.id };
      }
      if (isAppendZone) {
        return { type: "append", targetNodeId: node.id };
      }
      const base = this.getIncomingParent(node.id) ?? node.id;
      const size = this.getNodeSize(node.id);
      return { type: "branch", targetNodeId: base, zone: y < node.y + size.height / 2 ? "top" : "bottom" };
    }

    for (let i = 0; i < this.edges.length; i += 1) {
      const edge = this.edges[i];
      const source = this.nodes.find((node) => node.id === edge.from);
      const target = this.nodes.find((node) => node.id === edge.to);
      if (!source || !target) {
        continue;
      }
      const sourceSize = this.getNodeSize(source.id);
      const targetSize = this.getNodeSize(target.id);
      const dist = this.pointToSegmentDistance(
        x,
        y,
        source.x + sourceSize.width,
        source.y + sourceSize.height / 2,
        target.x,
        target.y + targetSize.height / 2
      );
      if (dist < lineHitDist) {
        return { type: "insert", edgeIndex: i, sourceId: edge.from, targetId: edge.to };
      }
    }

    return null;
  }

  private updateFeedback(candidate: DropCandidate) {
    this.resetHighlights();

    if (!candidate) {
      return;
    }

    if (candidate.type === "group") {
      const nodeEl = this.nodesLayer.querySelector<HTMLElement>(`[data-node-id='${candidate.targetNodeId}']`);
      nodeEl?.classList.add("drop-group");
      return;
    }

    if (candidate.type === "append" || candidate.type === "branch") {
      const nodeEl = this.nodesLayer.querySelector<HTMLElement>(`[data-node-id='${candidate.targetNodeId}']`);
      if (nodeEl) {
        if (candidate.type === "append") {
          nodeEl.classList.add("drop-append");
          const node = this.nodes.find((item) => item.id === candidate.targetNodeId);
          if (node) {
            const size = this.getNodeSize(node.id);
            this.guide = {
              fromX: node.x + size.width,
              fromY: node.y + size.height / 2,
              toX: this.lastPointerWorld.x,
              toY: this.lastPointerWorld.y
            };
          }
        } else {
          nodeEl.classList.add(candidate.zone === "top" ? "drop-branch-top" : "drop-branch-bottom");
          const node = this.nodes.find((item) => item.id === candidate.targetNodeId);
          if (node) {
            const size = this.getNodeSize(node.id);
            this.guide = {
              fromX: node.x + size.width,
              fromY: node.y + size.height / 2,
              toX: this.lastPointerWorld.x,
              toY: this.lastPointerWorld.y
            };
          }
        }
      }
      return;
    }

    const line = this.connectionsLayer.querySelector<SVGPathElement>(`[data-edge-index='${candidate.edgeIndex}']`);
    line?.classList.add("highlight");
    const source = this.nodes.find((item) => item.id === candidate.sourceId);
    const target = this.nodes.find((item) => item.id === candidate.targetId);
    if (source) {
      const size = this.getNodeSize(source.id);
      this.nodesLayer.querySelector<HTMLElement>(`[data-node-id='${source.id}']`)?.classList.add("drop-append");
      this.guide = {
        fromX: source.x + size.width,
        fromY: source.y + size.height / 2,
        toX: this.lastPointerWorld.x,
        toY: this.lastPointerWorld.y
      };
    }
    if (target) {
      this.nodesLayer.querySelector<HTMLElement>(`[data-node-id='${target.id}']`)?.classList.add("drop-append");
    }
  }

  private renderGuide() {
    const existing = this.connectionsLayer.querySelector(".demo-guide");
    if (existing) {
      existing.remove();
    }
    if (!this.guide) {
      return;
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      `M ${this.guide.fromX} ${this.guide.fromY} L ${this.guide.toX} ${this.guide.toY}`
    );
    path.setAttribute("class", "demo-guide");
    this.connectionsLayer.appendChild(path);
  }

  private calcNodeSize(schema: SettingsField[], isExpanded: boolean) {
    if (!isExpanded || schema.length === 0) {
      return { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
    }
    const maxLabelChars = Math.max(...schema.map((field) => field.label.length));
    const labelWidth = Math.max(64, maxLabelChars * 8 + 8);
    const inputWidth = 140;
    const padding = 24;
    const width = Math.max(this.options.nodeWidth, labelWidth + 8 + inputWidth + padding);
    const rowHeight = 24;
    const rowGap = 6;
    const settingsHeight = schema.length * rowHeight + Math.max(0, schema.length - 1) * rowGap + 22;
    const height = this.options.nodeHeight + settingsHeight + 8;
    return { width, height, labelWidth };
  }

  private getNodeSize(nodeId: string) {
    const measured = this.measuredSizes.get(nodeId);
    const computed = this.nodeSizes.get(nodeId);
    if (nodeId !== this.activeNodeId && computed) {
      return computed;
    }
    if (measured && computed) {
      return measured;
    }
    return measured
      ?? computed
      ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
  }

  private computeDepthMap() {
    const adj: Record<string, string[]> = {};
    this.nodes.forEach((node) => {
      adj[node.id] = [];
    });
    this.edges.forEach((edge) => {
      if (adj[edge.from]) {
        adj[edge.from].push(edge.to);
      }
    });

    const incoming = new Set(this.edges.map((edge) => edge.to));
    const roots = this.nodes.filter((node) => !incoming.has(node.id));

    const depthMap = new Map<string, number>();
    const queue: Array<{ id: string; depth: number }> = roots.map((root) => ({ id: root.id, depth: 0 }));
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) {
        continue;
      }
      const existing = depthMap.get(current.id);
      if (existing !== undefined && existing <= current.depth) {
        continue;
      }
      depthMap.set(current.id, current.depth);
      const children = adj[current.id] ?? [];
      children.forEach((child) => queue.push({ id: child, depth: current.depth + 1 }));
    }
    return depthMap;
  }

  private layout() {
    if (this.mapMode) {
      return;
    }

    this.ensureStartNode();

    this.nodeSizes.clear();
    const schemaCache = new Map<string, SettingsField[]>();
    this.nodes.forEach((node) => {
      const schema = schemaCache.get(node.blockId ?? "") ?? this.getSettingsSchema(node.blockId);
      schemaCache.set(node.blockId ?? "", schema);
      const isExpanded = this.activeNodeId === node.id && schema.length > 0;
      const size = this.calcNodeSize(schema, isExpanded);
      this.nodeSizes.set(node.id, size);
    });

    this.forcedDepth.clear();
    const depthMap = this.computeDepthMap();
    const adj: Record<string, string[]> = {};
    this.nodes.forEach((node) => {
      adj[node.id] = [];
    });
    this.edges.forEach((edge) => {
      if (adj[edge.from]) {
        adj[edge.from].push(edge.to);
      }
    });
    const incoming = new Set(this.edges.map((edge) => edge.to));
    const roots = this.nodes.filter((node) => !incoming.has(node.id));

    this.forcedDepth.forEach((depth, nodeId) => {
      const existing = depthMap.get(nodeId);
      if (existing === undefined || depth < existing) {
        depthMap.set(nodeId, depth);
      }
    });

    const maxDepth = Math.max(0, ...Array.from(depthMap.values()));
    const depthExtra = Array(maxDepth + 1).fill(0);
    this.nodes.forEach((node) => {
      const depth = depthMap.get(node.id) ?? 0;
      const size = this.getNodeSize(node.id);
      if (!size) {
        return;
      }
      depthExtra[depth] = Math.max(depthExtra[depth], Math.max(0, size.width - this.options.nodeWidth));
    });

    const shiftByDepth: number[] = [];
    let runningShift = 0;
    for (let depth = 0; depth <= maxDepth; depth += 1) {
      shiftByDepth[depth] = runningShift;
      runningShift += depthExtra[depth] ?? 0;
    }

    const startNode = this.nodes.find((node) => node.blockId === "start") ?? roots[0] ?? this.nodes[0];
    const baseMidline = this.midlineOverride ?? startNode?.preferredY ?? startNode?.y ?? this.midline;
    this.midline = baseMidline;
    this.midlineOverride = null;
    const midline = this.midline;
    const columns: Record<number, DragNode[]> = {};
    this.nodes.forEach((node) => {
      const depth = depthMap.get(node.id) ?? 0;
      if (!columns[depth]) {
        columns[depth] = [];
      }
      columns[depth].push(node);
    });

    const parentAvgY = new Map<string, number>();
    this.nodes.forEach((node) => {
      const parents = this.edges
        .filter((edge) => edge.to === node.id)
        .map((edge) => this.nodes.find((item) => item.id === edge.from))
        .filter((parent): parent is DragNode => !!parent);
      if (parents.length === 0) {
        return;
      }
      const avg = parents.reduce((sum, parent) => sum + parent.y, 0) / parents.length;
      parentAvgY.set(node.id, avg);
    });

    Object.entries(columns).forEach(([depthKey, column]) => {
      const depth = Number(depthKey);
      column.sort((a, b) => {
        const aParent = parentAvgY.get(a.id);
        const bParent = parentAvgY.get(b.id);
        if (aParent !== undefined && bParent !== undefined && aParent !== bParent) {
          return aParent - bParent;
        }
        const aY = a.preferredY ?? a.y;
        const bY = b.preferredY ?? b.y;
        if (aY !== bY) {
          return aY - bY;
        }
        return a.id.localeCompare(b.id);
      });

      const shift = shiftByDepth[depth] ?? 0;
      const count = column.length;
      if (count === 0) {
        return;
      }

      if (count % 2 === 1) {
        const midIndex = Math.floor(count / 2);
        const midNode = column[midIndex];
        const midSize = this.getNodeSize(midNode.id);
        midNode.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
        midNode.y = midline - midSize.height / 2;
        midNode.preferredY = midNode.y;

        for (let i = midIndex - 1; i >= 0; i -= 1) {
          const node = column[i];
          const size = this.getNodeSize(node.id);
          const below = column[i + 1];
          node.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
          node.y = below.y - size.height - this.options.gapY;
          node.preferredY = node.y;
        }

        for (let i = midIndex + 1; i < count; i += 1) {
          const node = column[i];
          const size = this.getNodeSize(node.id);
          const above = column[i - 1];
          const aboveSize = this.getNodeSize(above.id);
          node.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
          node.y = above.y + aboveSize.height + this.options.gapY;
          node.preferredY = node.y;
        }
      } else {
        const upperIndex = count / 2 - 1;
        const lowerIndex = count / 2;
        const upper = column[upperIndex];
        const lower = column[lowerIndex];
        const upperSize = this.getNodeSize(upper.id);

        upper.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
        upper.y = midline - this.options.gapY / 2 - upperSize.height;
        upper.preferredY = upper.y;

        lower.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
        lower.y = midline + this.options.gapY / 2;
        lower.preferredY = lower.y;

        for (let i = upperIndex - 1; i >= 0; i -= 1) {
          const node = column[i];
          const size = this.getNodeSize(node.id);
          const below = column[i + 1];
          node.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
          node.y = below.y - size.height - this.options.gapY;
          node.preferredY = node.y;
        }

        for (let i = lowerIndex + 1; i < count; i += 1) {
          const node = column[i];
          const size = this.getNodeSize(node.id);
          const above = column[i - 1];
          const aboveSize = this.getNodeSize(above.id);
          node.x = 80 + depth * (this.options.nodeWidth + this.options.gapX) + shift;
          node.y = above.y + aboveSize.height + this.options.gapY;
          node.preferredY = node.y;
        }
      }
    });
  }

  private ensureStartNode() {
    if (this.flowStack.length > 0) {
      return;
    }
    if (this.nodes.length === 0) {
      this.nodes.push({ id: "start", label: "开始", x: 100, y: 120, blockId: "start" });
    }
  }

  private recordNodeDepth(nodeId: string) {
    const depthMap = this.computeDepthMap();
    const depth = depthMap.get(nodeId);
    if (depth === undefined) {
      return;
    }
    const existing = this.forcedDepth.get(nodeId);
    if (existing === undefined || depth < existing) {
      this.forcedDepth.set(nodeId, depth);
    }
  }

  private getNodeSummary(node: DragNode) {
    switch (node.blockId) {
      case "enter-stage":
        return (node.settings?.stageName as string) || "未设关卡";
      case "sortie": {
        const formation = (node.settings?.formation as string) || "未设阵型";
        if (node.mapKey === "0") {
          return "";
        }
        return formation;
      }
      case "fleet":
        return `编队 ${(node.settings?.fleetNo as string) || "?"}`;
      case "resupply":
        return "补给";
      case "return-port":
        return "回港";
      case "group": {
        const repeatInfinite = node.settings?.repeatInfinite === true;
        const count = (node.settings?.repeatCount as string) || "1";
        return `次数: ${repeatInfinite ? "∞" : count}`;
      }
      case "start":
        return "开始";
      default:
        return "";
    }
  }

  private render() {
    this.nodesLayer.innerHTML = "";
    const centerLine = document.createElement("div");
    centerLine.className = "center-line";
    centerLine.style.top = `${this.midline}px`;
    this.nodesLayer.appendChild(centerLine);
    let maxX = 0;
    let maxY = 0;

    this.nodes.forEach((node) => {
      const schema = this.getSettingsSchema(node.blockId);
      if (!node.settings) {
        node.settings = this.initNodeSettings(node.blockId);
      }
      const settings = this.buildSettingsHtml(node, schema);
      const hasSettings = settings.length > 0;
      const size = this.getNodeSize(node.id);

      const el = document.createElement("div");
      el.className = "demo-node";
      if (node.blockId === "group") {
        el.classList.add("is-group");
      }
      if (node.blockId === "sortie") {
        el.classList.add("is-sortie");
      }
      if (node.blockId === "fleet") {
        el.classList.add("is-fleet");
      }
      if (node.blockId === "resupply") {
        el.classList.add("is-resupply");
      }
      if (node.blockId === "return-port") {
        el.classList.add("is-return");
      }
      const isSelected = this.activeNodeId === node.id;
      if (isSelected) {
        el.classList.add("is-selected");
      }
      if (node.status) {
        el.classList.add(`is-${node.status}`);
      }
      el.dataset.nodeId = node.id;

      const isBranchBase = this.branchBaseId === node.id;
      let offset = 0;
      if (isSelected) {
        offset -= 6;
      }
      if (isBranchBase) {
        offset -= 10;
      }

      const scale = isSelected && hasSettings ? 1.08 : isBranchBase ? 1.06 : 1;
      el.style.transform = `translate(${node.x}px, ${node.y + offset}px) scale(${scale})`;
      el.style.zIndex = isSelected ? "3" : isBranchBase ? "2" : "1";
      el.classList.toggle("is-branch-base", isBranchBase);
      const baseWidth = node.blockId === "sortie"
        ? 96
        : node.blockId === "fleet" || node.blockId === "resupply" || node.blockId === "return-port"
          ? 110
          : this.options.nodeWidth;
      el.style.width = isSelected && hasSettings ? "auto" : `${baseWidth}px`;
      el.style.height = isSelected && hasSettings ? "auto" : `${this.options.nodeHeight}px`;
      el.style.minWidth = `${baseWidth}px`;
      el.style.minHeight = `${this.options.nodeHeight}px`;
      el.style.alignItems = isSelected && hasSettings ? "flex-start" : "center";
      el.style.justifyContent = isSelected && hasSettings ? "flex-start" : "center";
      el.style.setProperty("--node-label-width", `${size.labelWidth}px`);

      el.innerHTML = `
        <span class="node-label">${node.label}</span>
        <span class="node-sub">${this.getNodeSummary(node)}</span>
        <button class="node-remove" type="button" aria-label="删除">×</button>
        ${isSelected && hasSettings ? `<div class=\"node-settings\">${settings.join("")}</div>` : ""}
        ${node.blockId === "group" && isSelected ? this.renderGroupChildren(node) : ""}
        ${node.blockId === "group" ? `<button class=\"group-enter\" type=\"button\">进入任务组</button>` : ""}
        ${node.blockId === "enter-stage" && isSelected ? `<button class=\"map-enter\" type=\"button\">进入关卡地图</button>` : ""}
      `;

      el.addEventListener("click", (event) => {
        event.stopPropagation();
        const target = event.target as HTMLElement | null;
        if (target?.closest("input, select, label")) {
          return;
        }
        if (this.activeNodeId && this.activeNodeId !== node.id) {
          this.clearNodeSize(this.activeNodeId);
          this.recordNodeDepth(this.activeNodeId);
        }
        if (this.activeNodeId !== node.id) {
          this.activeNodeId = node.id;
          this.layout();
          this.render();
          this.pendingCenterNodeId = node.id;
          window.requestAnimationFrame(() => {
            if (this.pendingCenterNodeId === node.id) {
              this.centerOnNode(node.id);
            }
          });
        }
      });

      const commitSettings = () => {
        const inputs = Array.from(el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[data-field], select[data-field]"));
        let needsRefresh = false;
        inputs.forEach((input) => {
          const key = input.dataset.field ?? "";
          if (!key) {
            return;
          }
          if (input instanceof HTMLInputElement && input.type === "checkbox") {
            node.settings![key] = input.checked;
            if (node.blockId === "group" && key === "enableCondition") {
              needsRefresh = true;
            }
            if (node.blockId === "group" && (key === "repeatInfinite" || key === "terminateEnable")) {
              needsRefresh = true;
            }
            if (node.blockId === "sortie" && key === "enemyDetect") {
              needsRefresh = true;
            }
            return;
          }
          node.settings![key] = input.value;
          if (this.mapMode && node.mapKey && key === "battlePoint") {
            node.settings![key] = `${node.mapKey}点`;
          }
          if (node.blockId === "enter-stage" && key === "stageName") {
            void this.loadMap(String(node.settings![key] ?? ""));
            needsRefresh = true;
          }
          if (node.blockId === "sortie" && (key === "enemyAction" || key === "detourFailAction" || key === "enemyThreshold")) {
            needsRefresh = true;
          }
          if (node.blockId === "group" && key === "terminateType") {
            needsRefresh = true;
          }
        });
        if (needsRefresh) {
          this.layout();
          this.render();
        }
        if (this.mapMode && node.blockId === "sortie") {
          this.persistMapNodeSettings(node);
        }
      };

      el.querySelectorAll<HTMLInputElement>("input[data-field]").forEach((input) => {
        input.addEventListener("blur", commitSettings);
        input.addEventListener("change", commitSettings);
      });
      el.querySelectorAll<HTMLSelectElement>("select[data-field]").forEach((select) => {
        select.addEventListener("change", commitSettings);
      });
      el.addEventListener("focusout", (event) => {
        const next = event.relatedTarget as HTMLElement | null;
        if (next && el.contains(next)) {
          return;
        }
        commitSettings();
        this.recordNodeDepth(node.id);
        this.clearNodeSize(node.id);
        this.layout();
        this.render();
        this.refresh();
        window.requestAnimationFrame(() => {
          this.render();
        });
        this.alignMidlineToViewport();
        const nextNode = next?.closest(".demo-node") as HTMLElement | null;
        const nextId = nextNode?.dataset.nodeId ?? null;
        if (!nextId || nextId === node.id) {
          this.pendingCenterNodeId = node.id;
          window.requestAnimationFrame(() => {
            if (this.pendingCenterNodeId === node.id) {
              this.centerOnNode(node.id);
            }
          });
        }
      });

      const settingsEl = el.querySelector<HTMLElement>(".node-settings");
      settingsEl?.addEventListener("click", (event) => {
        event.stopPropagation();
      });
      if (node.blockId === "sortie" && settingsEl) {
        this.bindEnemyConditionControls(settingsEl, node);
      }
      const enterButton = el.querySelector<HTMLButtonElement>(".group-enter");
      enterButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        // 从事件目标向上查找节点元素
        const nodeEl = (event.currentTarget as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id");
        if (nodeId) {
          this.enterGroup(nodeId);
        }
      });
      const mapEnterButton = el.querySelector<HTMLButtonElement>(".map-enter");
      mapEnterButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        // 从事件目标向上查找节点元素
        const nodeEl = (event.currentTarget as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id");
        if (nodeId) {
          void this.enterMap(nodeId);
        }
      });

      if (!this.mapMode) {
        el.addEventListener("dragstart", (event) => {
          if (!event.dataTransfer) {
            return;
          }
          const nodeEl = (event.target as Element)?.closest("[data-node-id]");
          const nodeId = nodeEl?.getAttribute("data-node-id") ?? "";
          const nodeData = this.nodes.find(n => n.id === nodeId);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(this.options.dragType, nodeId);
          event.dataTransfer.setData("text/label", nodeData?.label ?? "");
          this.movingNodeId = nodeId;
        });
        el.draggable = true;
      } else {
        el.draggable = false;
      }

      const removeButton = el.querySelector<HTMLButtonElement>(".node-remove");
      removeButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        const nodeEl = (event.currentTarget as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id") ?? "";
        this.removeNode(nodeId);
        if (this.activeNodeId === nodeId) {
          this.activeNodeId = null;
        }
        this.layout();
        this.render();
        this.alignMidlineToViewport();
      });

      this.nodesLayer.appendChild(el);
      const measuredWidth = el.offsetWidth || this.options.nodeWidth;
      const measuredHeight = el.offsetHeight || this.options.nodeHeight;
      this.measuredSizes.set(node.id, {
        width: measuredWidth,
        height: measuredHeight,
        labelWidth: size.labelWidth
      });
      if (this.activeNodeId === node.id) {
        this.nodeSizes.set(node.id, {
          width: measuredWidth,
          height: measuredHeight,
          labelWidth: size.labelWidth
        });
      }
      maxX = Math.max(maxX, node.x + measuredWidth);
      maxY = Math.max(maxY, node.y + measuredHeight);
    });

    this.connectionsLayer.innerHTML = "";
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
    marker.setAttribute("id", this.arrowId);
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "8");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "6");
    marker.setAttribute("markerHeight", "6");
    marker.setAttribute("orient", "auto");
    marker.setAttribute("markerUnits", "strokeWidth");
    const arrowPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    arrowPath.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
    arrowPath.setAttribute("fill", "var(--border)");
    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    this.connectionsLayer.appendChild(defs);
    // --- 重构连线渲染 ---
    this.edges.forEach((edge, index) => {
      const source = this.nodes.find((node) => node.id === edge.from);
      const target = this.nodes.find((node) => node.id === edge.to);
      if (!source || !target) return;

      const sourceSize = this.getNodeSize(source.id);
      const targetSize = this.getNodeSize(target.id);
      const sourceBox = { x: source.x, y: source.y, w: sourceSize.width, h: sourceSize.height };
      const targetBox = { x: target.x, y: target.y, w: targetSize.width, h: targetSize.height };

      // 四边锚点
      const getEdgeAnchors = (box: { x: number; y: number; w: number; h: number }) => [
        { x: box.x + box.w / 2, y: box.y, dir: "top" },
        { x: box.x + box.w / 2, y: box.y + box.h, dir: "bottom" },
        { x: box.x, y: box.y + box.h / 2, dir: "left" },
        { x: box.x + box.w, y: box.y + box.h / 2, dir: "right" },
      ];
      const sourceAnchors = getEdgeAnchors(sourceBox);
      const targetAnchors = getEdgeAnchors(targetBox);

      // 计算中心点斜率正负性
      const dx = (targetBox.x + targetBox.w / 2) - (sourceBox.x + sourceBox.w / 2);
      const dy = (targetBox.y + targetBox.h / 2) - (sourceBox.y + sourceBox.h / 2);
      const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
      const slopeSign = { x: sign(dx), y: sign(dy) };

      // 只允许斜率正负性一致的锚点组合
      const anchorPairs: Array<{ s: { x: number; y: number; dir: string }, t: { x: number; y: number; dir: string } }> = [];
      for (const s of sourceAnchors) {
        for (const t of targetAnchors) {
          // 水平直线
          if (s.y === t.y && slopeSign.x !== 0 && s.dir.match(/left|right/) && t.dir.match(/left|right/)) {
            if (sign(t.x - s.x) === slopeSign.x) anchorPairs.push({ s, t });
          }
          // 竖直直线
          else if (s.x === t.x && slopeSign.y !== 0 && s.dir.match(/top|bottom/) && t.dir.match(/top|bottom/)) {
            if (sign(t.y - s.y) === slopeSign.y) anchorPairs.push({ s, t });
          }
          // 斜线
          else if (s.x !== t.x && s.y !== t.y) {
            if (sign(t.x - s.x) === slopeSign.x && sign(t.y - s.y) === slopeSign.y) {
              anchorPairs.push({ s, t });
            }
          }
        }
      }

      // 检查遮挡
      const allRects = this.nodes.map((node) => {
        const sz = this.getNodeSize(node.id);
        return { id: node.id, x1: node.x, y1: node.y, x2: node.x + sz.width, y2: node.y + sz.height };
      });
      const pointInRect = (x: number, y: number, rect: { x1: number; y1: number; x2: number; y2: number }) =>
        x > rect.x1 && x < rect.x2 && y > rect.y1 && y < rect.y2;
      const segIntersects = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }) => {
        const cross = (p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }) =>
          (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
        const d1 = cross(a, b, c);
        const d2 = cross(a, b, d);
        const d3 = cross(c, d, a);
        const d4 = cross(c, d, b);
        return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
      };
      const segmentIntersectsRect = (x1: number, y1: number, x2: number, y2: number, rect: { x1: number; y1: number; x2: number; y2: number }) => {
        // 端点在矩形内
        if (pointInRect(x1, y1, rect) || pointInRect(x2, y2, rect)) return true;
        const a = { x: x1, y: y1 }, b = { x: x2, y: y2 };
        const r = [
          { x: rect.x1, y: rect.y1 }, { x: rect.x2, y: rect.y1 },
          { x: rect.x2, y: rect.y2 }, { x: rect.x1, y: rect.y2 }
        ];
        return segIntersects(a, b, r[0], r[1]) || segIntersects(a, b, r[1], r[2]) || segIntersects(a, b, r[2], r[3]) || segIntersects(a, b, r[3], r[0]);
      };

      let best: { s: { x: number; y: number }, t: { x: number; y: number }, dist: number } | null = null;
      for (const { s, t } of anchorPairs) {
        const dist = Math.hypot(t.x - s.x, t.y - s.y);
        const blocked = allRects.some(rect => rect.id !== source.id && rect.id !== target.id && segmentIntersectsRect(s.x, s.y, t.x, t.y, rect));
        if (!blocked && (!best || dist < best.dist)) {
          best = { s, t, dist };
        }
      }

      // 若无合法直线则不画（后续可扩展L型）
      if (best) {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", `M ${best.s.x} ${best.s.y} L ${best.t.x} ${best.t.y}`);
        path.setAttribute("class", "demo-connection");
        path.setAttribute("marker-end", `url(#${this.arrowId})`);
        if (target.status === "done") path.classList.add("is-done");
        path.dataset.edgeIndex = `${index}`;
        this.connectionsLayer.appendChild(path);
      }
    });

    this.renderGuide();

    const width = Math.max(maxX + 160, this.host.clientWidth);
    const height = Math.max(maxY + 160, this.host.clientHeight);
    this.nodesLayer.style.width = `${width}px`;
    this.nodesLayer.style.height = `${height}px`;
    this.connectionsLayer.style.width = `${width}px`;
    this.connectionsLayer.style.height = `${height}px`;
    this.connectionsLayer.setAttribute("viewBox", `0 0 ${width} ${height}`);
    this.connectionsLayer.setAttribute("preserveAspectRatio", "none");
    this.applyViewport();
  }

  public refresh() {
    this.render();
  }

  public alignMidlineToViewport() {
    const rect = this.host.getBoundingClientRect();
    const scrollTop = this.host.scrollTop || 0;
    const centerY = (scrollTop + rect.height / 2 - this.panY) / this.zoom;
    this.midlineOverride = centerY;
    this.layout();
    this.render();
  }

  public centerStartNode() {
    this.centerStartNodeInternal();
  }

  public centerNodeById(nodeId: string) {
    window.requestAnimationFrame(() => {
      this.centerOnNode(nodeId);
    });
  }

  private getSettingsSchema(blockId?: string): SettingsField[] {
    switch (blockId) {
      case "enter-stage":
        return [
          { key: "stageName", label: "关卡名称", type: "text", placeholder: "例如 ex11" },
          { key: "battlePoint", label: "出击点", type: "text", placeholder: "α/β 留空则为默认" }
        ];
      case "sortie":
        return [
          { key: "enemyDetect", label: "敌方阵容检测", type: "checkbox" },
          { key: "enemyThreshold", label: "触发条件数", type: "text", placeholder: "0" },
          { key: "battlePoint", label: "战斗点位", type: "select", options: ["A点", "B点", "C点", "D点", "E点", "F点", "G点", "H点", "I点", "J点", "K点", "L点", "M点", "N点", "O点"] },
          { key: "formation", label: "战斗阵型", type: "select", options: ["单纵", "复纵", "轮形", "梯形", "单横"] },
        ];
      case "fleet":
        return [
          { key: "fleetNo", label: "编队", type: "select", options: ["1", "2", "3", "4"] },
          { key: "pair1", label: "1", type: "pair", options: ["船A", "船B", "船C"], placeholder: "装1" },
          { key: "pair2", label: "2", type: "pair", options: ["船A", "船B", "船C"], placeholder: "装2" },
          { key: "pair3", label: "3", type: "pair", options: ["船A", "船B", "船C"], placeholder: "装3" },
          { key: "pair4", label: "4", type: "pair", options: ["船A", "船B", "船C"], placeholder: "装4" },
          { key: "pair5", label: "5", type: "pair", options: ["船A", "船B", "船C"], placeholder: "装5" },
          { key: "pair6", label: "6", type: "pair", options: ["船A", "船B", "船C"], placeholder: "装6" }
        ];
      case "group":
        return [
          { key: "repeatCount", label: "执行次数", type: "text", placeholder: "1" },
          { key: "enableCondition", label: "执行条件", type: "checkbox" },
          { key: "startTime", label: "启动时间", type: "text", placeholder: "例如 08:00" }
        ];
      case "return-port":
      case "start":
      case "resupply":
      default:
        return [];
    }
  }

  private initNodeSettings(blockId?: string) {
    if (blockId === "group") {
      return {
        repeatCount: "1",
        repeatInfinite: false,
        enableCondition: false,
        startTime: "",
        terminateEnable: false,
        terminateType: "到时间终止",
        terminateTime: "",
        terminateSalvage: "0",
        terminatePanty: "50"
      } as DragNode["settings"];
    }
    const schema = this.getSettingsSchema(blockId);
    const settings: Record<string, string | boolean | Array<{ metric: string; shipType: string; operator: string; value: string }>> = {};
    schema.forEach((field) => {
      if (field.type === "pair") {
        settings[`${field.key}.ship`] = field.options?.[0] ?? "";
        settings[`${field.key}.equip`] = "装1";
        return;
      }
      if (field.type === "checkbox") {
        settings[field.key] = false;
      } else if (field.type === "select") {
        settings[field.key] = field.key === "battlePoint" ? "" : (field.options?.[0] ?? "");
      } else if (field.key === "repeatCount") {
        settings[field.key] = "1";
      } else {
        settings[field.key] = "";
      }
    });
    if (blockId === "sortie") {
      settings.enemyDetect = false;
      settings.enemyThreshold = "0";
      settings.enemyConditions = [];
      settings.enemyAction = "撤退";
      settings.detourFailAction = "退出游戏";
      settings.remoteSupport = false;
      settings.battlePoint = "";
    }
    if (blockId === "enter-stage") {
      const stageName = String(settings.stageName ?? "");
      if (stageName) {
        void this.loadMap(stageName);
      }
    }
    return settings;
  }

  // 新增: 支持 mapType/isDetour
  private buildSettingsHtml(node: DragNode, schema: SettingsField[], opts?: { mapType?: string, isDetour?: boolean }) {
    if (!node.settings) return [];
    if (opts?.mapType === "Resource") return [];
    if (node.blockId === "group") return this.buildGroupSettings(node);
    if (opts?.isDetour && node.blockId === "sortie") {
      return [
        `<label class=\"checkbox\"><span>本点为迂回点，相关设置请在地图配置中调整</span></label>`,
        ...schema.map(field => this.renderSettingField(node, field))
      ];
    }
    if (node.blockId === "sortie") return this.buildSortieSettings(node);
    return schema.map(field => this.renderSettingField(node, field));
  }

  // 新增：渲染单个设置项，兼容 buildSettingsHtml
  private renderSettingField(node: DragNode, field: SettingsField): string {
    const value = node.settings?.[field.key];
    if (field.key === "startTime" && node.settings?.enableCondition !== true) return "";
    if (field.type === "pair") {
      const shipValue = node.settings?.[`${field.key}.ship`] as string | undefined;
      const equipValue = node.settings?.[`${field.key}.equip`] as string | undefined;
      const shipOptions = (field.options ?? [])
        .map((option) => `<option ${shipValue === option ? "selected" : ""}>${option}</option>`)
        .join("");
      const equipOptions = ["装1", "装2", "装3", "装4", "装5", "装6"]
        .map((option) => `<option ${equipValue === option ? "selected" : ""}>${option}</option>`)
        .join("");
      return `
        <label class=\"pair\">
          <span>船位${field.label}</span>
          <div class=\"pair-fields\">
            <select data-field=\"${field.key}.ship\">${shipOptions}</select>
            <select data-field=\"${field.key}.equip\">${equipOptions}</select>
          </div>
        </label>
      `;
    }
    if (field.type === "select") {
      const options = (field.options ?? [])
        .map((option) => `<option ${value === option ? "selected" : ""}>${option}</option>`)
        .join("");
      return `
        <label>
          <span>${field.label}</span>
          <select data-field=\"${field.key}\">
            ${options}
          </select>
        </label>
      `;
    }
    if (field.type === "checkbox") {
      const checked = value === true ? "checked" : "";
      return `
        <label class=\"checkbox\">
          <span>${field.label}</span>
          <input type=\"checkbox\" data-field=\"${field.key}\" ${checked} />
        </label>
      `;
    }
    if (field.key === "repeatCount") {
      const textValue = typeof value === "string" ? value : String(value ?? "1");
      return `
      <label>
        <span>${field.label}</span>
        <input type=\"number\" min=\"1\" step=\"1\" data-field=\"${field.key}\" value=\"${textValue}\" />
      </label>
    `;
    }
    if (field.key === "startTime") {
      const textValue = typeof value === "string" ? value : "";
      return `
      <label>
        <span>${field.label}</span>
        <input type=\"time\" data-field=\"${field.key}\" value=\"${textValue}\" />
      </label>
    `;
    }
    const textValue = typeof value === "string" ? value : "";
    return `
      <label>
        <span>${field.label}</span>
        <input type=\"text\" data-field=\"${field.key}\" placeholder=\"${field.placeholder ?? ""}\" value=\"${textValue}\" />
      </label>
    `;
  }

  private renderGroupChildren(node: DragNode) {
    const children = node.children ?? [];
    if (children.length > 0) {
      return `
        <div class=\"group-children\">
          ${children.map((child) => `<span class=\"group-chip\">${child.label}</span>`).join("")}
        </div>
      `;
    }
    const flowNodes = node.groupFlow?.nodes?.filter((child) => child.blockId !== "start") ?? [];
    if (flowNodes.length === 0) {
      return `<div class=\"group-children empty\">拖入任务到任务组</div>`;
    }
    return `
      <div class=\"group-children\">
        ${flowNodes.map((child) => `<span class=\"group-chip\">${child.label}</span>`).join("")}
      </div>
    `;
  }

  private buildGroupSettings(node: DragNode) {
    const repeatCount = (node.settings?.repeatCount as string) ?? "1";
    const repeatInfinite = node.settings?.repeatInfinite === true;
    const enableCondition = node.settings?.enableCondition === true;
    const startTime = (node.settings?.startTime as string) ?? "";
    const terminateEnable = node.settings?.terminateEnable === true;
    const terminateType = (node.settings?.terminateType as string) ?? "到时间终止";
    const terminateTime = (node.settings?.terminateTime as string) ?? "";
    const terminateSalvage = (node.settings?.terminateSalvage as string) ?? "0";
    const terminatePanty = (node.settings?.terminatePanty as string) ?? "50";

    const terminateOptions = [
      "到时间终止",
      "船舱满终止",
      "捞船上限终止",
      "胖次满终止"
    ]
      .map((option) => `<option ${terminateType === option ? "selected" : ""}>${option}</option>`)
      .join("");

    const terminateExtra = terminateEnable
      ? terminateType === "到时间终止"
        ? `
          <label>
            <span>终止时间</span>
            <input type=\"time\" data-field=\"terminateTime\" value=\"${terminateTime}\" />
          </label>
        `
        : terminateType === "捞船上限终止"
          ? `
            <label>
              <span>捞船上限</span>
              <input type=\"number\" min=\"0\" max=\"500\" step=\"1\" data-field=\"terminateSalvage\" value=\"${terminateSalvage}\" />
            </label>
          `
          : terminateType === "胖次满终止"
            ? `
              <label>
                <span>胖次上限</span>
                <input type=\"number\" min=\"0\" max=\"50\" step=\"1\" data-field=\"terminatePanty\" value=\"${terminatePanty}\" />
              </label>
            `
            : ""
      : "";

    return [
      `
        <label>
          <span>执行次数</span>
          <input type=\"number\" min=\"1\" step=\"1\" data-field=\"repeatCount\" value=\"${repeatCount}\" ${repeatInfinite ? "disabled" : ""} />
        </label>
      `,
      `
        <label class=\"checkbox\">
          <span>无穷</span>
          <input type=\"checkbox\" data-field=\"repeatInfinite\" ${repeatInfinite ? "checked" : ""} />
        </label>
      `,
      `
        <label class=\"checkbox\">
          <span>执行条件</span>
          <input type=\"checkbox\" data-field=\"enableCondition\" ${enableCondition ? "checked" : ""} />
        </label>
      `,
      enableCondition
        ? `
          <label>
            <span>启动时间</span>
            <input type=\"time\" data-field=\"startTime\" value=\"${startTime}\" />
          </label>
        `
        : "",
      `
        <label class=\"checkbox\">
          <span>终止条件</span>
          <input type=\"checkbox\" data-field=\"terminateEnable\" ${terminateEnable ? "checked" : ""} />
        </label>
      `,
      terminateEnable
        ? `
          <label>
            <span>终止方式</span>
            <select data-field=\"terminateType\">${terminateOptions}</select>
          </label>
        `
        : "",
      terminateExtra
    ].filter(Boolean);
  }

  private bindEnemyConditionControls(container: HTMLElement, node: DragNode) {
    const addButton = container.querySelector<HTMLButtonElement>(".enemy-add");
    addButton?.addEventListener("click", () => {
      const conditions = this.getEnemyConditions(node);
      conditions.push({ metric: "船数", shipType: "驱逐", operator: ">=", value: "1" });
      node.settings!.enemyConditions = conditions;
      if (this.mapMode && node.blockId === "sortie") {
        this.persistMapNodeSettings(node);
      }
      this.layout();
      this.render();
    });

    container.querySelectorAll<HTMLButtonElement>(".cond-remove").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.condIndex);
        const conditions = this.getEnemyConditions(node).filter((_, idx) => idx !== index);
        node.settings!.enemyConditions = conditions;
        if (this.mapMode && node.blockId === "sortie") {
          this.persistMapNodeSettings(node);
        }
        this.layout();
        this.render();
      });
    });

    container.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-cond-index]").forEach((input) => {
      input.addEventListener("change", () => {
        const index = Number(input.dataset.condIndex);
        const key = input.dataset.condKey as "metric" | "shipType" | "operator" | "value";
        const conditions = this.getEnemyConditions(node);
        if (!conditions[index]) {
          return;
        }
        conditions[index] = { ...conditions[index], [key]: input.value };
        node.settings!.enemyConditions = conditions;
        if (this.mapMode && node.blockId === "sortie") {
          this.persistMapNodeSettings(node);
        }
        this.layout();
        this.render();
      });
    });
  }

  private buildSortieSettings(node: DragNode) {
    if (node.mapKey === "0") {
      return [];
    }
    const enemyDetect = node.settings?.enemyDetect === true;
    const enemyThreshold = (node.settings?.enemyThreshold as string) ?? "0";
    const conditions = this.getEnemyConditions(node);
    const enemyAction = (node.settings?.enemyAction as string) ?? "撤退";
    const detourFailAction = (node.settings?.detourFailAction as string) ?? "退出游戏";
    const formation = node.settings?.formation as string | undefined;
    const remoteSupport = node.settings?.remoteSupport === true;
    const formationOptions = ["单纵", "复纵", "轮形", "梯形", "单横"]
      .map((option) => `<option ${formation === option ? "selected" : ""}>${option}</option>`)
      .join("");

    const enemySection = enemyDetect
      ? `
        <label>
          <span>触发条件数</span>
          <div class=\"enemy-threshold\">
            <input type=\"number\" min=\"0\" step=\"1\" data-field=\"enemyThreshold\" value=\"${enemyThreshold}\" />
            <button class=\"enemy-add\" type=\"button\">＋</button>
          </div>
        </label>
        <div class=\"enemy-conditions\">
          ${conditions.map((cond, index) => this.renderEnemyCondition(cond, index)).join("")}
        </div>
        <label>
          <span>满足条件时</span>
          <select data-field=\"enemyAction\">
            <option ${enemyAction === "撤退" ? "selected" : ""}>撤退</option>
            <option ${enemyAction === "迂回" ? "selected" : ""}>迂回</option>
          </select>
        </label>
        ${enemyAction === "迂回" ? `
          <label>
            <span>迂回失败时</span>
            <select data-field=\"detourFailAction\">
              <option ${detourFailAction === "退出游戏" ? "selected" : ""}>退出游戏</option>
              <option ${detourFailAction === "继续战斗" ? "selected" : ""}>继续战斗</option>
            </select>
          </label>
        ` : ""}
      `
      : "";

    return [
      `
        <label class=\"checkbox\">
          <span>敌方阵容检测</span>
          <input type=\"checkbox\" data-field=\"enemyDetect\" ${enemyDetect ? "checked" : ""} />
        </label>
      `,
      enemySection,
      `
        <label>
          <span>战斗阵型</span>
          <select data-field=\"formation\">${formationOptions}</select>
        </label>
      `,
      `
        <label class=\"checkbox\">
          <span>开启远程支援</span>
          <input type=\"checkbox\" data-field=\"remoteSupport\" ${remoteSupport ? "checked" : ""} />
        </label>
      `,
      ""
    ].filter(Boolean);
  }

  private getEnemyConditions(node: DragNode) {
    const raw = node.settings?.enemyConditions;
    if (Array.isArray(raw)) {
      return raw as Array<{ metric: string; shipType: string; operator: string; value: string }>;
    }
    return [];
  }

  private renderEnemyCondition(cond: { metric: string; shipType: string; operator: string; value: string }, index: number) {
    const metricOptions = [
      "船型",
      "总等级",
      "船数",
      "旗舰等级",
      "旗舰类型",
      "旗舰航速",
      "最低航速",
      "最高航速",
      "平均航速",
      "总幸运"
    ];
    const shipTypeOptions = [
      "所有",
      "航母",
      "轻母",
      "装母",
      "战列",
      "航战",
      "战巡",
      "重巡",
      "航巡",
      "雷巡",
      "轻巡",
      "重炮",
      "驱逐",
      "导潜",
      "潜艇",
      "炮潜",
      "补给",
      "导驱",
      "防驱",
      "导巡",
      "防巡",
      "大巡",
      "导战",
      "其他"
    ];
    const operatorList = [">=", "<="];

    const metricWidth = Math.max(...metricOptions.map((option) => option.length)) + 8;
    const shipWidth = Math.max(...shipTypeOptions.map((option) => option.length)) + 4;
    const operatorWidth = Math.max(...operatorList.map((option) => option.length)) + 6;

    const metricSelect = metricOptions
      .map((option) => `<option ${cond.metric === option ? "selected" : ""}>${option}</option>`)
      .join("");
    const shipOptions = shipTypeOptions
      .map((option) => `<option ${cond.shipType === option ? "selected" : ""}>${option}</option>`)
      .join("");
    const operatorOptions = operatorList
      .map((option) => `<option ${cond.operator === option ? "selected" : ""}>${option}</option>`)
      .join("");

    const isSimple = cond.metric === "旗舰类型";
    const hideShipType = ["旗舰等级", "总等级", "旗舰航速", "最高航速", "最低航速", "平均航速"].includes(cond.metric);
    const allowDecimal = ["旗舰航速", "最高航速", "最低航速", "平均航速"].includes(cond.metric);
    let minValue = "1";
    let maxValue = "";
    if (cond.metric === "总等级") {
      maxValue = "660";
    } else if (cond.metric === "船数") {
      minValue = "0";
      maxValue = "6";
    } else if (cond.metric === "旗舰等级") {
      maxValue = "110";
    }
    const stepValue = allowDecimal ? "0.1" : "1";
    const summary = this.formatEnemyCondition(cond);
    return `
      <div class=\"condition-row${isSimple ? " is-simple" : ""}\" data-index=\"${index}\" data-tooltip=\"${summary}\">
        <select style=\"min-width:18ch;width:${metricWidth}ch\" data-cond-index=\"${index}\" data-cond-key=\"metric\">${metricSelect}</select>
        ${hideShipType ? "" : `<select style=\"min-width:12ch;width:${shipWidth}ch\" data-cond-index=\"${index}\" data-cond-key=\"shipType\">${shipOptions}</select>`}
        ${isSimple ? "" : `<select style=\"min-width:10ch;width:${operatorWidth}ch\" data-cond-index=\"${index}\" data-cond-key=\"operator\">${operatorOptions}</select>`}
        ${isSimple ? "" : `<input type=\"number\" min=\"${minValue}\" ${maxValue ? `max=\\"${maxValue}\\"` : ""} step=\"${stepValue}\" data-cond-index=\"${index}\" data-cond-key=\"value\" value=\"${cond.value}\" />`}
        <button class=\"cond-remove\" type=\"button\" data-cond-index=\"${index}\">×</button>
      </div>
    `;
  }

  private async loadMap(stageName: string) {
    const trimmed = stageName.trim();
    if (!trimmed) {
      this.mapData = null;
      this.mapStage = null;
      return;
    }
    const fileName = trimmed.endsWith(".json") ? trimmed : `${trimmed}.json`;
    if (this.mapStage === fileName) {
      return;
    }
    try {
      // maps 目录通过 vite 插件中间件在 /maps/ 路径提供服务
      const url = `/maps/${fileName}`;
      const response = await fetch(url);
      if (!response.ok) {
        this.mapData = null;
        this.mapStage = null;
        console.warn(`Failed to load map: ${fileName}, status: ${response.status}`);
        return;
      }
      // 新格式：type/detour/night/next/pos，兼容旧position
      this.mapData = await response.json();
      this.mapStage = fileName;
      if (!this.mapMode) {
        this.layout();
        this.render();
      }
    } catch (e) {
      this.mapData = null;
      this.mapStage = null;
      console.error('loadMap error:', e);
    }
  }

  private buildMapFlow(parentNode: DragNode) {
    if (!this.mapData) {
      return { nodes: [], edges: [] };
    }
    const entries: [string, MapPoint][] = Object.entries(this.mapData ?? {});
    // 支持pos和position两种格式
    const xs = entries.map(([, data]) => Array.isArray(data.pos) ? data.pos[0] : Array.isArray(data.position) ? data.position[0] : 0);
    const ys = entries.map(([, data]) => Array.isArray(data.pos) ? data.pos[1] : Array.isArray(data.position) ? data.position[1] : 0);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const padding = 80;

    const nodes: DragNode[] = entries.map(([key, data]) => {
      // 类型映射
      let blockId = "sortie";
      if (data.type === "Start") blockId = "start";
      else if (data.type === "Boss") blockId = "sortie";
      else if (data.type === "Resource") blockId = "resupply";
      else if (data.type === "Normal") blockId = "sortie";
      // 设置同步
      const settings: Record<string, unknown> = {
        detour: data.detour,
        night: data.night,
        battlePoint: key,
      };
      // 支持pos和position两种格式
      const pos = Array.isArray(data.pos) ? data.pos : Array.isArray(data.position) ? data.position : [0, 0];
      return {
        id: `map_${key}`,
        label: key === "0" ? "出发点" : `${key}点`,
        x: pos[0] - minX + padding,
        y: pos[1] - minY + padding,
        blockId,
        settings,
        mapKey: key
      };
    });
    const mapOnly = nodes.filter((node) => node.mapKey);
    if (mapOnly.length > 1) {
      const bounds = mapOnly.reduce(
        (acc, node) => ({
          minX: Math.min(acc.minX, node.x),
          minY: Math.min(acc.minY, node.y),
          maxX: Math.max(acc.maxX, node.x),
          maxY: Math.max(acc.maxY, node.y)
        }),
        { minX: Number.POSITIVE_INFINITY, minY: Number.POSITIVE_INFINITY, maxX: Number.NEGATIVE_INFINITY, maxY: Number.NEGATIVE_INFINITY }
      );
      const width = Math.max(1, bounds.maxX - bounds.minX);
      const height = Math.max(1, bounds.maxY - bounds.minY);
      const areaPerNode = (width * height) / mapOnly.length;
      const targetAreaPerNode = 9000;
      const scale = Math.min(1.6, Math.max(1, Math.sqrt(targetAreaPerNode / areaPerNode)));
      if (scale > 1.01) {
        const centerX = (bounds.minX + bounds.maxX) / 2;
        const centerY = (bounds.minY + bounds.maxY) / 2;
        mapOnly.forEach((node) => {
          node.x = centerX + (node.x - centerX) * scale;
          node.y = centerY + (node.y - centerY) * scale;
        });
      }
    }
    const edges: DragEdge[] = [];
    entries.forEach(([key, data]) => {
      (data.next ?? []).forEach((next) => {
        edges.push({ from: `map_${key}`, to: `map_${next}` });
      });
    });
    const zeroNode = nodes.find((node) => node.mapKey === "0");
    if (zeroNode) {
      const gap = 24;
      const nodeHeight = this.options.nodeHeight;
      const getBaseWidth = (blockId?: string) => {
        if (blockId === "sortie") {
          return 110;
        }
        if (blockId === "fleet" || blockId === "resupply" || blockId === "return-port") {
          return 120;
        }
        return this.options.nodeWidth;
      };
      const mapNodes = nodes.filter((node) => node.mapKey);
      const mapRects = mapNodes.map((node) => {
        const width = getBaseWidth(node.blockId);
        return { x1: node.x, y1: node.y, x2: node.x + width, y2: node.y + nodeHeight };
      });
      const bounds = mapRects.reduce(
        (acc, rect) => ({
          minX: Math.min(acc.minX, rect.x1),
          minY: Math.min(acc.minY, rect.y1),
          maxX: Math.max(acc.maxX, rect.x2),
          maxY: Math.max(acc.maxY, rect.y2)
        }),
        { minX: Number.POSITIVE_INFINITY, minY: Number.POSITIVE_INFINITY, maxX: Number.NEGATIVE_INFINITY, maxY: Number.NEGATIVE_INFINITY }
      );

      const toCenter = (x: number, y: number, width: number) => ({
        x: x + width / 2,
        y: y + nodeHeight / 2
      });
      const segment = (from: DragNode, to: DragNode) => {
        const fromWidth = getBaseWidth(from.blockId);
        const toWidth = getBaseWidth(to.blockId);
        const a = toCenter(from.x, from.y, fromWidth);
        const b = toCenter(to.x, to.y, toWidth);
        return { a, b };
      };
      const existingSegments = edges
        .map((edge) => {
          const from = nodes.find((node) => node.id === edge.from);
          const to = nodes.find((node) => node.id === edge.to);
          if (!from || !to) {
            return null;
          }
          return segment(from, to);
        })
        .filter((seg): seg is { a: { x: number; y: number }; b: { x: number; y: number } } => !!seg);

      const rectIntersects = (a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) => {
        return !(a.x2 <= b.x1 || a.x1 >= b.x2 || a.y2 <= b.y1 || a.y1 >= b.y2);
      };
      const orientation = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => {
        const val = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
        if (val === 0) {
          return 0;
        }
        return val > 0 ? 1 : 2;
      };
      const onSegment = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => {
        return q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) && q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y);
      };
      const segmentsIntersect = (s1: { a: { x: number; y: number }; b: { x: number; y: number } }, s2: { a: { x: number; y: number }; b: { x: number; y: number } }) => {
        const o1 = orientation(s1.a, s1.b, s2.a);
        const o2 = orientation(s1.a, s1.b, s2.b);
        const o3 = orientation(s2.a, s2.b, s1.a);
        const o4 = orientation(s2.a, s2.b, s1.b);
        if (o1 !== o2 && o3 !== o4) {
          return true;
        }
        if (o1 === 0 && onSegment(s1.a, s2.a, s1.b)) {
          return true;
        }
        if (o2 === 0 && onSegment(s1.a, s2.b, s1.b)) {
          return true;
        }
        if (o3 === 0 && onSegment(s2.a, s1.a, s2.b)) {
          return true;
        }
        if (o4 === 0 && onSegment(s2.a, s1.b, s2.b)) {
          return true;
        }
        return false;
      };
      const boundsRect = { x1: bounds.minX, y1: bounds.minY, x2: bounds.maxX, y2: bounds.maxY };
      const fleetWidth = getBaseWidth("fleet");
      const resupplyWidth = getBaseWidth("resupply");
      const laneOffsets = [0, -60, 60, -120, 120, -180, 180];
      const candidates: Array<{ fleet: { x: number; y: number }; resupply: { x: number; y: number }; score: number }> = [];

      const scoreCandidate = (fleetPos: { x: number; y: number }, resupplyPos: { x: number; y: number }) => {
        const fleetRect = { x1: fleetPos.x, y1: fleetPos.y, x2: fleetPos.x + fleetWidth, y2: fleetPos.y + nodeHeight };
        const resupplyRect = { x1: resupplyPos.x, y1: resupplyPos.y, x2: resupplyPos.x + resupplyWidth, y2: resupplyPos.y + nodeHeight };
        let overlapCount = 0;
        mapRects.forEach((rect) => {
          if (rectIntersects(rect, fleetRect) || rectIntersects(rect, resupplyRect)) {
            overlapCount += 1;
          }
        });
        let insideCount = 0;
        if (rectIntersects(boundsRect, fleetRect)) {
          insideCount += 1;
        }
        if (rectIntersects(boundsRect, resupplyRect)) {
          insideCount += 1;
        }
        const fleetNode: DragNode = { id: "map_fleet", label: "编队", x: fleetPos.x, y: fleetPos.y, blockId: "fleet" };
        const resupplyNode: DragNode = { id: "map_resupply", label: "补给", x: resupplyPos.x, y: resupplyPos.y, blockId: "resupply" };
        const newSegments = [segment(fleetNode, resupplyNode), segment(resupplyNode, zeroNode)];
        let intersectCount = 0;
        newSegments.forEach((seg) => {
          existingSegments.forEach((existing) => {
            if (segmentsIntersect(seg, existing)) {
              intersectCount += 1;
            }
          });
        });
        const zeroWidth = getBaseWidth(zeroNode.blockId);
        const zeroCenter = toCenter(zeroNode.x, zeroNode.y, zeroWidth);
        const resupplyCenter = toCenter(resupplyPos.x, resupplyPos.y, resupplyWidth);
        const dist = Math.hypot(resupplyCenter.x - zeroCenter.x, resupplyCenter.y - zeroCenter.y);
        return overlapCount * 10000 + insideCount * 2000 + intersectCount * 100 + dist * 0.1;
      };

      const pushCandidate = (fleetPos: { x: number; y: number }, resupplyPos: { x: number; y: number }) => {
        const score = scoreCandidate(fleetPos, resupplyPos);
        candidates.push({ fleet: fleetPos, resupply: resupplyPos, score });
      };

      laneOffsets.forEach((offset) => {
        const leftResupplyX = bounds.minX - padding - resupplyWidth;
        const leftResupplyY = zeroNode.y + offset;
        pushCandidate(
          { x: leftResupplyX - gap - fleetWidth, y: leftResupplyY },
          { x: leftResupplyX, y: leftResupplyY }
        );

        const rightResupplyX = bounds.maxX + padding;
        const rightResupplyY = zeroNode.y + offset;
        pushCandidate(
          { x: rightResupplyX + resupplyWidth + gap, y: rightResupplyY },
          { x: rightResupplyX, y: rightResupplyY }
        );

        const topResupplyX = zeroNode.x + offset;
        const topResupplyY = bounds.minY - padding - nodeHeight;
        pushCandidate(
          { x: topResupplyX, y: topResupplyY - gap - nodeHeight },
          { x: topResupplyX, y: topResupplyY }
        );

        const bottomResupplyX = zeroNode.x + offset;
        const bottomResupplyY = bounds.maxY + padding;
        pushCandidate(
          { x: bottomResupplyX, y: bottomResupplyY + nodeHeight + gap },
          { x: bottomResupplyX, y: bottomResupplyY }
        );
      });

      candidates.sort((a, b) => a.score - b.score);
      const best = candidates[0];
      const fleetNode: DragNode = {
        id: "map_fleet",
        label: "编队",
        x: best.fleet.x,
        y: best.fleet.y,
        blockId: "fleet",
        settings: this.initNodeSettings("fleet")
      };
      const resupplyNode: DragNode = {
        id: "map_resupply",
        label: "补给",
        x: best.resupply.x,
        y: best.resupply.y,
        blockId: "resupply",
        settings: this.initNodeSettings("resupply")
      };
      nodes.push(fleetNode, resupplyNode);
      edges.push({ from: fleetNode.id, to: resupplyNode.id });
      edges.push({ from: resupplyNode.id, to: zeroNode.id });
    }
    return { nodes, edges };
  }

  private persistMapNodeSettings(node: DragNode) {
    if (!this.mapMode || !this.mapParentNodeId || !node.mapKey) {
      return;
    }
    const parent = this.flowStack[this.flowStack.length - 1]?.nodes.find((item) => item.id === this.mapParentNodeId)
      ?? this.nodes.find((item) => item.id === this.mapParentNodeId);
    if (!parent) {
      return;
    }
    const mapPoints = (parent.settings?.mapPoints as Record<string, DragNode["settings"]> | undefined) ?? {};
    mapPoints[node.mapKey] = JSON.parse(JSON.stringify(node.settings ?? {}));
    if (!parent.settings) {
      parent.settings = {};
    }
    parent.settings.mapPoints = mapPoints;
  }

  private async enterMap(nodeId: string) {
    const node = this.nodes.find((item) => item.id === nodeId);
    if (!node || node.blockId !== "enter-stage") {
      return;
    }
    const stageName = String(node.settings?.stageName ?? "").trim();
    if (!stageName) {
      return;
    }
    await this.loadMap(stageName);
    if (!this.mapData) {
      return;
    }
    this.flowStack.push({ label: "关卡地图", nodes: this.nodes, edges: this.edges });
    this.mapMode = true;
    this.mapParentNodeId = node.id;
    const flow = this.buildMapFlow(node);
    this.nodes = flow.nodes;
    this.edges = flow.edges;
    this.activeNodeId = null;
    this.updateBreadcrumb();
    this.render();
  }

  private formatEnemyCondition(cond: { metric: string; shipType: string; operator: string; value: string }) {
    if (cond.metric === "旗舰类型") {
      return `旗舰类型=${cond.shipType}`;
    }
    if (cond.metric === "船数") {
      return `${cond.shipType}总数${cond.operator}${cond.value}`;
    }
    return `${cond.shipType}${cond.metric}${cond.operator}${cond.value}`;
  }

  private appendToFlow(flow: { nodes: DragNode[]; edges: DragEdge[] }, node: DragNode) {
    if (flow.nodes.length === 0) {
      node.x = 120;
      node.y = 120;
      flow.nodes.push(node);
      return;
    }
    const tail = flow.nodes.find((item) => !flow.edges.some((edge) => edge.from === item.id)) ?? flow.nodes[flow.nodes.length - 1];
    flow.nodes.push(node);
    flow.edges.push({ from: tail.id, to: node.id });
  }

  private enterGroup(groupId: string) {
    if (this.mapMode) {
      return;
    }
    const groupNode = this.nodes.find((node) => node.id === groupId);
    if (!groupNode) {
      return;
    }
    if (!groupNode.groupFlow) {
      groupNode.groupFlow = { nodes: [], edges: [] };
    }
    this.flowStack.push({ label: groupNode.label, nodes: this.nodes, edges: this.edges });
    this.nodes = groupNode.groupFlow.nodes;
    this.edges = groupNode.groupFlow.edges;
    this.activeNodeId = null;
    this.updateBreadcrumb();
    this.layout();
    this.render();
  }

  private exitTo(level: number) {
    if (level < 0 || level >= this.flowStack.length) {
      return;
    }
    const target = this.flowStack[level];
    this.flowStack = this.flowStack.slice(0, level);
    this.nodes = target.nodes;
    this.edges = target.edges;
    this.activeNodeId = null;
    this.mapMode = false;
    this.mapParentNodeId = null;
    this.updateBreadcrumb();
    this.layout();
    this.render();
    if (!this.mapMode) {
      this.refresh();
    }
  }

  private updateBreadcrumb() {
    if (this.flowStack.length === 0) {
      this.breadcrumb.innerHTML = "";
      this.breadcrumb.classList.add("is-hidden");
      return;
    }
    this.breadcrumb.classList.remove("is-hidden");
    const parts = [
      `<button data-level=\"-1\">主流程</button>`,
      ...this.flowStack.map((item, index) => `<span>/</span><button data-level=\"${index}\">${item.label}</button>`)
    ];
    this.breadcrumb.innerHTML = parts.join("");
    this.breadcrumb.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.addEventListener("click", () => {
        const level = Number(button.dataset.level);
        if (level === -1) {
          this.exitTo(0);
          this.flowStack = [];
          this.updateBreadcrumb();
          this.layout();
          this.render();
        } else {
          this.exitTo(level);
        }
      });
    });
  }

  private pointToSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
    const ax = px - x1;
    const ay = py - y1;
    const bx = x2 - x1;
    const by = y2 - y1;

    const dot = ax * bx + ay * by;
    const lenSq = bx * bx + by * by;
    let param = -1;
    if (lenSq !== 0) {
      param = dot / lenSq;
    }

    let xx = x1;
    let yy = y1;
    if (param > 1) {
      xx = x2;
      yy = y2;
    } else if (param > 0) {
      xx = x1 + param * bx;
      yy = y1 + param * by;
    }

    const dx = px - xx;
    const dy = py - yy;
    return Math.hypot(dx, dy);
  }

  private removeNode(nodeId: string) {
    const incoming = this.edges.filter((edge) => edge.to === nodeId).map((edge) => edge.from);
    const outgoing = this.edges.filter((edge) => edge.from === nodeId).map((edge) => edge.to);
    this.edges = this.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId);
    incoming.forEach((from) => {
      outgoing.forEach((to) => {
        if (!this.edges.some((edge) => edge.from === from && edge.to === to)) {
          this.edges.push({ from, to });
        }
      });
    });
    this.nodes = this.nodes.filter((item) => item.id !== nodeId);
    this.forcedDepth.clear();
  }

  private cloneFlowSnapshot(flow: { nodes: DragNode[]; edges: DragEdge[] }): FlowSnapshot {
    const nodes = flow.nodes.map((node) => {
      const settings = node.settings ? JSON.parse(JSON.stringify(node.settings)) : undefined;
      const children = node.children ? JSON.parse(JSON.stringify(node.children)) : undefined;
      const groupFlow = node.groupFlow ? this.cloneFlowSnapshot(node.groupFlow) : undefined;
      return {
        id: node.id,
        label: node.label,
        blockId: node.blockId,
        settings,
        children,
        groupFlow,
        mapKey: node.mapKey
      } as FlowNodeSnapshot;
    });
    const edges = flow.edges.map((edge) => ({ ...edge }));
    return { nodes, edges };
  }

  public exportFlowSnapshot(): FlowSnapshot {
    return this.cloneFlowSnapshot({ nodes: this.nodes, edges: this.edges });
  }

  public importFlowSnapshot(snapshot: FlowSnapshot) {
    const nodes = snapshot.nodes.map((node) => ({
      id: node.id,
      label: node.label,
      blockId: node.blockId,
      settings: node.settings ? JSON.parse(JSON.stringify(node.settings)) : undefined,
      children: node.children ? JSON.parse(JSON.stringify(node.children)) : undefined,
      groupFlow: node.groupFlow ? this.fromSnapshot(node.groupFlow) : undefined,
      mapKey: node.mapKey,
      x: 0,
      y: 0
    }));
    const hasStart = nodes.some((node) => node.blockId === "start");
    this.nodes = hasStart
      ? nodes
      : [{ id: "start", label: "开始", x: 100, y: 120, blockId: "start" }, ...nodes];
    this.edges = snapshot.edges.map((edge) => ({ ...edge }));
    this.syncMapFromNodes();
    this.layout();
    this.render();
    this.centerStartNode();
  }

  private fromSnapshot(snapshot: FlowSnapshot): { nodes: DragNode[]; edges: DragEdge[] } {
    const nodes = snapshot.nodes.map((node) => ({
        id: node.id,
        label: node.label,
        blockId: node.blockId,
        settings: node.settings ? JSON.parse(JSON.stringify(node.settings)) : undefined,
        children: node.children ? JSON.parse(JSON.stringify(node.children)) : undefined,
        groupFlow: node.groupFlow ? this.fromSnapshot(node.groupFlow) : undefined,
        mapKey: node.mapKey,
        x: 0,
        y: 0
      }));
    const hasStart = nodes.some((node) => node.blockId === "start");
    return {
      nodes: hasStart
        ? nodes
        : [{ id: "start", label: "开始", x: 100, y: 120, blockId: "start" }, ...nodes],
      edges: snapshot.edges.map((edge) => ({ ...edge }))
    };
  }

  private syncMapFromNodes() {
    if (this.options.dragType !== "text/plain") {
      return;
    }
    const enterNode = this.nodes.find((node) => node.blockId === "enter-stage");
    const stageName = (enterNode?.settings?.stageName as string) ?? "";
    if (!stageName) {
      this.mapData = null;
      this.mapStage = null;
      return;
    }
    void this.loadMap(stageName);
  }

  public getLinearNodes() {
    const sorted = this.nodes
      .filter((node) => node.blockId !== "start")
      .sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const flattened: DragNode[] = [];
    sorted.forEach((node) => {
      if (node.blockId !== "group") {
        flattened.push(node);
        return;
      }
      const repeat = Math.max(1, Number(node.settings?.repeatCount ?? 1) || 1);
      const children = node.children ?? [];
      for (let i = 0; i < repeat; i += 1) {
        children.forEach((child) => {
          flattened.push({ id: `group_${node.id}_${i}_${child.label}`, label: child.label, x: 0, y: 0, blockId: child.blockId });
        });
      }
    });
    return flattened;
  }

  public getOrderedNodes() {
    return this.nodes
      .filter((node) => node.blockId !== "start")
      .sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  }

  public enterGroupFlow(groupId: string) {
    this.enterGroup(groupId);
  }

  public exitGroupFlow() {
    if (this.flowStack.length === 0) {
      return;
    }
    const parent = this.flowStack[this.flowStack.length - 1];
    this.flowStack = this.flowStack.slice(0, -1);
    this.nodes = parent.nodes;
    this.edges = parent.edges;
    this.activeNodeId = null;
    this.updateBreadcrumb();
    this.layout();
    this.render();
  }

  public setLinearFlow(items: Array<{ label: string; blockId?: string }>) {
    this.nodes = [{ id: "start", label: "开始", x: 100, y: 120, blockId: "start" }];
    this.edges = [];
    let prevId = "start";
    items.forEach((item) => {
      const id = `node_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      const label = item.label || this.getLabelForBlock(item.blockId) || "任务";
      this.nodes.push({ id, label, x: 0, y: 0, blockId: item.blockId });
      this.edges.push({ from: prevId, to: id });
      prevId = id;
    });
    this.layout();
    this.render();
    this.centerStartNode();
  }

  private centerStartNodeInternal() {
    const start = this.nodes.find((node) => node.blockId === "start");
    if (!start) {
      return;
    }
    window.requestAnimationFrame(() => {
      this.centerOnNode(start.id);
    });
  }

  private getLabelForBlock(blockId?: string) {
    switch (blockId) {
      case "group":
        return "任务组";
      case "enter-stage":
        return "进入关卡";
      case "sortie":
        return "战斗";
      case "fleet":
        return "编队";
      case "resupply":
        return "补给";
      case "return-port":
        return "回港";
      default:
        return "";
    }
  }

  public getFlowPreview() {
    const baseNodes = this.flowStack.length > 0 ? this.flowStack[0].nodes : this.nodes;
    const nodes = baseNodes.filter((node) => node.blockId !== "start");
    if (nodes.length === 0) {
      return { steps: 0, preview: "空流程" };
    }
    const sorted = [...nodes].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const labels = sorted.map((node) => node.label);
    return { steps: labels.length, preview: labels.join(" → ") };
  }
}
