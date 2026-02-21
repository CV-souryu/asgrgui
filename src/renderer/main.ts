import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app");
const knownBlockIds = new Set(["enter-ex11", "sortie", "resupply", "group", "fleet", "return-port"]);
let lastDragMeta: { label?: string; blockId?: string; flowId?: string } = {};

if (app) {
  app.innerHTML = `
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <span class="brand__title">Script GUI</span>
          <span class="brand__subtitle">Automation Workspace</span>
        </div>
        <nav class="tabs" role="tablist">
          <button class="tab is-active" data-tab="start" type="button" role="tab">启动</button>
          <button class="tab" data-tab="config" type="button" role="tab">配置</button>
        </nav>
      </header>

      <section class="workspace">
        <main class="panel start-panel" data-panel="start">
          <div class="start-layout" data-layout>
            <section class="start-left">
              <section class="panel-block dropzone run-dropzone" data-run-dropzone>
                <div class="dropzone__header">
                  <div class="title-row">
                    <h2>执行列表</h2>
                    <button class="info" type="button" data-tooltip="把任务拖入队列后即可按顺序执行。">?</button>
                  </div>
                  <button class="primary small" type="button" data-start-run>启动任务</button>
                </div>
                <div class="save-row">
                  <select class="flow-select" data-runlist-select>
                    <option value="default">默认执行列表</option>
                  </select>
                  <input class="save-input" type="text" placeholder="执行列表名称" data-runlist-name />
                  <button class="runlist-save" type="button" data-runlist-save aria-label="保存执行列表">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 4h11l3 3v13H5V4zm2 2v4h10V6H7zm0 7h10v5H7v-5z" />
                    </svg>
                  </button>
                  <button class="runlist-delete" type="button" data-runlist-delete aria-label="删除执行列表">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M9 3h6l1 2h5v2H3V5h5l1-2zm1 6h2v9h-2V9zm4 0h2v9h-2V9zM7 9h2v9H7V9z" />
                    </svg>
                  </button>
                </div>
                <div class="run-list" data-run-list></div>
              </section>

              <section class="panel-block">
                <div class="panel-header">
                  <div class="title-row">
                    <h2>已配置任务</h2>
                    <button class="info" type="button" data-tooltip="来源于已保存的任务流程，可拖入左侧队列。">?</button>
                  </div>
                </div>
                <div class="saved-list stagger" data-saved-list></div>
              </section>
            </section>

            <section class="panel-stack">
              <div class="panel-block logs" data-run-logs>
                <div class="panel-header">
                  <div class="title-row">
                    <h2>日志输出区</h2>
                    <button class="info" type="button" data-tooltip="记录任务执行过程的关键信息。">?</button>
                  </div>
                  <button class="ghost" type="button" data-clear-log>清空</button>
                </div>
                <div class="log-body" data-log-body>
                  <div class="log-line">等待任务开始...</div>
                </div>
              </div>
              <div class="panel-block task-settings is-hidden" data-run-task-settings>
                <div class="panel-header">
                  <div class="title-row">
                    <h2>任务设置</h2>
                    <button class="info" type="button" data-tooltip="调整该任务的运行参数与定时。">?</button>
                  </div>
                  <button class="ghost ghost-compact" type="button" data-close-task-settings>↩ 日志</button>
                </div>
                <div class="task-settings-body" data-run-task-body></div>
              </div>
            </section>
          </div>
        </main>

        <main class="panel config-panel is-hidden" data-panel="config">
          <div class="config-layout" data-layout>
            <section class="panel-block config-strip">
              <div class="panel-header">
                <div class="title-row">
                  <h2>基础模块</h2>
                  <button class="info" type="button" data-tooltip="拖动模块构建流程，逻辑模块用颜色区分。">?</button>
                </div>
              </div>
              <div class="block-strip stagger">
                <div class="block block-logic" draggable="true" data-block="group" data-label="任务组" data-tooltip="逻辑分组，用于重复或分支" style="--i:0">
                  任务组
                </div>
                <div class="block" draggable="true" data-block="enter-ex11" data-label="进入关卡" data-tooltip="进入指定关卡" style="--i:1">
                  进入关卡
                </div>
                <div class="block" draggable="true" data-block="sortie" data-label="战斗" data-tooltip="执行作战并选择阵型" style="--i:2">
                  战斗
                </div>
                <div class="block" draggable="true" data-block="fleet" data-label="编队" data-tooltip="设置编队与装备" style="--i:3">
                  编队
                </div>
                <div class="block" draggable="true" data-block="resupply" data-label="补给" data-tooltip="补给与整备" style="--i:4">
                  补给
                </div>
                <div class="block" draggable="true" data-block="return-port" data-label="回港" data-tooltip="结束后返回港口" style="--i:5">
                  回港
                </div>
              </div>
            </section>

            <section class="panel-block dropzone flow-canvas" data-config-dropzone>
              <div class="dropzone__header">
                <div class="title-row">
                  <h2>任务流程</h2>
                  <button class="info" type="button" data-tooltip="拖拽模块到流程框，点击模块展开设置。">?</button>
                </div>
                <div class="save-row">
                  <select class="flow-select" data-flow-select>
                    <option value="new">新建流程</option>
                  </select>
                  <input class="save-input" type="text" placeholder="流程名称" data-flow-name />
                  <button class="primary small" type="button" data-save-flow>保存流程</button>
                </div>
              </div>
              <div class="drop-list" data-config-list></div>
            </section>
          </div>
        </main>
      </section>
    </div>
  `;
}

