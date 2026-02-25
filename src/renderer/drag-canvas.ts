import type {
  DragCanvasOptions,
  DragEdge,
  DragNode,
  FlowNodeSnapshot,
  FlowSnapshot,
  SettingsField
} from "./types";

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

// 地图设置回调类型
type MapSettingsCallback = (nodeId: string, stageName: string) => void;

export class DragCanvas {
  public lastEnterStageNodeId: string | null = null;
  public host: HTMLElement;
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
  private forcedDepth = new Map<string, number>();
  private arrowId = `arrow-${Math.random().toString(16).slice(2)}`;
  private midline = 120;
  private midlineOverride: number | null = null;
  private pendingCenterNodeId: string | null = null;
  private mapSettingsCallback: MapSettingsCallback | null = null;
  // 保存视图状态，用于进入关卡地图前后恢复
  private savedViewState: { panX: number; panY: number; zoom: number; activeNodeId: string | null; midline: number } | null = null;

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

  public setMapSettingsCallback(callback: MapSettingsCallback) {
    this.mapSettingsCallback = callback;
  }

  // 保存当前视图状态（进入关卡地图前调用）
  public saveViewState() {
    this.savedViewState = {
      panX: this.panX,
      panY: this.panY,
      zoom: this.zoom,
      activeNodeId: this.activeNodeId,
      midline: this.midline
    };
  }

  // 恢复之前保存的视图状态（从关卡地图返回时调用）
  public restoreViewState(): boolean {
    if (this.savedViewState) {
      this.panX = this.savedViewState.panX;
      this.panY = this.savedViewState.panY;
      this.zoom = this.savedViewState.zoom;
      this.activeNodeId = this.savedViewState.activeNodeId;
      this.midline = this.savedViewState.midline;
      this.midlineOverride = null;
      this.applyViewport();
      return true;
    }
    return false;
  }

  // 清除保存的视图状态
  public clearSavedViewState() {
    this.savedViewState = null;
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

  public applyViewport() {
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
    if (!this.dragGhost) return;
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
    if (!event.dataTransfer || !this.isDragAcceptable(event.dataTransfer)) return;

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

    if (!event.dataTransfer || !this.isDragAcceptable(event.dataTransfer)) return;

    const flowId = event.dataTransfer.getData("text/flow") || lastDragMeta.flowId || "";
    let label = event.dataTransfer.getData("text/label") || event.dataTransfer.getData("text/plain") || lastDragMeta.label || "";
    const isGroupFlow = flowId === "group";
    if (isGroupFlow) label = "任务组";
    if (!label) label = "块";

    const moveNode = this.movingNodeId ? this.nodes.find((node) => node.id === this.movingNodeId) : null;
    const moveLabel = moveNode?.label ?? null;
    const moveBlockId = moveNode?.blockId;
    const flowSnapshot = flowId && flowId !== "group" ? flowLookup?.(flowId) : undefined;
    const rawBlockId = event.dataTransfer.getData("text/block") || lastDragMeta.blockId || event.dataTransfer.getData("text/plain");
    let dragBlockId = rawBlockId && knownBlockIds.has(rawBlockId) ? rawBlockId : undefined;
    if (!dragBlockId && isGroupFlow) dragBlockId = "group";
    if (!dragBlockId && label.trim() === "任务组") dragBlockId = "group";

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
        window.requestAnimationFrame(() => this.centerOnNode(newNode.id));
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
        if (!groupNode.groupFlow) groupNode.groupFlow = { nodes: [], edges: [] };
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
      window.requestAnimationFrame(() => this.centerOnNode(newId));
    }
  };

  private handleDragLeave = () => {
    this.clearGhost();
    this.resetHighlights();
    this.renderGuide();
  };