type DragNode = {
  id: string;
  label: string;
  x: number;
  y: number;
  blockId?: string;
  settings?: Record<string, string | boolean | Array<{ metric: string; shipType: string; operator: string; value: string }>>;
  status?: "idle" | "running" | "done" | "error" | "warn";
  children?: Array<{ label: string; blockId?: string }>;
  groupFlow?: { nodes: DragNode[]; edges: DragEdge[] };
};

type DragEdge = {
  from: string;
  to: string;
};

type FlowNodeSnapshot = {
  id: string;
  label: string;
  blockId?: string;
  settings?: DragNode["settings"];
  children?: DragNode["children"];
  groupFlow?: FlowSnapshot;
};

type FlowSnapshot = {
  nodes: FlowNodeSnapshot[];
  edges: DragEdge[];
};

type DropCandidate =
  | { type: "append"; targetNodeId: string }
  | { type: "branch"; targetNodeId: string; zone: "top" | "bottom" }
  | { type: "insert"; edgeIndex: number; sourceId: string; targetId: string }
  | { type: "group"; targetNodeId: string }
  | null;

type DragCanvasOptions = {
  dragType: string;
  nodeWidth: number;
  nodeHeight: number;
  gapX: number;
  gapY: number;
};

type SavedFlow = {
  id: string;
  name: string;
  steps: number;
  preview: string;
  flow?: FlowSnapshot;
};

type SavedRunList = {
  id: string;
  name: string;
  items?: Array<{ label: string; blockId?: string }>;
  flow?: FlowSnapshot;
};

type SettingsField = {
  key: string;
  label: string;
  type: "text" | "select" | "checkbox" | "pair";
  options?: string[];
  placeholder?: string;
};

class DragCanvas {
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
  private forcedDepth = new Map<string, number>();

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

  private applyViewport() {
    const transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    this.nodesLayer.style.transform = transform;
    this.connectionsLayer.style.transform = transform;
  }

  private toWorld(clientX: number, clientY: number) {
    const rect = this.host.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.panX) / this.zoom,
      y: (clientY - rect.top - this.panY) / this.zoom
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
    this.dragGhost.style.left = `${event.clientX - rect.left}px`;
    this.dragGhost.style.top = `${event.clientY - rect.top}px`;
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
    const rawBlockId = event.dataTransfer.getData("text/block") || lastDragMeta.blockId || event.dataTransfer.getData("text/plain");
    let dragBlockId = rawBlockId && knownBlockIds.has(rawBlockId) ? rawBlockId : undefined;
    if (!dragBlockId && isGroupFlow) {
      dragBlockId = "group";
    }
    if (!dragBlockId && label.trim() === "任务组") {
      dragBlockId = "group";
    }
    const newId = this.movingNodeId ?? `node_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const newNode: DragNode = {
      id: newId,
      label: moveLabel ?? label,
      x: 0,
      y: 0,
      blockId: moveBlockId ?? dragBlockId,
      settings: moveNode?.settings ?? this.initNodeSettings(moveBlockId ?? dragBlockId)
    };

    const { x: mouseX, y: mouseY } = this.toWorld(event.clientX, event.clientY);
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

    if (this.currentDropTarget.type === "group") {
      const groupNode = this.nodes.find((node) => node.id === this.currentDropTarget!.targetNodeId);
      if (groupNode) {
        if (!groupNode.groupFlow) {
          groupNode.groupFlow = { nodes: [], edges: [] };
        }
        this.appendToFlow(groupNode.groupFlow, newNode);
      }
    } else if (this.currentDropTarget.type === "append") {
      this.nodes.push(newNode);
      this.edges.push({ from: this.currentDropTarget.targetNodeId, to: newId });
    } else if (this.currentDropTarget.type === "branch") {
      this.nodes.push(newNode);
      this.edges.push({ from: this.currentDropTarget.targetNodeId, to: newId });
    } else if (this.currentDropTarget.type === "insert") {
      this.nodes.push(newNode);
      const oldEdge = this.edges[this.currentDropTarget.edgeIndex];
      if (oldEdge) {
        this.edges.splice(this.currentDropTarget.edgeIndex, 1);
        this.edges.push({ from: oldEdge.from, to: newId });
        this.edges.push({ from: newId, to: oldEdge.to });
      }
    }

    this.currentDropTarget = null;
    this.layout();
    this.render();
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
      this.activeNodeId = null;
      this.layout();
      this.render();
    }
  };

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
      if (prev.blockId === "enter-ex11") {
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
    const keep = candidates.reduce((acc, item) => {
      const depth = depthMap.get(item.id) ?? Number.POSITIVE_INFINITY;
      if (!acc) {
        return { item, depth };
      }
      return depth < acc.depth ? { item, depth } : acc;
    }, null as { item: DragNode; depth: number } | null)!.item;
    const keepDepth = depthMap.get(keep.id) ?? Number.POSITIVE_INFINITY;
    if (Number.isFinite(keepDepth)) {
      this.forcedDepth.set(keep.id, keepDepth);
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
        const dist = Math.abs(entry.node.y + this.options.nodeHeight / 2 - y);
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
        const width = this.nodeSizes.get(node.id)?.width ?? this.options.nodeWidth;
        const height = this.nodeSizes.get(node.id)?.height ?? this.options.nodeHeight;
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

    let nearestNode: { node: DragNode; dist: number } | null = null;
    this.nodes.forEach((node) => {
      const dx = Math.max(node.x - x, 0, x - (node.x + this.options.nodeWidth));
      const dy = Math.max(node.y - y, 0, y - (node.y + this.options.nodeHeight));
      const dist = Math.hypot(dx, dy);
      if (!nearestNode || dist < nearestNode.dist) {
        nearestNode = { node, dist };
      }
    });

    if (nearestNode && nearestNode.dist <= nodeHitMargin) {
      const node = nearestNode.node;
      const width = this.nodeSizes.get(node.id)?.width ?? this.options.nodeWidth;
      const isAppendZone = x > node.x + width * 0.7;
      if (node.blockId === "group" && !isAppendZone) {
        return { type: "group", targetNodeId: node.id };
      }
      if (isAppendZone) {
        return { type: "append", targetNodeId: node.id };
      }
      const base = this.getIncomingParent(node.id) ?? node.id;
      return { type: "branch", targetNodeId: base, zone: y < node.y + this.options.nodeHeight / 2 ? "top" : "bottom" };
    }

    for (let i = 0; i < this.edges.length; i += 1) {
      const edge = this.edges[i];
      const source = this.nodes.find((node) => node.id === edge.from);
      const target = this.nodes.find((node) => node.id === edge.to);
      if (!source || !target) {
        continue;
      }
      const sourceSize = this.nodeSizes.get(source.id) ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
      const targetSize = this.nodeSizes.get(target.id) ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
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
            this.guide = {
              fromX: node.x + this.options.nodeWidth,
              fromY: node.y + this.options.nodeHeight / 2,
              toX: this.lastPointerWorld.x,
              toY: this.lastPointerWorld.y
            };
          }
        } else {
          nodeEl.classList.add(candidate.zone === "top" ? "drop-branch-top" : "drop-branch-bottom");
          const node = this.nodes.find((item) => item.id === candidate.targetNodeId);
          if (node) {
            this.guide = {
              fromX: node.x + this.options.nodeWidth,
              fromY: node.y + this.options.nodeHeight / 2,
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
      this.nodesLayer.querySelector<HTMLElement>(`[data-node-id='${source.id}']`)?.classList.add("drop-append");
      this.guide = {
        fromX: source.x + this.options.nodeWidth,
        fromY: source.y + this.options.nodeHeight / 2,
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
      const size = this.nodeSizes.get(node.id);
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

    const visitedDepth = new Map<string, number>();
    let currentY = 120;

    const traverse = (nodeId: string, depth: number) => {
      const nodeDepth = depthMap.get(nodeId) ?? depth;
      const seenDepth = visitedDepth.get(nodeId);
      if (seenDepth !== undefined && seenDepth <= nodeDepth) {
        return;
      }
      visitedDepth.set(nodeId, nodeDepth);

      const node = this.nodes.find((n) => n.id === nodeId);
      if (!node) {
        return;
      }
      const children = adj[nodeId] ?? [];

      const shift = shiftByDepth[nodeDepth] ?? 0;
      node.x = 80 + nodeDepth * (this.options.nodeWidth + this.options.gapX) + shift;

      if (children.length === 0) {
        node.y = currentY;
        currentY += this.options.nodeHeight + this.options.gapY;
      } else {
        let firstChildY = 0;
        let lastChildY = 0;
        children.forEach((childId, index) => {
          const childDepth = (depthMap.get(childId) ?? nodeDepth + 1);
          traverse(childId, childDepth);
          const childNode = this.nodes.find((n) => n.id === childId);
          if (!childNode) {
            return;
          }
          if (index === 0) {
            firstChildY = childNode.y;
          }
          if (index === children.length - 1) {
            lastChildY = childNode.y;
          }
        });
        node.y = (firstChildY + lastChildY) / 2 || currentY;
      }
    };

    currentY = 120;
    roots.forEach((root) => traverse(root.id, 0));

    const expandedNode = this.nodes.find((node) => node.id === this.activeNodeId);
    if (expandedNode) {
      const expandedSize = this.nodeSizes.get(expandedNode.id);
      if (expandedSize && expandedSize.height > this.options.nodeHeight) {
        const delta = expandedSize.height - this.options.nodeHeight;
        this.nodes.forEach((node) => {
          if (node.y > expandedNode.y) {
            node.y += delta;
          }
        });
      }
    }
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
      case "enter-ex11":
        return (node.settings?.stageName as string) || "未设关卡";
      case "sortie": {
        const point = (node.settings?.battlePoint as string) || "未设点位";
        const formation = (node.settings?.formation as string) || "未设阵型";
        return `${point} / ${formation}`;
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
    let maxX = 0;
    let maxY = 0;

    this.nodes.forEach((node) => {
      const schema = this.getSettingsSchema(node.blockId);
      if (!node.settings) {
        node.settings = this.initNodeSettings(node.blockId);
      }
      const settings = this.buildSettingsHtml(node, schema);
      const hasSettings = settings.length > 0;
      const size = this.nodeSizes.get(node.id) ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };

      const el = document.createElement("div");
      el.className = "demo-node";
      if (node.blockId === "group") {
        el.classList.add("is-group");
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
      el.classList.toggle("is-branch-base", isBranchBase);
      el.style.width = isSelected && hasSettings ? "auto" : `${this.options.nodeWidth}px`;
      el.style.height = isSelected && hasSettings ? "auto" : `${this.options.nodeHeight}px`;
      el.style.minWidth = `${this.options.nodeWidth}px`;
      el.style.minHeight = `${this.options.nodeHeight}px`;
      el.style.alignItems = isSelected && hasSettings ? "flex-start" : "center";
      el.style.justifyContent = isSelected && hasSettings ? "flex-start" : "center";
      el.style.setProperty("--node-label-width", `${size.labelWidth}px`);

      el.innerHTML = `
        <span class="node-label">${node.label}</span>
        <span class="node-sub">${this.getNodeSummary(node)}</span>
        <button class="node-remove" type="button" aria-label="删除">×</button>
        ${isSelected && hasSettings ? `<div class=\"node-settings\">${settings.join("")}</div>` : ""}
        ${node.blockId === "group" ? this.renderGroupChildren(node) : ""}
        ${node.blockId === "group" ? `<button class=\"group-enter\" type=\"button\">进入任务组</button>` : ""}
      `;

      el.addEventListener("click", (event) => {
        event.stopPropagation();
        const target = event.target as HTMLElement | null;
        if (target?.closest("input, select, label")) {
          return;
        }
        if (this.activeNodeId && this.activeNodeId !== node.id) {
          this.recordNodeDepth(this.activeNodeId);
        }
        if (this.activeNodeId !== node.id) {
          this.activeNodeId = node.id;
          this.layout();
          this.render();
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
          if (node.blockId === "enter-ex11" && key === "stageName") {
            void this.loadMap(String(node.settings![key] ?? ""));
            needsRefresh = true;
          }
          if (node.blockId === "sortie" && (key === "enemyAction" || key === "detourFailAction" || key === "enemyThreshold")) {
            needsRefresh = true;
          }
          if (node.blockId === "sortie" && key === "battlePoint") {
            if (this.mergeBattleNode(node)) {
              needsRefresh = true;
            }
          }
          if (node.blockId === "group" && key === "terminateType") {
            needsRefresh = true;
          }
        });
        if (needsRefresh) {
          this.layout();
          this.render();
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
        this.layout();
        this.render();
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
        this.enterGroup(node.id);
      });

      el.addEventListener("dragstart", (event) => {
        if (!event.dataTransfer) {
          return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(this.options.dragType, node.id);
        event.dataTransfer.setData("text/label", node.label);
        this.movingNodeId = node.id;
      });
      el.draggable = true;

      const removeButton = el.querySelector<HTMLButtonElement>(".node-remove");
      removeButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        this.removeNode(node.id);
        if (this.activeNodeId === node.id) {
          this.activeNodeId = null;
        }
        this.layout();
        this.render();
      });

      this.nodesLayer.appendChild(el);
      const measuredWidth = el.offsetWidth || this.options.nodeWidth;
      const measuredHeight = el.offsetHeight || this.options.nodeHeight;
      this.nodeSizes.set(node.id, {
        width: measuredWidth,
        height: measuredHeight,
        labelWidth: size.labelWidth
      });
      maxX = Math.max(maxX, node.x + measuredWidth);
      maxY = Math.max(maxY, node.y + measuredHeight);
    });

    this.connectionsLayer.innerHTML = "";
    this.edges.forEach((edge, index) => {
      const source = this.nodes.find((node) => node.id === edge.from);
      const target = this.nodes.find((node) => node.id === edge.to);
      if (!source || !target) {
        return;
      }

      const sourceSize = this.nodeSizes.get(source.id) ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
      const targetSize = this.nodeSizes.get(target.id) ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };

      const startX = source.x + sourceSize.width;
      const startY = source.y + sourceSize.height / 2;
      const endX = target.x;
      const endY = target.y + targetSize.height / 2;

      const c1x = startX + 50;
      const c1y = startY;
      const c2x = endX - 50;
      const c2y = endY;

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M ${startX} ${startY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`);
      path.setAttribute("class", "demo-connection");
      if (target.status === "done") {
        path.classList.add("is-done");
      }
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

  private getSettingsSchema(blockId?: string): SettingsField[] {
    switch (blockId) {
      case "enter-ex11":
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
        settings[field.key] = field.options?.[0] ?? "";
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
    }
    if (blockId === "enter-ex11") {
      const stageName = String(settings.stageName ?? "");
      if (stageName) {
        void this.loadMap(stageName);
      }
    }
    return settings;
  }

  private buildSettingsHtml(node: DragNode, schema: SettingsField[]) {
    if (!node.settings) {
      return [];
    }
    if (node.blockId === "group") {
      return this.buildGroupSettings(node);
    }
    if (node.blockId === "sortie") {
      return this.buildSortieSettings(node);
    }
    return schema.map((field) => {
      const value = node.settings?.[field.key];
      if (field.key === "startTime" && node.settings?.enableCondition !== true) {
        return "";
      }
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
            <select data-field="${field.key}">
              ${options}
            </select>
          </label>
        `;
      }
      if (field.type === "checkbox") {
        const checked = value === true ? "checked" : "";
        return `
          <label class="checkbox">
            <span>${field.label}</span>
            <input type="checkbox" data-field="${field.key}" ${checked} />
          </label>
        `;
      }
      if (field.key === "repeatCount") {
        const textValue = typeof value === "string" ? value : String(value ?? "1");
        return `
        <label>
          <span>${field.label}</span>
          <input type="number" min="1" step="1" data-field="${field.key}" value="${textValue}" />
        </label>
      `;
      }
      if (field.key === "startTime") {
        const textValue = typeof value === "string" ? value : "";
        return `
        <label>
          <span>${field.label}</span>
          <input type="time" data-field="${field.key}" value="${textValue}" />
        </label>
      `;
      }
      const textValue = typeof value === "string" ? value : "";
      return `
        <label>
          <span>${field.label}</span>
          <input type="text" data-field="${field.key}" placeholder="${field.placeholder ?? ""}" value="${textValue}" />
        </label>
      `;
    });
  }

  private renderGroupChildren(node: DragNode) {
    const children = node.children ?? [];
    if (children.length === 0) {
      return `<div class="group-children empty">拖入任务到任务组</div>`;
    }
    return `
      <div class="group-children">
        ${children.map((child) => `<span class=\"group-chip\">${child.label}</span>`).join("")}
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
      this.layout();
      this.render();
    });

    container.querySelectorAll<HTMLButtonElement>(".cond-remove").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.condIndex);
        const conditions = this.getEnemyConditions(node).filter((_, idx) => idx !== index);
        node.settings!.enemyConditions = conditions;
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
        this.layout();
        this.render();
      });
    });
  }

  private buildSortieSettings(node: DragNode) {
    const enemyDetect = node.settings?.enemyDetect === true;
    const enemyThreshold = (node.settings?.enemyThreshold as string) ?? "0";
    const conditions = this.getEnemyConditions(node);
    const enemyAction = (node.settings?.enemyAction as string) ?? "撤退";
    const detourFailAction = (node.settings?.detourFailAction as string) ?? "退出游戏";

    const battlePoint = node.settings?.battlePoint as string | undefined;
    const formation = node.settings?.formation as string | undefined;
    const detour = node.settings?.detour === true;

    const mapOptions = this.getBattlePointOptions(node);
    const resolvedBattlePoint = mapOptions.length > 0 && (!battlePoint || !mapOptions.includes(battlePoint))
      ? mapOptions[0]
      : battlePoint;
    if (resolvedBattlePoint && resolvedBattlePoint !== battlePoint) {
      node.settings!.battlePoint = resolvedBattlePoint;
    }
    const battlePointOptions = mapOptions
      .map((option) => `<option ${resolvedBattlePoint === option ? "selected" : ""}>${option}</option>`)
      .join("");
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
          <span>战斗点位</span>
          <select data-field=\"battlePoint\">${battlePointOptions}</select>
        </label>
      `,
      `
        <label>
          <span>战斗阵型</span>
          <select data-field=\"formation\">${formationOptions}</select>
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
      const candidates = [
        new URL(`../../maps/${fileName}`, import.meta.url).toString(),
        `/maps/${fileName}`
      ];
      let loaded = false;
      for (const url of candidates) {
        const response = await fetch(url);
        if (!response.ok) {
          continue;
        }
        this.mapData = (await response.json()) as Record<string, { position: number[]; next: string[] }>;
        this.mapStage = fileName;
        loaded = true;
        break;
      }
      if (!loaded) {
        this.mapData = null;
        this.mapStage = null;
        return;
      }
      this.layout();
      this.render();
    } catch {
      this.mapData = null;
      this.mapStage = null;
    }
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
    this.updateBreadcrumb();
    this.layout();
    this.render();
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
        groupFlow
      } as FlowNodeSnapshot;
    });
    const edges = flow.edges.map((edge) => ({ ...edge }));
    return { nodes, edges };
  }

  public exportFlowSnapshot(): FlowSnapshot {
    return this.cloneFlowSnapshot({ nodes: this.nodes, edges: this.edges });
  }

  public importFlowSnapshot(snapshot: FlowSnapshot) {
    this.nodes = snapshot.nodes.map((node) => ({
      id: node.id,
      label: node.label,
      blockId: node.blockId,
      settings: node.settings ? JSON.parse(JSON.stringify(node.settings)) : undefined,
      children: node.children ? JSON.parse(JSON.stringify(node.children)) : undefined,
      groupFlow: node.groupFlow ? this.fromSnapshot(node.groupFlow) : undefined,
      x: 0,
      y: 0
    }));
    this.edges = snapshot.edges.map((edge) => ({ ...edge }));
    this.layout();
    this.render();
  }

  private fromSnapshot(snapshot: FlowSnapshot) {
    return {
      nodes: snapshot.nodes.map((node) => ({
        id: node.id,
        label: node.label,
        blockId: node.blockId,
        settings: node.settings ? JSON.parse(JSON.stringify(node.settings)) : undefined,
        children: node.children ? JSON.parse(JSON.stringify(node.children)) : undefined,
        groupFlow: node.groupFlow ? this.fromSnapshot(node.groupFlow) : undefined,
        x: 0,
        y: 0
      })),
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
  }

  private getLabelForBlock(blockId?: string) {
    switch (blockId) {
      case "group":
        return "任务组";
      case "enter-ex11":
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
    const nodes = this.nodes.filter((node) => node.blockId !== "start");
    if (nodes.length === 0) {
      return { steps: 0, preview: "空流程" };
    }
    const sorted = [...nodes].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const labels = sorted.map((node) => node.label);
    return { steps: labels.length, preview: labels.join(" → ") };
  }
}

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".tab"));
const panels = Array.from(document.querySelectorAll<HTMLElement>("[data-panel]"));