  private handleCanvasClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".demo-node")) return;
    if (this.activeNodeId) {
      this.clearNodeSize(this.activeNodeId);
      this.activeNodeId = null;
      this.layout();
      this.render();
      window.requestAnimationFrame(() => this.render());
    }
  };

  public centerOnNode(nodeId: string) {
    // 获取画布实际可视区域
    const canvasRect = this.host.getBoundingClientRect();
    // 获取父容器（滚动容器）
    const parent = this.host.parentElement;
    let viewportWidth = canvasRect.width;
    if (parent) {
      const parentRect = parent.getBoundingClientRect();
      viewportWidth = parentRect.width;
    }
    const node = this.nodes.find((item) => item.id === nodeId);
    if (!node) return;
    const size = this.getNodeSize(nodeId);
    // 节点中心
    const centerX = node.x + size.width / 2;
    const centerY = node.y + size.height / 2;
    // 水平用父容器宽度，垂直用画布实际高度，并向下偏移以更符合视觉重心
    const verticalOffset = 40; // 可根据实际UI调整
    this.panX = (viewportWidth / 2) - centerX * this.zoom;
    this.panY = (canvasRect.height / 2 + verticalOffset) - centerY * this.zoom;
    this.applyViewport();
  }

  private clearNodeSize(nodeId: string) {
    this.measuredSizes.delete(nodeId);
    this.nodeSizes.delete(nodeId);
  }

  private handlePanStart = (event: MouseEvent) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(".demo-node")) return;
    this.isPanning = true;
    this.panStartX = event.clientX - this.panX;
    this.panStartY = event.clientY - this.panY;
    this.host.classList.add("is-panning");
  };

  private handlePanMove = (event: MouseEvent) => {
    if (!this.isPanning) return;
    this.panX = event.clientX - this.panStartX;
    this.panY = event.clientY - this.panStartY;
    this.applyViewport();
  };

  private handlePanEnd = () => {
    if (!this.isPanning) return;
    this.isPanning = false;
    this.host.classList.remove("is-panning");
  };

  private handleZoom = (event: WheelEvent) => {
    event.preventDefault();
    const direction = event.deltaY > 0 ? -1 : 1;
    const factor = direction > 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(2, Math.max(0.5, this.zoom * factor));
    const rect = this.host.getBoundingClientRect();
    const worldX = (event.clientX - rect.left - this.panX) / this.zoom;
    const worldY = (event.clientY - rect.top - this.panY) / this.zoom;
    this.zoom = nextZoom;
    this.panX = event.clientX - rect.left - worldX * this.zoom;
    this.panY = event.clientY - rect.top - worldY * this.zoom;
    this.applyViewport();
  }

  private getIncomingParent(nodeId: string) {
    const edge = this.edges.find((item) => item.to === nodeId);
    return edge?.from ?? null;
  }

  private getNearestNodeInColumn(x: number, y: number) {
    if (this.nodes.length === 0) return null;
    const columnWidth = this.options.nodeWidth + this.options.gapX;
    const columnIndex = Math.round((x - 80) / columnWidth);
    const candidates = this.nodes
      .map((node) => ({ node, idx: Math.round((node.x - 80) / columnWidth) }))
      .filter((entry) => entry.idx === columnIndex);
    if (candidates.length === 0) return null;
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
    if (this.nodes.length === 0) return null;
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
      if (!acc || dist < acc.dist) return { node, dist };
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
      if (!source || !target) continue;
      const sourceSize = this.getNodeSize(source.id);
      const targetSize = this.getNodeSize(target.id);
      const dist = this.pointToSegmentDistance(
        x, y,
        source.x + sourceSize.width, source.y + sourceSize.height / 2,
        target.x, target.y + targetSize.height / 2
      );
      if (dist < lineHitDist) {
        return { type: "insert", edgeIndex: i, sourceId: edge.from, targetId: edge.to };
      }
    }

    return null;
  }

  private updateFeedback(candidate: DropCandidate) {
    this.resetHighlights();
    if (!candidate) return;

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
    if (existing) existing.remove();
    if (!this.guide) return;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", `M ${this.guide.fromX} ${this.guide.fromY} L ${this.guide.toX} ${this.guide.toY}`);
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
    if (nodeId !== this.activeNodeId && computed) return computed;
    if (measured && computed) return measured;
    return measured ?? computed ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
  }

  private computeDepthMap() {
    const adj: Record<string, string[]> = {};
    this.nodes.forEach((node) => { adj[node.id] = []; });
    this.edges.forEach((edge) => {
      if (adj[edge.from]) adj[edge.from].push(edge.to);
    });

    const incoming = new Set(this.edges.map((edge) => edge.to));
    const roots = this.nodes.filter((node) => !incoming.has(node.id));

    const depthMap = new Map<string, number>();
    const queue: Array<{ id: string; depth: number }> = roots.map((root) => ({ id: root.id, depth: 0 }));
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      const existing = depthMap.get(current.id);
      if (existing !== undefined && existing <= current.depth) continue;
      depthMap.set(current.id, current.depth);
      const children = adj[current.id] ?? [];
      children.forEach((child) => queue.push({ id: child, depth: current.depth + 1 }));
    }
    return depthMap;
  }

  private layout() {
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
    this.nodes.forEach((node) => { adj[node.id] = []; });
    this.edges.forEach((edge) => {
      if (adj[edge.from]) adj[edge.from].push(edge.to);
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
      if (!size) return;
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
      if (!columns[depth]) columns[depth] = [];
      columns[depth].push(node);
    });

    const parentAvgY = new Map<string, number>();
    this.nodes.forEach((node) => {
      const parents = this.edges
        .filter((edge) => edge.to === node.id)
        .map((edge) => this.nodes.find((item) => item.id === edge.from))
        .filter((parent): parent is DragNode => !!parent);
      if (parents.length === 0) return;
      const avg = parents.reduce((sum, parent) => sum + parent.y, 0) / parents.length;
      parentAvgY.set(node.id, avg);
    });

    Object.entries(columns).forEach(([depthKey, column]) => {
      const depth = Number(depthKey);
      column.sort((a, b) => {
        const aParent = parentAvgY.get(a.id);
        const bParent = parentAvgY.get(b.id);
        if (aParent !== undefined && bParent !== undefined && aParent !== bParent) return aParent - bParent;
        const aY = a.preferredY ?? a.y;
        const bY = b.preferredY ?? b.y;
        if (aY !== bY) return aY - bY;
        return a.id.localeCompare(b.id);
      });

      const shift = shiftByDepth[depth] ?? 0;
      const count = column.length;
      if (count === 0) return;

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
    if (this.flowStack.length > 0) return;
    if (this.nodes.length === 0) {
      this.nodes.push({ id: "start", label: "开始", x: 100, y: 120, blockId: "start" });
    }
  }

  private recordNodeDepth(nodeId: string) {
    const depthMap = this.computeDepthMap();
    const depth = depthMap.get(nodeId);
    if (depth === undefined) return;
    const existing = this.forcedDepth.get(nodeId);
    if (existing === undefined || depth < existing) {
      this.forcedDepth.set(nodeId, depth);
    }
  }

  private getNodeSummary(node: DragNode) {
    switch (node.blockId) {
      case "enter-stage":
        return (node.settings?.stageName as string) || "未设关卡";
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
      if (!node.settings) node.settings = this.initNodeSettings(node.blockId);
      const settings = this.buildSettingsHtml(node, schema);
      const hasSettings = settings.length > 0;
      const size = this.getNodeSize(node.id);

      const el = document.createElement("div");
      el.className = "demo-node";
      if (node.blockId === "group") el.classList.add("is-group");
      const isSelected = this.activeNodeId === node.id;
      if (isSelected) el.classList.add("is-selected");
      if (node.status) el.classList.add(`is-${node.status}`);
      el.dataset.nodeId = node.id;

      const isBranchBase = this.branchBaseId === node.id;
      let offset = 0;
      if (isSelected) offset -= 6;
      if (isBranchBase) offset -= 10;

      const scale = isSelected && hasSettings ? 1.08 : isBranchBase ? 1.06 : 1;
      el.style.transform = `translate(${node.x}px, ${node.y + offset}px) scale(${scale})`;
      el.style.zIndex = isSelected ? "3" : isBranchBase ? "2" : "1";
      el.classList.toggle("is-branch-base", isBranchBase);
      const baseWidth = this.options.nodeWidth;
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
        ${isSelected && hasSettings ? `<div class="node-settings">${settings.join("")}</div>` : ""}
        ${node.blockId === "group" && isSelected ? this.renderGroupChildren(node) : ""}
        ${node.blockId === "group" ? `<button class="group-enter" type="button">进入任务组</button>` : ""}
        ${node.blockId === "enter-stage" && isSelected ? `<button class="map-enter" type="button">进入关卡地图</button>` : ""}
      `;

      el.addEventListener("click", (event) => {
        event.stopPropagation();
        const target = event.target as HTMLElement | null;
        if (target?.closest("input, select, label")) return;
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
          if (!key) return;
          if (input instanceof HTMLInputElement && input.type === "checkbox") {
            node.settings![key] = input.checked;
            if (node.blockId === "group" && (key === "enableCondition" || key === "repeatInfinite" || key === "terminateEnable")) {
              needsRefresh = true;
            }
            return;
          }
          node.settings![key] = input.value;
          if (node.blockId === "group" && key === "terminateType") {
            needsRefresh = true;
          }
        });
        if (needsRefresh) {
          this.layout();
          this.render();
        }
      };

      // 强制解锁所有输入控件，防止锁定状态串扰
      el.querySelectorAll<HTMLInputElement>("input[data-field]").forEach((input) => {
        input.disabled = false;
        input.readOnly = false;
        input.addEventListener("blur", commitSettings);
        input.addEventListener("change", commitSettings);
      });
      el.querySelectorAll<HTMLSelectElement>("select[data-field]").forEach((select) => {
        select.disabled = false;
        select.addEventListener("change", commitSettings);
      });
      el.addEventListener("focusout", (event) => {
        const next = event.relatedTarget as HTMLElement | null;
        if (next && el.contains(next)) return;
        commitSettings();
        this.recordNodeDepth(node.id);
        this.clearNodeSize(node.id);
        this.layout();
        this.render();
        this.refresh();
        window.requestAnimationFrame(() => this.render());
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
      settingsEl?.addEventListener("click", (event) => event.stopPropagation());

      const enterButton = el.querySelector<HTMLButtonElement>(".group-enter");
      enterButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        const nodeEl = (event.currentTarget as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id");
        if (nodeId) this.enterGroup(nodeId);
      });

      const mapEnterButton = el.querySelector<HTMLButtonElement>(".map-enter");
      mapEnterButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        const nodeEl = (event.currentTarget as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id");
        // alert('[drag-canvas] 点击进入关卡地图按钮: ' + nodeId);
        if (nodeId && this.mapSettingsCallback) {
          const nodeData = this.nodes.find(n => n.id === nodeId);
          const stageName = String(nodeData?.settings?.stageName ?? "").trim();
          if (stageName) {
            this.mapSettingsCallback(nodeId, stageName);
          }
        }
      });

      el.addEventListener("dragstart", (event) => {
        if (!event.dataTransfer) return;
        const nodeEl = (event.target as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id") ?? "";
        const nodeData = this.nodes.find(n => n.id === nodeId);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(this.options.dragType, nodeId);
        event.dataTransfer.setData("text/label", nodeData?.label ?? "");
        this.movingNodeId = nodeId;
      });
      el.draggable = true;

      const removeButton = el.querySelector<HTMLButtonElement>(".node-remove");
      removeButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        const nodeEl = (event.currentTarget as Element)?.closest("[data-node-id]");
        const nodeId = nodeEl?.getAttribute("data-node-id") ?? "";
        this.removeNode(nodeId);
        if (this.activeNodeId === nodeId) this.activeNodeId = null;
        this.layout();
        this.render();
        this.alignMidlineToViewport();
      });

      this.nodesLayer.appendChild(el);
      const measuredWidth = el.offsetWidth || this.options.nodeWidth;
      const measuredHeight = el.offsetHeight || this.options.nodeHeight;
      this.measuredSizes.set(node.id, { width: measuredWidth, height: measuredHeight, labelWidth: size.labelWidth });
      if (this.activeNodeId === node.id) {
        this.nodeSizes.set(node.id, { width: measuredWidth, height: measuredHeight, labelWidth: size.labelWidth });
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

    this.edges.forEach((edge, index) => {
      const source = this.nodes.find((node) => node.id === edge.from);
      const target = this.nodes.find((node) => node.id === edge.to);
      if (!source || !target) return;

      const sourceSize = this.getNodeSize(source.id);
      const targetSize = this.getNodeSize(target.id);
      const startX = source.x + sourceSize.width;
      const startY = source.y + sourceSize.height / 2;
      const endX = target.x;
      const endY = target.y + targetSize.height / 2;

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M ${startX} ${startY} L ${endX} ${endY}`);
      path.setAttribute("class", "demo-connection");
      path.setAttribute("marker-end", `url(#${this.arrowId})`);
      if (target.status === "done") path.classList.add("is-done");
      path.dataset.edgeIndex = `${index}`;
      this.connectionsLayer.appendChild(path);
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
    window.requestAnimationFrame(() => this.centerOnNode(nodeId));
  }

  private getSettingsSchema(blockId?: string): SettingsField[] {
    switch (blockId) {
      case "enter-stage":
        return [
          { key: "stageName", label: "关卡名称", type: "text", placeholder: "例如 ex11" },
          { key: "battlePoint", label: "出击点", type: "text", placeholder: "α/β 留空则为默认" }
        ];
      case "group":
        return [
          { key: "repeatCount", label: "执行次数", type: "text", placeholder: "1" },
          { key: "enableCondition", label: "执行条件", type: "checkbox" },
          { key: "startTime", label: "启动时间", type: "text", placeholder: "例如 08:00" }
        ];
      case "start":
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
    const settings: Record<string, string | boolean> = {};
    schema.forEach((field) => {
      if (field.type === "checkbox") {
        settings[field.key] = false;
      } else if (field.type === "select") {
        settings[field.key] = field.options?.[0] ?? "";
      } else if (field.key === "repeatCount") {
        settings[field.key] = "1";
      } else {
        settings[field.key] = "";
      }
    });
    return settings;
  }

  private buildSettingsHtml(node: DragNode, schema: SettingsField[]) {
    if (!node.settings) return [];
    if (node.blockId === "group") return this.buildGroupSettings(node);
    return schema.map(field => this.renderSettingField(node, field));
  }

  private renderSettingField(node: DragNode, field: SettingsField): string {
    const value = node.settings?.[field.key];
    if (field.key === "startTime" && node.settings?.enableCondition !== true) return "";
    if (field.type === "select") {
      const options = (field.options ?? [])
        .map((option) => `<option ${value === option ? "selected" : ""}>${option}</option>`)
        .join("");
      return `<label><span>${field.label}</span><select data-field="${field.key}">${options}</select></label>`;
    }
    if (field.type === "checkbox") {
      const checked = value === true ? "checked" : "";
      return `<label class="checkbox"><span>${field.label}</span><input type="checkbox" data-field="${field.key}" ${checked} /></label>`;
    }
    if (field.key === "repeatCount") {
      const textValue = typeof value === "string" ? value : String(value ?? "1");
      return `<label><span>${field.label}</span><input type="number" min="1" step="1" data-field="${field.key}" value="${textValue}" /></label>`;
    }
    if (field.key === "startTime") {
      const textValue = typeof value === "string" ? value : "";
      return `<label><span>${field.label}</span><input type="time" data-field="${field.key}" value="${textValue}" /></label>`;
    }
    const textValue = typeof value === "string" ? value : "";
    return `<label><span>${field.label}</span><input type="text" data-field="${field.key}" placeholder="${field.placeholder ?? ""}" value="${textValue}" /></label>`;
  }

  private renderGroupChildren(node: DragNode) {
    const children = node.children ?? [];
    if (children.length > 0) {
      return `<div class="group-children">${children.map((child) => `<span class="group-chip">${child.label}</span>`).join("")}</div>`;
    }
    const flowNodes = node.groupFlow?.nodes?.filter((child) => child.blockId !== "start") ?? [];
    if (flowNodes.length === 0) {
      return `<div class="group-children empty">拖入任务到任务组</div>`;
    }
    return `<div class="group-children">${flowNodes.map((child) => `<span class="group-chip">${child.label}</span>`).join("")}</div>`;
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

    const terminateOptions = ["到时间终止", "船舱满终止", "捞船上限终止", "胖次满终止"]
      .map((option) => `<option ${terminateType === option ? "selected" : ""}>${option}</option>`)
      .join("");

    const terminateExtra = terminateEnable
      ? terminateType === "到时间终止"
        ? `<label><span>终止时间</span><input type="time" data-field="terminateTime" value="${terminateTime}" /></label>`
        : terminateType === "捞船上限终止"
          ? `<label><span>捞船上限</span><input type="number" min="0" max="500" step="1" data-field="terminateSalvage" value="${terminateSalvage}" /></label>`
          : terminateType === "胖次满终止"
            ? `<label><span>胖次上限</span><input type="number" min="0" max="50" step="1" data-field="terminatePanty" value="${terminatePanty}" /></label>`
            : ""
      : "";

    return [
      `<label><span>执行次数</span><input type="number" min="1" step="1" data-field="repeatCount" value="${repeatCount}" ${repeatInfinite ? "disabled" : ""} /></label>`,
      `<label class="checkbox"><span>无穷</span><input type="checkbox" data-field="repeatInfinite" ${repeatInfinite ? "checked" : ""} /></label>`,
      `<label class="checkbox"><span>执行条件</span><input type="checkbox" data-field="enableCondition" ${enableCondition ? "checked" : ""} /></label>`,
      enableCondition ? `<label><span>启动时间</span><input type="time" data-field="startTime" value="${startTime}" /></label>` : "",
      `<label class="checkbox"><span>终止条件</span><input type="checkbox" data-field="terminateEnable" ${terminateEnable ? "checked" : ""} /></label>`,
      terminateEnable ? `<label><span>终止方式</span><select data-field="terminateType">${terminateOptions}</select></label>` : "",
      terminateExtra
    ].filter(Boolean);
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
    const groupNode = this.nodes.find((node) => node.id === groupId);
    if (!groupNode) return;
    if (!groupNode.groupFlow) groupNode.groupFlow = { nodes: [], edges: [] };
    this.flowStack.push({ label: groupNode.label, nodes: this.nodes, edges: this.edges });
    this.nodes = groupNode.groupFlow.nodes;
    this.edges = groupNode.groupFlow.edges;
    this.activeNodeId = null;
    this.updateBreadcrumb();
    this.layout();
    this.render();
  }

  // 新增：在进入关卡画布前记录入口块id
  public recordEnterStageNode(nodeId: string) {
    this.lastEnterStageNodeId = nodeId;
  }

  private exitTo(level: number) {
    if (level < 0 || level >= this.flowStack.length) return;
    const target = this.flowStack[level];
    this.flowStack = this.flowStack.slice(0, level);
    this.nodes = target.nodes;
    this.edges = target.edges;
    // 回到主流程时模拟点击入口块
    if (this.lastEnterStageNodeId) {
      this.activeNodeId = null;
      this.updateBreadcrumb();
      this.layout();
      this.render();
      window.requestAnimationFrame(() => {
        const el = this.nodesLayer.querySelector(`[data-node-id='${this.lastEnterStageNodeId}']`);
        if (el) {
          el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        }
        this.lastEnterStageNodeId = null;
      });
    } else {
      this.activeNodeId = null;
      this.updateBreadcrumb();
      this.layout();
      this.render();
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
      `<button data-level="-1">主流程</button>`,
      ...this.flowStack.map((item, index) => `<span>/</span><button data-level="${index}">${item.label}</button>`)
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
    if (lenSq !== 0) param = dot / lenSq;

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
    if (this.flowStack.length === 0) return;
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
    if (!start) return;
    window.requestAnimationFrame(() => this.centerOnNode(start.id));
  }

  private getLabelForBlock(blockId?: string) {
    switch (blockId) {
      case "group": return "任务组";
      case "enter-stage": return "进入关卡";
      default: return "";
    }
  }

  public getFlowPreview() {
    const baseNodes = this.flowStack.length > 0 ? this.flowStack[0].nodes : this.nodes;
    const nodes = baseNodes.filter((node) => node.blockId !== "start");
    if (nodes.length === 0) return { steps: 0, preview: "空流程" };
    const sorted = [...nodes].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const labels = sorted.map((node) => node.label);
    return { steps: labels.length, preview: labels.join(" → ") };
  }

  public getNodeById(nodeId: string): DragNode | undefined {
    return this.nodes.find((node) => node.id === nodeId);
  }

  public updateNodeSettings(nodeId: string, settings: Record<string, unknown>) {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (node) {
      node.settings = { ...node.settings, ...settings };
    }
  }
}