const setActiveTab = (tabId: "start" | "config") => {
  tabs.forEach((tab) => tab.classList.toggle("is-active", tab.dataset.tab === tabId));
  panels.forEach((panel) => panel.classList.toggle("is-hidden", panel.dataset.panel !== tabId));
};

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const tabId = (tab.dataset.tab ?? "start") as "start" | "config";
    setActiveTab(tabId);
  });
});

const configList = document.querySelector<HTMLElement>("[data-config-list]");
const runList = document.querySelector<HTMLElement>("[data-run-list]");
const flowSelect = document.querySelector<HTMLSelectElement>("[data-flow-select]");
const flowNameInput = document.querySelector<HTMLInputElement>("[data-flow-name]");
const saveFlowButton = document.querySelector<HTMLButtonElement>("[data-save-flow]");
const savedList = document.querySelector<HTMLDivElement>("[data-saved-list]");
const runListNameInput = document.querySelector<HTMLInputElement>("[data-runlist-name]");
const runListSaveButton = document.querySelector<HTMLButtonElement>("[data-runlist-save]");
const runListSelect = document.querySelector<HTMLSelectElement>("[data-runlist-select]");
const runListDeleteButton = document.querySelector<HTMLButtonElement>("[data-runlist-delete]");

const savedFlowsStorageKey = "scriptGuiSavedFlows";
const runListsStorageKey = "scriptGuiRunLists";
let savedFlows: SavedFlow[] = [];
let savedRunLists: SavedRunList[] = [];

const loadSavedFlows = () => {
  try {
    const raw = localStorage.getItem(savedFlowsStorageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as SavedFlow[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const persistSavedFlows = (flows: SavedFlow[]) => {
  localStorage.setItem(savedFlowsStorageKey, JSON.stringify(flows));
};

const loadRunLists = () => {
  try {
    const raw = localStorage.getItem(runListsStorageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as SavedRunList[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const persistRunLists = (lists: SavedRunList[]) => {
  localStorage.setItem(runListsStorageKey, JSON.stringify(lists));
};

const renderSavedFlows = () => {
  if (!savedList) {
    return;
  }
  const groupCard = `
    <div class="flow-item flow-item--logic" draggable="true" data-flow-id="group" data-block-id="group" data-tooltip="逻辑任务组" style="--i:0">
      <div class="flow-title">任务组</div>
      <div class="flow-actions">
        <span class="flow-meta">逻辑</span>
        <button class="flow-remove" type="button" aria-label="删除">×</button>
      </div>
    </div>
  `;
  const flowsHtml = savedFlows
    .map(
      (flow, index) => `
        <div class="flow-item" draggable="true" data-flow-id="${flow.id}" data-tooltip="${flow.preview}" style="--i:${index + 1}">
          <div class="flow-title">${flow.name}</div>
          <div class="flow-actions">
            <span class="flow-meta">${flow.steps} 步</span>
            <button class="flow-remove" type="button" aria-label="删除">×</button>
          </div>
        </div>
      `
    )
    .join("");

  const emptyState = savedFlows.length === 0 ? `<div class="empty-state">尚未保存任何流程。</div>` : "";
  savedList.innerHTML = groupCard + flowsHtml + emptyState;

  const flowItems = Array.from(savedList.querySelectorAll<HTMLElement>(".flow-item"));
  flowItems.forEach((item) => {
    item.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".flow-remove")) {
        return;
      }
      flowItems.forEach((el) => el.classList.remove("is-selected"));
      item.classList.add("is-selected");
    });
    item.addEventListener("dragstart", (event) => {
      if (!event.dataTransfer) {
        return;
      }
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData("text/flow", item.dataset.flowId ?? "");
      const label = item.querySelector(".flow-title")?.textContent ?? "流程";
      event.dataTransfer.setData("text/label", label);
      event.dataTransfer.setData("text/plain", label);
      const blockId = item.dataset.blockId;
      if (blockId) {
        event.dataTransfer.setData("text/block", blockId);
      }
      lastDragMeta = { label, blockId: blockId ?? "", flowId: item.dataset.flowId ?? "" };
    });
    item.querySelector<HTMLButtonElement>(".flow-remove")?.addEventListener("click", (event) => {
      event.stopPropagation();
      const id = item.dataset.flowId;
      if (!id) {
        return;
      }
      savedFlows = savedFlows.filter((flow) => flow.id !== id);
      persistSavedFlows(savedFlows);
      renderSavedFlows();
      renderFlowOptions();
    });
  });
};

let configCanvas: DragCanvas | null = null;
if (configList) {
  configCanvas = new DragCanvas(configList, {
    dragType: "text/plain",
    nodeWidth: 140,
    nodeHeight: 50,
    gapX: 100,
    gapY: 100
  });
}

let runCanvas: DragCanvas | null = null;
if (runList) {
  runCanvas = new DragCanvas(runList, {
    dragType: "text/flow",
    nodeWidth: 140,
    nodeHeight: 50,
    gapX: 100,
    gapY: 100
  });
}

const draggableBlocks = Array.from(document.querySelectorAll<HTMLElement>("[data-block]"));

draggableBlocks.forEach((block) => {
  block.addEventListener("dragstart", (event) => {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.effectAllowed = "copy";
    const label = block.dataset.label ?? block.textContent ?? "块";
    event.dataTransfer.setData("text/block", block.dataset.block ?? "");
    event.dataTransfer.setData("text/plain", label);
    event.dataTransfer.setData("text/label", label);
    lastDragMeta = { label, blockId: block.dataset.block ?? "" };
  });
});

savedFlows = loadSavedFlows();
renderSavedFlows();
savedRunLists = loadRunLists();

const renderFlowOptions = () => {
  if (!flowSelect) {
    return;
  }
  flowSelect.innerHTML = `
    <option value="new">新建流程</option>
    ${savedFlows.map((flow) => `<option value="${flow.id}">${flow.name}</option>`).join("")}
  `;
};

renderFlowOptions();

flowSelect?.addEventListener("change", () => {
  if (!configCanvas) {
    return;
  }
  const selectedId = flowSelect.value;
  if (selectedId === "new") {
    configCanvas.importFlowSnapshot({ nodes: [], edges: [] });
    if (flowNameInput) {
      flowNameInput.value = "";
    }
    return;
  }
  const flow = savedFlows.find((item) => item.id === selectedId);
  if (flow?.flow) {
    configCanvas.importFlowSnapshot(flow.flow);
  } else {
    configCanvas.importFlowSnapshot({ nodes: [], edges: [] });
  }
  if (flowNameInput) {
    flowNameInput.value = flow?.name ?? "";
  }
});

const renderRunListOptions = () => {
  if (!runListSelect) {
    return;
  }
  runListSelect.innerHTML = `
    <option value="default">默认执行列表</option>
    ${savedRunLists.map((list) => `<option value="${list.id}">${list.name}</option>`).join("")}
  `;
};

renderRunListOptions();

runListSaveButton?.addEventListener("click", () => {
  if (!runCanvas || !runListNameInput) {
    return;
  }
  const name = runListNameInput.value.trim();
  if (!name) {
    runListNameInput.focus();
    return;
  }
  const snapshot = runCanvas.exportFlowSnapshot();
  if (snapshot.nodes.length === 0) {
    return;
  }
  const items = runCanvas.getLinearNodes().map((node) => ({ label: node.label, blockId: node.blockId }));
  const newList: SavedRunList = { id: `${Date.now()}`, name, items, flow: snapshot };
  savedRunLists = [newList, ...savedRunLists];
  persistRunLists(savedRunLists);
  renderRunListOptions();
  runListSelect!.value = newList.id;
  runListNameInput.value = "";
});

runListSelect?.addEventListener("change", () => {
  if (!runCanvas) {
    return;
  }
  const selectedId = runListSelect.value;
  if (selectedId === "default") {
    return;
  }
  const list = savedRunLists.find((item) => item.id === selectedId);
  if (!list) {
    return;
  }
  if (list.flow) {
    runCanvas.importFlowSnapshot(list.flow);
  } else if (list.items) {
    runCanvas.setLinearFlow(list.items);
  }
});

runListDeleteButton?.addEventListener("click", () => {
  if (!runListSelect) {
    return;
  }
  const selectedId = runListSelect.value;
  if (selectedId === "default") {
    return;
  }
  savedRunLists = savedRunLists.filter((list) => list.id !== selectedId);
  persistRunLists(savedRunLists);
  renderRunListOptions();
  runListSelect.value = "default";
});

saveFlowButton?.addEventListener("click", () => {
  if (!configCanvas || !flowNameInput) {
    return;
  }
  const name = flowNameInput.value.trim();
  if (!name) {
    flowNameInput.focus();
    return;
  }
  const summary = configCanvas.getFlowPreview();
  if (summary.steps === 0) {
    return;
  }
  const newFlow: SavedFlow = {
    id: `${Date.now()}`,
    name,
    steps: summary.steps,
    preview: summary.preview,
    flow: configCanvas.exportFlowSnapshot()
  };
  savedFlows = [newFlow, ...savedFlows];
  persistSavedFlows(savedFlows);
  renderSavedFlows();
  renderFlowOptions();
  flowNameInput.value = "";
});

const startRunButton = document.querySelector<HTMLButtonElement>("[data-start-run]");
const logBody = document.querySelector<HTMLDivElement>("[data-log-body]");
const clearLogButton = document.querySelector<HTMLButtonElement>("[data-clear-log]");

clearLogButton?.addEventListener("click", () => {
  if (logBody) {
    logBody.innerHTML = "";
  }
});

startRunButton?.addEventListener("click", () => {
  if (!runCanvas || !logBody) {
    return;
  }
  const nodes = runCanvas.getOrderedNodes();
  if (nodes.length === 0) {
    return;
  }
  logBody.innerHTML = "";
  nodes.forEach((node) => {
    node.status = "idle";
  });
  runCanvas.render();

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const executeNodes = async (list: DragNode[]) => {
    for (let index = 0; index < list.length; index += 1) {
      const node = list[index];
      node.status = "running";
      runCanvas.render();
      logBody.insertAdjacentHTML("beforeend", `<div class=\"log-line\">开始执行: ${node.label}</div>`);
      await wait(300);

      if (node.blockId === "group") {
        const shouldRunGroup = node.settings?.enableCondition !== true || node.settings?.enableCondition === undefined;
        if (shouldRunGroup && node.groupFlow && node.groupFlow.nodes.length > 0) {
          runCanvas.enterGroupFlow(node.id);
          const groupNodes = runCanvas.getOrderedNodes();
          await executeNodes(groupNodes);
          runCanvas.exitGroupFlow();
        }
      }

      if (index % 5 === 4) {
        node.status = "error";
        logBody.insertAdjacentHTML("beforeend", `<div class=\"log-line error\">错误: ${node.label}</div>`);
      } else if (index % 3 === 2) {
        node.status = "warn";
        logBody.insertAdjacentHTML("beforeend", `<div class=\"log-line warn\">警告: ${node.label}</div>`);
      } else {
        node.status = "done";
        logBody.insertAdjacentHTML("beforeend", `<div class=\"log-line\">完成: ${node.label}</div>`);
      }
      runCanvas.render();
      logBody.scrollTop = logBody.scrollHeight;
      await wait(200);
    }
  };

  void executeNodes(nodes);
});
