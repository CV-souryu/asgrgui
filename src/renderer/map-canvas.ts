import type {
  DragEdge,
  DragNode,
  MapCanvasOptions,
  MapData,
  MapPoint,
  SettingsField
} from "./types";

// 地图节点设置持久化回调类型
type PersistCallback = (mapKey: string, settings: Record<string, unknown>) => void;

export class MapCanvas {
  private host: HTMLElement;
  private options: MapCanvasOptions;
  private nodesLayer: HTMLDivElement;
  private connectionsLayer: SVGSVGElement;
  private nodes: DragNode[] = [];
  private edges: DragEdge[] = [];
  private activeNodeId: string | null = null;
  private mapData: MapData | null = null;
  private mapStage: string | null = null;
  private nodeSizes = new Map<string, { width: number; height: number; labelWidth: number }>();
  private measuredSizes = new Map<string, { width: number; height: number; labelWidth: number }>();
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private arrowId = `arrow-${Math.random().toString(16).slice(2)}`;
  private persistCallback: PersistCallback | null = null;
  private exitCallback: (() => void) | null = null;
  private breadcrumb: HTMLDivElement;
  private stageName = "";
  private fleetNode: DragNode | null = null;
  private resupplyNode: DragNode | null = null;

  constructor(host: HTMLElement, options: MapCanvasOptions) {
    this.host = host;
    this.options = options;

    this.host.classList.add("demo-canvas");

    this.breadcrumb = document.createElement("div");
    this.breadcrumb.className = "canvas-breadcrumb";
    this.host.appendChild(this.breadcrumb);

    this.connectionsLayer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.connectionsLayer.classList.add("demo-connections");
    this.nodesLayer = document.createElement("div");
    this.nodesLayer.classList.add("demo-nodes");

    this.host.appendChild(this.connectionsLayer);
    this.host.appendChild(this.nodesLayer);

    this.init();
  }

  private init() {
    this.host.addEventListener("click", this.handleCanvasClick);
    this.host.addEventListener("mousedown", this.handlePanStart);
    window.addEventListener("mousemove", this.handlePanMove);
    window.addEventListener("mouseup", this.handlePanEnd);
    this.host.addEventListener("wheel", this.handleZoom, { passive: false });
  }

  private centerOnNode(nodeId: string) {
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

  public setPersistCallback(callback: PersistCallback) {
    this.persistCallback = callback;
  }

  public setExitCallback(callback: () => void) {
    this.exitCallback = callback;
    console.debug('[MapCanvas] setExitCallback called', callback);
  }

  public async loadMap(stageName: string, savedSettings?: Record<string, DragNode["settings"]>) {
    // console.log('[MapCanvas] loadMap called', stageName, savedSettings);
    this.nodesLayer.innerHTML = "";
    this.connectionsLayer.innerHTML = "";
    const trimmed = stageName.trim();
    if (!trimmed) {
      this.mapData = null;
      this.mapStage = null;
      this.nodes = [];
      this.edges = [];
      this.render();
      return;
    }
    // alert(trimmed);
    this.stageName = trimmed;
    const fileName = trimmed.endsWith(".json") ? trimmed : `${trimmed}.json`;
    alert(this.mapStage + ' ' + fileName);
    /*if (this.mapStage === fileName) {
      return;
    }*/
    try {
      const url = `/resource/maps/${fileName}`;
      const response = await fetch(url);
      if (!response.ok) {
        this.mapData = null;
        this.mapStage = null;
        console.warn(`Failed to load map: ${fileName}, status: ${response.status}`);
        this.nodes = [];
        this.edges = [];
        this.render();
        return;
      }
      // alert(`成功加载地图文件: ${fileName}，正在解析...`);
      this.mapData = await response.json();
      this.mapStage = fileName;
      this.buildMapNodes(savedSettings);
      // 预先计算居中panX/panY
      const startNode = this.nodes.find(n => n.blockId === "sortie" || n.blockId === "start");
      if (startNode) {
        const canvasRect = this.host.getBoundingClientRect();
        const parent = this.host.parentElement;
        let viewportWidth = canvasRect.width;
        if (parent) {
          const parentRect = parent.getBoundingClientRect();
          viewportWidth = parentRect.width;
        }
        const size = this.getNodeSize(startNode.id);
        const centerX = startNode.x + size.width / 2;
        const centerY = startNode.y + size.height / 2;
        const verticalOffset = 40;
        this.panX = (viewportWidth / 2) - centerX * this.zoom;
        this.panY = (canvasRect.height / 2 + verticalOffset) - centerY * this.zoom;
      } else {
        this.centerMap();
      }
      alert(`已加载地图: ${fileName}，共 ${this.nodes.length} 个节点，${this.edges.length} 条连接`);
      this.updateBreadcrumb();
      this.render();
    } catch (e) {
      this.mapData = null;
      this.mapStage = null;
      console.error('loadMap error:', e);
      this.nodes = [];
      this.edges = [];
      this.render();
    }
  }

  private buildMapNodes(savedSettings?: Record<string, DragNode["settings"]>) {
    if (!this.mapData) {
      this.nodes = [];
      this.edges = [];
      return;
    }

    const entries: [string, MapPoint][] = Object.entries(this.mapData);
    const xs = entries.map(([, data]) => Array.isArray(data.pos) ? data.pos[0] : Array.isArray(data.position) ? data.position[0] : 0);
    const ys = entries.map(([, data]) => Array.isArray(data.pos) ? data.pos[1] : Array.isArray(data.position) ? data.position[1] : 0);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const padding = 80;

    // 创建地图节点
    this.nodes = entries.map(([key, data]) => {
      let blockId = "sortie";
      if (data.type === "Start") blockId = "start";
      else if (data.type === "Boss") blockId = "sortie";
      else if (data.type === "Resource") blockId = "resupply";
      else if (data.type === "Normal") blockId = "sortie";

      // 使用保存的设置或初始化默认设置
      const settings = savedSettings?.[key] ?? this.initNodeSettings(blockId, data);
      const pos = Array.isArray(data.pos) ? data.pos : Array.isArray(data.position) ? data.position : [0, 0];

      return {
        id: `map_${key}`,
        label: key === "0" ? "出发点" : `${key}点`,
        x: pos[0] - minX + padding,
        y: pos[1] - minY + padding,
        blockId,
        settings,
        mapKey: key,
        locked: true // 锁定位置和基本属性
      } as DragNode;
    });

    // 缩放处理
    const mapOnly = this.nodes.filter((node) => node.mapKey);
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

    // 创建边
    this.edges = [];
    entries.forEach(([key, data]) => {
      (data.next ?? []).forEach((next) => {
        this.edges.push({ from: `map_${key}`, to: `map_${next}` });
      });
    });

    // 添加编队和补给节点
    const zeroNode = this.nodes.find((node) => node.mapKey === "0");
    if (zeroNode) {
      const { fleetNode, resupplyNode } = this.placeFleetAndResupply(zeroNode);
      this.fleetNode = fleetNode;
      this.resupplyNode = resupplyNode;
      this.nodes.push(fleetNode, resupplyNode);
      this.edges.push({ from: fleetNode.id, to: resupplyNode.id });
      this.edges.push({ from: resupplyNode.id, to: zeroNode.id });
    }
  }

  private placeFleetAndResupply(zeroNode: DragNode) {
    const gap = 24;
    const nodeHeight = this.options.nodeHeight;
    const getBaseWidth = (blockId?: string) => {
      if (blockId === "sortie") return 110;
      if (blockId === "fleet" || blockId === "resupply" || blockId === "return-port") return 120;
      return this.options.nodeWidth;
    };

    const mapNodes = this.nodes.filter((node) => node.mapKey);

    // 如果没有地图节点，使用默认位置
    if (mapNodes.length === 0) {
      const fleetNode: DragNode = {
        id: "map_fleet",
        label: "编队",
        x: zeroNode.x - 200,
        y: zeroNode.y,
        blockId: "fleet",
        settings: this.initNodeSettings("fleet"),
        locked: true
      };
      const resupplyNode: DragNode = {
        id: "map_resupply",
        label: "补给",
        x: zeroNode.x - 100,
        y: zeroNode.y,
        blockId: "resupply",
        settings: this.initNodeSettings("resupply"),
        locked: true
      };
      return { fleetNode, resupplyNode };
    }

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
    const existingSegments = this.edges
      .map((edge) => {
        const from = this.nodes.find((node) => node.id === edge.from);
        const to = this.nodes.find((node) => node.id === edge.to);
        if (!from || !to) return null;
        return segment(from, to);
      })
      .filter((seg): seg is { a: { x: number; y: number }; b: { x: number; y: number } } => !!seg);

    const rectIntersects = (a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) => {
      return !(a.x2 <= b.x1 || a.x1 >= b.x2 || a.y2 <= b.y1 || a.y1 >= b.y2);
    };

    const orientation = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => {
      const val = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
      if (val === 0) return 0;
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
      if (o1 !== o2 && o3 !== o4) return true;
      if (o1 === 0 && onSegment(s1.a, s2.a, s1.b)) return true;
      if (o2 === 0 && onSegment(s1.a, s2.b, s1.b)) return true;
      if (o3 === 0 && onSegment(s2.a, s1.a, s2.b)) return true;
      if (o4 === 0 && onSegment(s2.a, s1.b, s2.b)) return true;
      return false;
    };

    const boundsRect = { x1: bounds.minX, y1: bounds.minY, x2: bounds.maxX, y2: bounds.maxY };
    const fleetWidth = getBaseWidth("fleet");
    const resupplyWidth = getBaseWidth("resupply");
    const padding = 80;
    const laneOffsets = [0, -60, 60, -120, 120, -180, 180];
    const candidates: Array<{ fleet: { x: number; y: number }; resupply: { x: number; y: number }; score: number }> = [];

    const scoreCandidate = (fleetPos: { x: number; y: number }, resupplyPos: { x: number; y: number }) => {
      const fleetRect = { x1: fleetPos.x, y1: fleetPos.y, x2: fleetPos.x + fleetWidth, y2: fleetPos.y + nodeHeight };
      const resupplyRect = { x1: resupplyPos.x, y1: resupplyPos.y, x2: resupplyPos.x + resupplyWidth, y2: resupplyPos.y + nodeHeight };
      let overlapCount = 0;
      mapRects.forEach((rect) => {
        if (rectIntersects(rect, fleetRect) || rectIntersects(rect, resupplyRect)) overlapCount += 1;
      });
      let insideCount = 0;
      if (rectIntersects(boundsRect, fleetRect)) insideCount += 1;
      if (rectIntersects(boundsRect, resupplyRect)) insideCount += 1;
      const fleetNode: DragNode = { id: "map_fleet", label: "编队", x: fleetPos.x, y: fleetPos.y, blockId: "fleet" };
      const resupplyNode: DragNode = { id: "map_resupply", label: "补给", x: resupplyPos.x, y: resupplyPos.y, blockId: "resupply" };
      const newSegments = [segment(fleetNode, resupplyNode), segment(resupplyNode, zeroNode)];
      let intersectCount = 0;
      newSegments.forEach((seg) => {
        existingSegments.forEach((existing) => {
          if (segmentsIntersect(seg, existing)) intersectCount += 1;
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
      pushCandidate({ x: leftResupplyX - gap - fleetWidth, y: leftResupplyY }, { x: leftResupplyX, y: leftResupplyY });

      const rightResupplyX = bounds.maxX + padding;
      const rightResupplyY = zeroNode.y + offset;
      pushCandidate({ x: rightResupplyX + resupplyWidth + gap, y: rightResupplyY }, { x: rightResupplyX, y: rightResupplyY });

      const topResupplyX = zeroNode.x + offset;
      const topResupplyY = bounds.minY - padding - nodeHeight;
      pushCandidate({ x: topResupplyX, y: topResupplyY - gap - nodeHeight }, { x: topResupplyX, y: topResupplyY });

      const bottomResupplyX = zeroNode.x + offset;
      const bottomResupplyY = bounds.maxY + padding;
      pushCandidate({ x: bottomResupplyX, y: bottomResupplyY + nodeHeight + gap }, { x: bottomResupplyX, y: bottomResupplyY });
    });

    candidates.sort((a, b) => a.score - b.score);
    const best = candidates[0];
    if (!best) {
      // 如果没有找到合适的位置，使用默认位置
      const defaultFleetPos = { x: zeroNode.x - 200, y: zeroNode.y };
      const defaultResupplyPos = { x: zeroNode.x - 100, y: zeroNode.y };
      const fleetNode: DragNode = {
        id: "map_fleet",
        label: "编队",
        x: defaultFleetPos.x,
        y: defaultFleetPos.y,
        blockId: "fleet",
        settings: this.initNodeSettings("fleet"),
        locked: true
      };
      const resupplyNode: DragNode = {
        id: "map_resupply",
        label: "补给",
        x: defaultResupplyPos.x,
        y: defaultResupplyPos.y,
        blockId: "resupply",
        settings: this.initNodeSettings("resupply"),
        locked: true
      };
      return { fleetNode, resupplyNode };
    }
    const fleetNode: DragNode = {
      id: "map_fleet",
      label: "编队",
      x: best.fleet.x,
      y: best.fleet.y,
      blockId: "fleet",
      settings: this.initNodeSettings("fleet"),
      locked: true
    };
    const resupplyNode: DragNode = {
      id: "map_resupply",
      label: "补给",
      x: best.resupply.x,
      y: best.resupply.y,
      blockId: "resupply",
      settings: this.initNodeSettings("resupply"),
      locked: true
    };
    return { fleetNode, resupplyNode };
  }

  private initNodeSettings(blockId?: string, data?: MapPoint): Record<string, unknown> {
    const settings: Record<string, unknown> = {};
    if (blockId === "sortie" && data) {
      settings.detour = data.detour ?? false;
      settings.night = data.night ?? false;
      settings.battlePoint = "";
      settings.formation = ""; // 默认为空，显示"未设置"
      // 敌方阵容检测相关
      settings.enemyDetect = false;
      settings.enemyThreshold = "0";
      settings.enemyConditions = [];
      settings.enemyAction = "撤退";
      settings.enemyDetourFailAction = "退出游戏";
      // 迂回/返回条件相关（始终可用）
      settings.detourThreshold = "0";
      settings.detourConditions = [];
      settings.detourAction = "迂回";
      settings.detourFailAction = "退出游戏";
      // 其他设置
      settings.remoteSupport = false;
      settings.nightBattle = false;
      settings.returnPortAfterBattle = false;
    } else if (blockId === "fleet") {
      settings.fleetNo = "1";
    } else if (blockId === "resupply") {
      settings.autoResupply = true;
      settings.resupplyWhenEmpty = false;
    }
    return settings;
  }

  // 连线路径计算相关方法
  private calculateConnectionPath(
    source: { id: string; x: number; y: number; width: number; height: number; cx: number; cy: number },
    target: { id: string; x: number; y: number; width: number; height: number; cx: number; cy: number },
    allNodes: Array<{ id: string; x: number; y: number; width: number; height: number; cx: number; cy: number }>
  ): string {
    // 计算理想斜率（从源中心到目标中心）
    const dx = target.cx - source.cx;
    const dy = target.cy - source.cy;
    const idealSlope = dx !== 0 ? dy / dx : (dy > 0 ? Infinity : -Infinity);
    const idealSlopeSign = Math.sign(idealSlope);

    // 获取源节点的四个出口点
    const sourcePorts = this.getNodePorts(source);
    // 获取目标节点的四个入口点
    const targetPorts = this.getNodePorts(target);

    // 生成所有候选路径
    const candidates: Array<{
      path: string;
      slope: number;
      slopeDiff: number;
      segments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
    }> = [];

    for (const sourcePort of sourcePorts) {
      for (const targetPort of targetPorts) {
        // 尝试直接连线
        const directPath = this.tryDirectPath(sourcePort, targetPort, idealSlopeSign, allNodes, source.id, target.id);
        if (directPath) {
          candidates.push(directPath);
        }

        // 尝试折线路径
        const bentPaths = this.tryBentPaths(sourcePort, targetPort, idealSlopeSign, allNodes, source.id, target.id);
        candidates.push(...bentPaths);
      }
    }

    if (candidates.length === 0) {
      // 如果没有找到合适的路径，使用简单的直线路径
      const defaultPort = sourcePorts.find(p => p.dir === 'right') || sourcePorts[0];
      const defaultTarget = targetPorts.find(p => p.dir === 'left') || targetPorts[0];
      return `M ${defaultPort.x} ${defaultPort.y} L ${defaultTarget.x} ${defaultTarget.y}`;
    }

    // 选择斜率最接近理想斜率的路径
    candidates.sort((a, b) => a.slopeDiff - b.slopeDiff);
    return candidates[0].path;
  }

  private getNodePorts(node: { x: number; y: number; width: number; height: number; cx: number; cy: number }) {
    return [
      { dir: 'right' as const, x: node.x + node.width, y: node.cy },
      { dir: 'left' as const, x: node.x, y: node.cy },
      { dir: 'bottom' as const, x: node.cx, y: node.y + node.height },
      { dir: 'top' as const, x: node.cx, y: node.y }
    ];
  }

  private tryDirectPath(
    sourcePort: { dir: string; x: number; y: number },
    targetPort: { dir: string; x: number; y: number },
    idealSlopeSign: number,
    allNodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
    sourceId: string,
    targetId: string
  ): { path: string; slope: number; slopeDiff: number; segments: Array<{ x1: number; y1: number; x2: number; y2: number }> } | null {
    const dx = targetPort.x - sourcePort.x;
    const dy = targetPort.y - sourcePort.y;

    if (dx === 0 && dy === 0) return null;

    const slope = dx !== 0 ? dy / dx : (dy > 0 ? Infinity : -Infinity);
    const slopeSign = Math.sign(slope);

    // 检查斜率正负性是否一致
    if (idealSlopeSign !== 0 && slopeSign !== 0 && slopeSign !== idealSlopeSign) {
      return null;
    }

    // 检查路径是否被其他节点遮挡
    if (this.pathIntersectsNodes(sourcePort.x, sourcePort.y, targetPort.x, targetPort.y, allNodes, sourceId, targetId)) {
      return null;
    }

    const path = `M ${sourcePort.x} ${sourcePort.y} L ${targetPort.x} ${targetPort.y}`;
    const slopeDiff = Math.abs(slope - (isFinite(slope) ? slope : 0));

    return {
      path,
      slope,
      slopeDiff: Math.abs(slopeSign - idealSlopeSign) + slopeDiff * 0.001,
      segments: [{ x1: sourcePort.x, y1: sourcePort.y, x2: targetPort.x, y2: targetPort.y }]
    };
  }

  private tryBentPaths(
    sourcePort: { dir: string; x: number; y: number },
    targetPort: { dir: string; x: number; y: number },
    idealSlopeSign: number,
    allNodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
    sourceId: string,
    targetId: string
  ): Array<{ path: string; slope: number; slopeDiff: number; segments: Array<{ x1: number; y1: number; x2: number; y2: number }> }> {
    const results: Array<{ path: string; slope: number; slopeDiff: number; segments: Array<{ x1: number; y1: number; x2: number; y2: number }> }> = [];

    // 定义可能的折点位置
    const offsets = [40, 80, 120, 160, 200];

    for (const offset of offsets) {
      // 根据出口方向确定第一个折点的方向
      let midX: number, midY: number;

      if (sourcePort.dir === 'right') {
        midX = sourcePort.x + offset;
        midY = sourcePort.y;
      } else if (sourcePort.dir === 'left') {
        midX = sourcePort.x - offset;
        midY = sourcePort.y;
      } else if (sourcePort.dir === 'bottom') {
        midX = sourcePort.x;
        midY = sourcePort.y + offset;
      } else { // top
        midX = sourcePort.x;
        midY = sourcePort.y - offset;
      }

      // 创建两段折线
      const segments = [
        { x1: sourcePort.x, y1: sourcePort.y, x2: midX, y2: midY },
        { x1: midX, y1: midY, x2: targetPort.x, y2: targetPort.y }
      ];

      // 检查每段是否被遮挡
      let blocked = false;
      for (const seg of segments) {
        if (this.pathIntersectsNodes(seg.x1, seg.y1, seg.x2, seg.y2, allNodes, sourceId, targetId)) {
          blocked = true;
          break;
        }
      }

      if (!blocked) {
        // 计算整体斜率
        const dx = targetPort.x - sourcePort.x;
        const dy = targetPort.y - sourcePort.y;
        const slope = dx !== 0 ? dy / dx : (dy > 0 ? Infinity : -Infinity);
        const slopeSign = Math.sign(slope);

        // 只接受斜率正负性一致的路径
        if (idealSlopeSign === 0 || slopeSign === 0 || slopeSign === idealSlopeSign) {
          const path = `M ${sourcePort.x} ${sourcePort.y} L ${midX} ${midY} L ${targetPort.x} ${targetPort.y}`;
          results.push({
            path,
            slope,
            slopeDiff: Math.abs(slopeSign - idealSlopeSign) + Math.abs(slope) * 0.001 + offset * 0.0001,
            segments
          });
        }
      }

      // 尝试另一种折线方式（先转向再直线连接）
      let midX2: number, midY2: number;

      if (targetPort.dir === 'right') {
        midX2 = targetPort.x + offset;
        midY2 = targetPort.y;
      } else if (targetPort.dir === 'left') {
        midX2 = targetPort.x - offset;
        midY2 = targetPort.y;
      } else if (targetPort.dir === 'bottom') {
        midX2 = targetPort.x;
        midY2 = targetPort.y + offset;
      } else { // top
        midX2 = targetPort.x;
        midY2 = targetPort.y - offset;
      }

      // 三段折线
      const segments3 = [
        { x1: sourcePort.x, y1: sourcePort.y, x2: midX, y2: midY },
        { x1: midX, y1: midY, x2: midX2, y2: midY2 },
        { x1: midX2, y1: midY2, x2: targetPort.x, y2: targetPort.y }
      ];

      blocked = false;
      for (const seg of segments3) {
        if (this.pathIntersectsNodes(seg.x1, seg.y1, seg.x2, seg.y2, allNodes, sourceId, targetId)) {
          blocked = true;
          break;
        }
      }

      if (!blocked) {
        const dx = targetPort.x - sourcePort.x;
        const dy = targetPort.y - sourcePort.y;
        const slope = dx !== 0 ? dy / dx : (dy > 0 ? Infinity : -Infinity);
        const slopeSign = Math.sign(slope);

        if (idealSlopeSign === 0 || slopeSign === 0 || slopeSign === idealSlopeSign) {
          const path = `M ${sourcePort.x} ${sourcePort.y} L ${midX} ${midY} L ${midX2} ${midY2} L ${targetPort.x} ${targetPort.y}`;
          results.push({
            path,
            slope,
            slopeDiff: Math.abs(slopeSign - idealSlopeSign) + Math.abs(slope) * 0.001 + offset * 0.0002,
            segments: segments3
          });
        }
      }
    }

    return results;
  }

  private pathIntersectsNodes(
    x1: number, y1: number, x2: number, y2: number,
    allNodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
    sourceId: string,
    targetId: string
  ): boolean {
    const padding = 4; // 给节点边缘留一点空间

    for (const node of allNodes) {
      if (node.id === sourceId || node.id === targetId) continue;

      // 检查线段是否与节点矩形相交
      if (this.lineIntersectsRect(x1, y1, x2, y2,
        node.x - padding, node.y - padding,
        node.x + node.width + padding, node.y + node.height + padding)) {
        return true;
      }
    }

    return false;
  }

  private lineIntersectsRect(
    x1: number, y1: number, x2: number, y2: number,
    rx1: number, ry1: number, rx2: number, ry2: number
  ): boolean {
    // Cohen-Sutherland 算法的简化版本
    // 检查线段是否穿过矩形

    // 首先检查端点是否在矩形内
    if ((x1 > rx1 && x1 < rx2 && y1 > ry1 && y1 < ry2) ||
      (x2 > rx1 && x2 < rx2 && y2 > ry1 && y2 < ry2)) {
      return true;
    }

    // 检查线段是否与矩形的四条边相交
    const edges = [
      { x1: rx1, y1: ry1, x2: rx2, y2: ry1 }, // top
      { x1: rx1, y1: ry2, x2: rx2, y2: ry2 }, // bottom
      { x1: rx1, y1: ry1, x2: rx1, y2: ry2 }, // left
      { x1: rx2, y1: ry1, x2: rx2, y2: ry2 }  // right
    ];

    for (const edge of edges) {
      if (this.linesIntersect(x1, y1, x2, y2, edge.x1, edge.y1, edge.x2, edge.y2)) {
        return true;
      }
    }

    return false;
  }

  private linesIntersect(
    x1: number, y1: number, x2: number, y2: number,
    x3: number, y3: number, x4: number, y4: number
  ): boolean {
    // 使用参数方程求解交点
    const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(denom) < 0.0001) return false; // 平行线

    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
    const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  }

  private centerMap() {
    if (this.nodes.length === 0) return;
    const bounds = this.nodes.reduce(
      (acc, node) => {
        const size = this.getNodeSize(node.id);
        return {
          minX: Math.min(acc.minX, node.x),
          minY: Math.min(acc.minY, node.y),
          maxX: Math.max(acc.maxX, node.x + size.width),
          maxY: Math.max(acc.maxY, node.y + size.height)
        };
      },
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    );
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const rect = this.host.getBoundingClientRect();
    this.panX = rect.width / 2 - centerX * this.zoom;
    this.panY = rect.height / 2 - centerY * this.zoom;
    this.applyViewport();
  }

  private applyViewport() {
    const transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    this.nodesLayer.style.transform = transform;
    this.connectionsLayer.style.transform = transform;
  }

  private handleCanvasClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".demo-node")) return;
    if (this.activeNodeId) {
      // 清除之前选中节点的尺寸缓存，确保连线使用正确的基础尺寸
      this.measuredSizes.delete(this.activeNodeId);
      this.nodeSizes.delete(this.activeNodeId);
      this.activeNodeId = null;
      this.render();
    }
  };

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
  };

  private getNodeSize(nodeId: string) {
    const measured = this.measuredSizes.get(nodeId);
    const computed = this.nodeSizes.get(nodeId);
    if (nodeId !== this.activeNodeId && computed) return computed;
    if (measured && computed) return measured;
    return measured ?? computed ?? { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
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

  private getSettingsSchema(blockId?: string): SettingsField[] {
    // 补给任务块设置项
    if (blockId === "resupply") {
      return [
        { key: "autoResupply", label: "启用自动补给", type: "checkbox" },
        { key: "resupplyWhenEmpty", label: "补给为空时补给", type: "checkbox" }
      ];
    }
    switch (blockId) {
      case "sortie":
        // 战斗节点设置包含：
        // - 敌方阵容检测条件（复选框控制）
        // - 迂回/返回条件（始终显示）
        // - 阵型、夜战、远程支援、回港
        return [
          { key: "enemyDetect", label: "敌方阵容检测", type: "checkbox" },
          { key: "enemyThreshold", label: "触发条件数", type: "text", placeholder: "0" },
          { key: "enemyAction", label: "满足条件时", type: "select", options: ["撤退", "迂回"] },
          { key: "detourThreshold", label: "迂回条件数", type: "text", placeholder: "0" },
          { key: "detourAction", label: "满足条件时", type: "select", options: ["迂回", "继续"] },
          { key: "detourFailAction", label: "迂回失败时", type: "select", options: ["退出游戏", "继续战斗"] },
          { key: "formation", label: "战斗阵型", type: "select", options: ["未设置", "单纵", "复纵", "轮形", "梯形", "单横"] },
          { key: "nightBattle", label: "进入夜战", type: "checkbox" },
          { key: "remoteSupport", label: "开启远程支援", type: "checkbox" },
          { key: "returnPortAfterBattle", label: "作战完成后回港", type: "checkbox" }
        ];
      case "fleet":
        return [
          { key: "fleetNo", label: "编队", type: "select", options: ["1", "2", "3", "4"] }
        ];
      case "start":
      default:
        return [];
    }
  }

  private buildSettingsHtml(node: DragNode): string[] {
    const isDetour = node.settings?.detour === true;
    const schema = this.getSettingsSchema(node.blockId);
    if (schema.length === 0) return [];

    if (node.blockId === "sortie") {
      return this.buildSortieSettings(node, isDetour);
    }

    // 补给任务块特殊渲染
    if (node.blockId === "resupply") {
      const auto = node.settings?.autoResupply === true;
      const empty = node.settings?.resupplyWhenEmpty === true;
      // 启用自动补给复选框
      const autoHtml = `<label class="checkbox checkbox-align"><span>启用自动补给</span><input type="checkbox" data-field="autoResupply" ${auto ? "checked" : ""} /></label>`;
      // 补给为空时补给复选框，仅在未启用自动补给时显示
      const emptyHtml = !auto ? `<label class="checkbox checkbox-align"><span>补给为空时补给</span><input type="checkbox" data-field="resupplyWhenEmpty" ${empty ? "checked" : ""} /></label>` : "";
      return [autoHtml, emptyHtml].filter(Boolean);
    }

    // 编队任务块设置渲染
    if (node.blockId === "fleet") {
      const fleetNo = node.settings?.fleetNo || "1";
      // 第一行：编队选择
      const fleetSelect = `<label><span>选择编队</span><select data-field="fleetNo">
        <option value="1" ${fleetNo === "1" ? "selected" : ""}>1</option>
        <option value="2" ${fleetNo === "2" ? "selected" : ""}>2</option>
        <option value="3" ${fleetNo === "3" ? "selected" : ""}>3</option>
        <option value="4" ${fleetNo === "4" ? "selected" : ""}>4</option>
      </select></label>`;
      // 6行舰船与装备设置按钮
      const shipRows = [];
      for (let i = 0; i < 6; i++) {
        // 旗舰行数字用透明色占位，其他行显示数字
        const shipLabel = i === 0
          ? '<span style="display:inline-block;width:2em;text-align:right;">1</span>旗舰'
          : `<span style="display:inline-block;width:2em;text-align:right;">${i + 1}</span>舰船`;
        shipRows.push(`
          <div class="fleet-row" style="display:flex;align-items:center;gap:8px;">
            <span style="min-width:4.5em;">${shipLabel}</span>
            <button class="fleet-ship-btn" data-ship-index="${i}" type="button">设置舰船</button>
            <button class="fleet-equip-btn" data-ship-index="${i}" type="button">设置装备</button>
          </div>
        `);
      }
      return [fleetSelect, ...shipRows];
    }

    return schema.map(field => this.renderSettingField(node, field));
  }

  private renderSettingField(node: DragNode, field: SettingsField): string {
    const value = node.settings?.[field.key];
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
    const textValue = typeof value === "string" ? value : "";
    return `
      <label>
        <span>${field.label}</span>
        <input type="text" data-field="${field.key}" placeholder="${field.placeholder ?? ""}" value="${textValue}" />
      </label>
    `;
  }

  private buildSortieSettings(node: DragNode, isDetour: boolean): string[] {
    const enemyDetect = node.settings?.enemyDetect === true;
    const enemyThreshold = (node.settings?.enemyThreshold as string) ?? "0";
    const enemyConditions = this.getEnemyConditions(node);
    const enemyAction = (node.settings?.enemyAction as string) ?? "撤退";
    const enemyDetourFailAction = (node.settings?.enemyDetourFailAction as string) ?? "退出游戏";

    // 迂回条件相关设置（始终显示，但当启用敌方检测时简化显示）
    const detourThreshold = (node.settings?.detourThreshold as string) ?? "0";
    const detourConditions = this.getDetourConditions(node);
    const detourAction = (node.settings?.detourAction as string) ?? "迂回";
    const detourFailAction = (node.settings?.detourFailAction as string) ?? "退出游戏";

    const formation = node.settings?.formation as string | undefined;
    const remoteSupport = node.settings?.remoteSupport === true;
    const nightBattle = node.settings?.nightBattle === true;
    const returnPortAfterBattle = node.settings?.returnPortAfterBattle === true;

    // 阵型选项，默认为"未设置"
    const formationOptions = ["未设置", "单纵", "复纵", "轮形", "梯形", "单横"]
      .map((option) => `<option ${formation === option || (!formation && option === "未设置") ? "selected" : ""}>${option}</option>`)
      .join("");

    // 敌方阵容检测条件部分（勾选后显示）
    const enemySection = enemyDetect
      ? `
        <label>
          <span>触发条件数</span>
          <div class="enemy-threshold">
            <input type="number" min="0" step="1" data-field="enemyThreshold" value="${enemyThreshold}" />
            <button class="enemy-add" type="button">+</button>
          </div>
        </label>
        <div class="enemy-conditions">
          ${enemyConditions.map((cond, index) => this.renderEnemyCondition(cond, index)).join("")}
        </div>
        <label>
          <span>满足条件时</span>
          <select data-field="enemyAction">
            <option ${enemyAction === "撤退" ? "selected" : ""}>撤退</option>
            <option ${enemyAction === "迂回" ? "selected" : ""}>迂回</option>
          </select>
        </label>
        ${enemyAction === "迂回" ? `
          <label>
            <span>迂回失败时</span>
            <select data-field="enemyDetourFailAction">
              <option ${enemyDetourFailAction === "退出游戏" ? "selected" : ""}>退出游戏</option>
              <option ${enemyDetourFailAction === "继续战斗" ? "selected" : ""}>继续战斗</option>
            </select>
          </label>
        ` : ""}
      `
      : "";

    // 迂回条件设置（始终显示，但当启用敌方检测时不显示"满足条件时"）
    const detourSection = `
      <label>
        <span>迂回条件数</span>
        <div class="enemy-threshold">
          <input type="number" min="0" step="1" data-field="detourThreshold" value="${detourThreshold}" />
          <button class="enemy-add detour-add" type="button">+</button>
        </div>
      </label>
      <div class="detour-conditions">
        ${detourConditions.map((cond, index) => this.renderDetourCondition(cond, index)).join("")}
      </div>
      ${!enemyDetect ? `
        <label>
          <span>满足条件时</span>
          <select data-field="detourAction">
            <option ${detourAction === "迂回" ? "selected" : ""}>迂回</option>
            <option ${detourAction === "继续" ? "selected" : ""}>继续</option>
          </select>
        </label>
        ${detourAction === "迂回" ? `
          <label>
            <span>迂回失败时</span>
            <select data-field="detourFailAction">
              <option ${detourFailAction === "退出游戏" ? "selected" : ""}>退出游戏</option>
              <option ${detourFailAction === "继续战斗" ? "selected" : ""}>继续战斗</option>
            </select>
          </label>
        ` : ""}
      ` : ""}
    `;

    return [
      // 敌方阵容检测复选框
      `<label class="checkbox"><span>敌方阵容检测</span><input type="checkbox" data-field="enemyDetect" ${enemyDetect ? "checked" : ""} /></label>`,
      // 敌方检测条件（勾选后显示）
      enemySection,
      // 迂回条件（始终显示）
      detourSection,
      // 其他设置
      `<label><span>战斗阵型</span><select data-field="formation">${formationOptions}</select></label>`,
      `<label class="checkbox checkbox-align"><span>进入夜战</span><input type="checkbox" data-field="nightBattle" ${nightBattle ? "checked" : ""} /></label>`,
      `<label class="checkbox checkbox-align"><span>开启远程支援</span><input type="checkbox" data-field="remoteSupport" ${remoteSupport ? "checked" : ""} /></label>`,
      `<label class="checkbox checkbox-align"><span>作战完成后回港</span><input type="checkbox" data-field="returnPortAfterBattle" ${returnPortAfterBattle ? "checked" : ""} /></label>`
    ].filter(Boolean);
  }

  private getEnemyConditions(node: DragNode) {
    const raw = node.settings?.enemyConditions;
    if (Array.isArray(raw)) {
      return raw as Array<{ metric: string; shipType: string; operator: string; value: string }>;
    }
    return [];
  }

  private getDetourConditions(node: DragNode) {
    const raw = node.settings?.detourConditions;
    if (Array.isArray(raw)) {
      return raw as Array<{ metric: string; shipType: string; operator: string; value: string }>;
    }
    return [];
  }

  private renderEnemyCondition(cond: { metric: string; shipType: string; operator: string; value: string }, index: number) {
    const metricOptions = ["船型", "总等级", "船数", "旗舰等级", "旗舰类型", "旗舰航速", "最低航速", "最高航速", "平均航速", "总幸运"];
    const shipTypeOptions = ["所有", "航母", "轻母", "装母", "战列", "航战", "战巡", "重巡", "航巡", "雷巡", "轻巡", "重炮", "驱逐", "导潜", "潜艇", "炮潜", "补给", "导驱", "防驱", "导巡", "防巡", "大巡", "导战", "其他"];
    const operatorList = [">=", "<="];

    const metricSelect = metricOptions.map((option) => `<option ${cond.metric === option ? "selected" : ""}>${option}</option>`).join("");
    const shipOptions = shipTypeOptions.map((option) => `<option ${cond.shipType === option ? "selected" : ""}>${option}</option>`).join("");
    const operatorOptions = operatorList.map((option) => `<option ${cond.operator === option ? "selected" : ""}>${option}</option>`).join("");

    const isSimple = cond.metric === "旗舰类型";
    const hideShipType = ["旗舰等级", "总等级", "旗舰航速", "最高航速", "最低航速", "平均航速"].includes(cond.metric);
    const allowDecimal = ["旗舰航速", "最高航速", "最低航速", "平均航速"].includes(cond.metric);
    let minValue = "1";
    let maxValue = "";
    if (cond.metric === "总等级") maxValue = "660";
    else if (cond.metric === "船数") { minValue = "0"; maxValue = "6"; }
    else if (cond.metric === "旗舰等级") maxValue = "110";
    const stepValue = allowDecimal ? "0.1" : "1";

    return `
      <div class="condition-row${isSimple ? " is-simple" : ""}" data-index="${index}">
        <select data-cond-index="${index}" data-cond-key="metric">${metricSelect}</select>
        ${hideShipType ? "" : `<select data-cond-index="${index}" data-cond-key="shipType">${shipOptions}</select>`}
        ${isSimple ? "" : `<select data-cond-index="${index}" data-cond-key="operator">${operatorOptions}</select>`}
        ${isSimple ? "" : `<input type="number" min="${minValue}" ${maxValue ? `max="${maxValue}"` : ""} step="${stepValue}" data-cond-index="${index}" data-cond-key="value" value="${cond.value}" />`}
        <button class="cond-remove" type="button" data-cond-index="${index}">×</button>
      </div>
    `;
  }

  private renderDetourCondition(cond: { metric: string; shipType: string; operator: string; value: string }, index: number) {
    const metricOptions = ["船型", "总等级", "船数", "旗舰等级", "旗舰类型", "旗舰航速", "最低航速", "最高航速", "平均航速", "总幸运"];
    const shipTypeOptions = ["所有", "航母", "轻母", "装母", "战列", "航战", "战巡", "重巡", "航巡", "雷巡", "轻巡", "重炮", "驱逐", "导潜", "潜艇", "炮潜", "补给", "导驱", "防驱", "导巡", "防巡", "大巡", "导战", "其他"];
    const operatorList = [">=", "<="];

    const metricSelect = metricOptions.map((option) => `<option ${cond.metric === option ? "selected" : ""}>${option}</option>`).join("");
    const shipOptions = shipTypeOptions.map((option) => `<option ${cond.shipType === option ? "selected" : ""}>${option}</option>`).join("");
    const operatorOptions = operatorList.map((option) => `<option ${cond.operator === option ? "selected" : ""}>${option}</option>`).join("");

    const isSimple = cond.metric === "旗舰类型";
    const hideShipType = ["旗舰等级", "总等级", "旗舰航速", "最高航速", "最低航速", "平均航速"].includes(cond.metric);
    const allowDecimal = ["旗舰航速", "最高航速", "最低航速", "平均航速"].includes(cond.metric);
    let minValue = "1";
    let maxValue = "";
    if (cond.metric === "总等级") maxValue = "660";
    else if (cond.metric === "船数") { minValue = "0"; maxValue = "6"; }
    else if (cond.metric === "旗舰等级") maxValue = "110";
    const stepValue = allowDecimal ? "0.1" : "1";

    return `
      <div class="condition-row${isSimple ? " is-simple" : ""}" data-index="${index}">
        <select data-detour-index="${index}" data-detour-key="metric">${metricSelect}</select>
        ${hideShipType ? "" : `<select data-detour-index="${index}" data-detour-key="shipType">${shipOptions}</select>`}
        ${isSimple ? "" : `<select data-detour-index="${index}" data-detour-key="operator">${operatorOptions}</select>`}
        ${isSimple ? "" : `<input type="number" min="${minValue}" ${maxValue ? `max="${maxValue}"` : ""} step="${stepValue}" data-detour-index="${index}" data-detour-key="value" value="${cond.value}" />`}
        <button class="detour-cond-remove" type="button" data-detour-index="${index}">×</button>
      </div>
    `;
  }

  private bindEnemyConditionControls(container: HTMLElement, node: DragNode) {
    // 敌方阵容检测条件绑定
    const addButton = container.querySelector<HTMLButtonElement>(".enemy-add");
    addButton?.addEventListener("click", () => {
      const conditions = this.getEnemyConditions(node);
      conditions.push({ metric: "船数", shipType: "驱逐", operator: ">=", value: "1" });
      node.settings!.enemyConditions = conditions;
      this.persistNodeSettings(node);
      this.render();
    });

    container.querySelectorAll<HTMLButtonElement>(".cond-remove").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.condIndex);
        const conditions = this.getEnemyConditions(node).filter((_, idx) => idx !== index);
        node.settings!.enemyConditions = conditions;
        this.persistNodeSettings(node);
        this.render();
      });
    });

    container.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-cond-index]").forEach((input) => {
      input.addEventListener("change", () => {
        const index = Number(input.dataset.condIndex);
        const key = input.dataset.condKey as "metric" | "shipType" | "operator" | "value";
        const conditions = this.getEnemyConditions(node);
        if (!conditions[index]) return;
        conditions[index] = { ...conditions[index], [key]: input.value };
        node.settings!.enemyConditions = conditions;
        this.persistNodeSettings(node);
        this.render();
      });
    });

    // 迂回条件绑定
    const detourAddButton = container.querySelector<HTMLButtonElement>(".detour-add");
    detourAddButton?.addEventListener("click", () => {
      const conditions = this.getDetourConditions(node);
      conditions.push({ metric: "船数", shipType: "驱逐", operator: ">=", value: "1" });
      node.settings!.detourConditions = conditions;
      this.persistNodeSettings(node);
      this.render();
    });

    container.querySelectorAll<HTMLButtonElement>(".detour-cond-remove").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.detourIndex);
        const conditions = this.getDetourConditions(node).filter((_, idx) => idx !== index);
        node.settings!.detourConditions = conditions;
        this.persistNodeSettings(node);
        this.render();
      });
    });

    container.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-detour-index]").forEach((input) => {
      input.addEventListener("change", () => {
        const index = Number(input.dataset.detourIndex);
        const key = input.dataset.detourKey as "metric" | "shipType" | "operator" | "value";
        const conditions = this.getDetourConditions(node);
        if (!conditions[index]) return;
        conditions[index] = { ...conditions[index], [key]: input.value };
        node.settings!.detourConditions = conditions;
        this.persistNodeSettings(node);
        this.render();
      });
    });
  }

  private persistNodeSettings(node: DragNode) {
    if (this.persistCallback && node.mapKey) {
      this.persistCallback(node.mapKey, JSON.parse(JSON.stringify(node.settings ?? {})));
    }
  }

  private updateBreadcrumb() {
    this.breadcrumb.classList.remove("is-hidden");
    this.breadcrumb.innerHTML = `
      <button data-level="-1">主流程</button>
      <span>/</span>
      <button data-level="0" class="is-active">${this.stageName} 地图</button>
    `;
    this.breadcrumb.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.addEventListener("click", () => {
        const level = Number(button.dataset.level);
        if (level === -1) {
          // 新逻辑：直接检测当前激活tab
          const activeTab = document.querySelector('.tabs .tab.is-active');
          const tabType = activeTab?.getAttribute('data-tab');
          const configPanel = document.querySelector('[data-panel="config"]');
          const mapPanel = document.querySelector('[data-panel="map"]');
          const startPanel = document.querySelector('[data-panel="start"]');
          if (tabType === 'start') {
            // 启动页来源
            if (this.host.parentElement) this.host.parentElement.classList.add('is-hidden');
            if (startPanel) startPanel.classList.remove('is-hidden');
            if (configPanel) configPanel.classList.add('is-hidden');
            document.querySelectorAll('.tabs .tab').forEach(tab => tab.classList.toggle('is-active', tab.getAttribute('data-tab') === 'start'));
            const runCanvas = (window as any).runCanvas;
            if (runCanvas && typeof runCanvas.refresh === 'function') runCanvas.refresh();
            // 居中进入关卡节点
            if (runCanvas && typeof runCanvas.centerOnNode === 'function') {
              const nodeId = runCanvas.lastEnterStageNodeId || runCanvas.activeNodeId;
              // alert(nodeId);
              if (nodeId) {
                runCanvas.centerOnNode(nodeId);
                runCanvas.lastEnterStageNodeId = null;
              }
            }
          } else {
            // 配置页来源
            // alert('当前地图来源：配置界面');
            if (configPanel) configPanel.classList.remove('is-hidden');
            if(mapPanel)mapPanel.classList.add('is-hidden');     
            // if (this.host.parentElement) this.host.parentElement.classList.add('is-hidden');
            const flowCanvas = configPanel?.querySelector('.flow-canvas');
            if (flowCanvas) flowCanvas.classList.remove('is-hidden');
            // 居中选中节点
            const configCanvas = (window as any).configCanvas;
            // alert('尝试居中选中节点，当前configCanvas：' + (configCanvas ? '存在' : '不存在'));
            if (configCanvas && typeof configCanvas.centerOnNode === 'function') {
              const nodeId = configCanvas.lastEnterStageNodeId || configCanvas.activeNodeId;
              // alert(nodeId);
              if (nodeId) {
                configCanvas.centerOnNode(nodeId);
                configCanvas.lastEnterStageNodeId = null;
              }
            }
          }
        }
      });
    });
  }

  private render() {
    console.log('[MapCanvas] render called');
    this.nodesLayer.innerHTML = "";
    let maxX = 0;
    let maxY = 0;

    this.nodes.forEach((node) => {
      let size = { width: this.options.nodeWidth, height: this.options.nodeHeight, labelWidth: 64 };
      try {
        const schema = this.getSettingsSchema(node.blockId);
        if (!node.settings) {
          node.settings = this.initNodeSettings(node.blockId, this.mapData?.[node.mapKey ?? ""]);
        }
        const settings = this.buildSettingsHtml(node);
        const hasSettings = settings.length > 0;
        size = this.calcNodeSize(schema, this.activeNodeId === node.id && hasSettings);

        const el = document.createElement("div");
        el.className = "demo-node";
        // 基础类型样式
        if (node.blockId === "sortie") el.classList.add("is-sortie");
        if (node.blockId === "fleet") el.classList.add("is-fleet");
        if (node.blockId === "resupply") el.classList.add("is-resupply");
        if (node.blockId === "start") el.classList.add("is-start");

        // 地图节点特殊类型样式
        const mapPointData = this.mapData?.[node.mapKey ?? ""];
        const mapType = mapPointData?.type;
        const isDetour = node.settings?.detour === true;
        const isNight = node.settings?.night === true;

        // 根据地图点类型添加样式
        if (mapType === "Start") el.classList.add("is-map-start");
        if (mapType === "Boss") el.classList.add("is-map-boss");
        if (mapType === "Resource") el.classList.add("is-map-resource");
        if (mapType === "Normal") el.classList.add("is-map-normal");

        // 迂回点和夜战点特殊样式
        if (isDetour) el.classList.add("is-detour");
        if (isNight) el.classList.add("is-night");

        if (this.activeNodeId === node.id) el.classList.add("is-selected");
        el.dataset.nodeId = node.id;

        const isSelected = this.activeNodeId === node.id;
        const scale = isSelected && hasSettings ? 1.08 : 1;
        el.style.transform = `translate(${node.x}px, ${node.y}px) scale(${scale})`;
        el.style.zIndex = isSelected ? "3" : "1";

        const baseWidth = node.blockId === "sortie" ? 96 : node.blockId === "fleet" || node.blockId === "resupply" ? 110 : this.options.nodeWidth;
        el.style.width = isSelected && hasSettings ? "auto" : `${baseWidth}px`;
        el.style.height = isSelected && hasSettings ? "auto" : `${this.options.nodeHeight}px`;
        el.style.minWidth = `${baseWidth}px`;
        el.style.minHeight = `${this.options.nodeHeight}px`;
        el.style.alignItems = isSelected && hasSettings ? "flex-start" : "center";
        el.style.justifyContent = isSelected && hasSettings ? "flex-start" : "center";
        el.style.setProperty("--node-label-width", `${size.labelWidth}px`);

        // 地图节点不允许拖拽，位置锁定
        el.draggable = false;

        // 构建类型标识（使用SVG图标）
        let typeBadge = "";
        if (mapType === "Boss") {
          // BOSS - 皇冠图标
          typeBadge = `<span class="type-badge is-boss" title="BOSS"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 6l2 2 2-2 2 2 2-2 2 2 2-2v6H2V6zm6-3a1 1 0 110 2 1 1 0 010-2z"/></svg></span>`;
        } else if (mapType === "Resource") {
          // 资源 - 补给箱图标
          typeBadge = `<span class="type-badge is-resource" title="资源点"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 4h12v9H2V4zm1 1v7h10V5H3zm2-2h6v1H5V3z"/><path d="M5 7h2v3H5V7zm4 0h2v3H9V7z"/></svg></span>`;
        } else if (isDetour) {
          // 迂回 - 弯曲箭头图标
          typeBadge = `<span class="type-badge is-detour" title="迂回点"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 4h6a2 2 0 012 2v2h-2V6a1 1 0 00-1-1H6v2L3 5l3-2v1zm8 8H6a2 2 0 01-2-2V8h2v2a1 1 0 001 1h3V9l3 2-3 2v-1z"/></svg></span>`;
        } else if (isNight) {
          // 夜战 - 月亮图标
          typeBadge = `<span class="type-badge is-night" title="夜战点"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M10 2a6 6 0 100 12 5 5 0 010-12zm-1.5 0a6 6 0 00-3 11 7 7 0 113-11z"/></svg></span>`;
        }

        el.innerHTML = `
        <span class="node-label">${node.label}${typeBadge}</span>
        <span class="node-sub">${this.getNodeSummary(node)}</span>
        ${isSelected && hasSettings ? `<div class="node-settings">${settings.join("")}</div>` : ""}
      `;
        // 编队弹窗逻辑
        if (node.blockId === "fleet" && isSelected) {
          const settingsDiv = el.querySelector(".node-settings");
          if (settingsDiv) {
            settingsDiv.addEventListener("click", (event) => {
              const target = event.target as HTMLElement;
              if (target.classList.contains("fleet-ship-btn")) {
                const idx = Number(target.dataset.shipIndex);
                showFleetDialog(`舰船设置`, `设置${idx === 0 ? "旗舰" : `舰船${idx + 1}`}的详细属性。`);
                event.stopPropagation();
              } else if (target.classList.contains("fleet-equip-btn")) {
                const idx = Number(target.dataset.shipIndex);
                showEquipDialog(`装备设置`, `配置第${idx === 0 ? "旗舰" : `舰船${idx + 1}`}的装备。`);
                event.stopPropagation();
              }
            });
          }
        }
        // 弹窗实现
        function showFleetDialog(title: string, content: string) {
          let dialog = document.querySelector(".fleet-dialog") as HTMLDivElement | null;
          // 舰船设置弹窗内容恢复为原表单结构
          const filterContent = `
          <form class="fleet-ship-form" style="display:flex;flex-direction:column;gap:4px;">
            <div style="margin-bottom:8px;"><label class="checkbox"><input type="checkbox" name="shipFilterEnable" /> 船型过滤</label></div>
            <div class="ship-filter-section" style="display:none;margin-bottom:8px;">
              <label>允许舰船：<input type="text" class="ship-allow-input field" placeholder="输入名称筛选" /></label>
              <select class="ship-allow-select field" multiple size="4" style="margin-bottom:4px;color:#222;"></select>
              <label>禁止舰船：<input type="text" class="ship-deny-input field" placeholder="输入名称筛选" /></label>
              <select class="ship-deny-select field" multiple size="4" style="color:#222;"></select>
            </div>
            <div style="margin-bottom:8px;"><label class="checkbox"><input type="checkbox" name="typeFilterEnable" /> 类型过滤</label></div>
            <div class="type-filter-section" style="display:none;margin-bottom:8px;">
                <div style="margin-bottom:2px;">
                  <label style="display:block;">允许类型：</label>
                  <div class="type-allow-tagselect"></div>
                </div>
                <div>
                  <label style="display:block;">禁止类型：</label>
                  <select class="type-deny-select field" multiple size="3" style="color:#222;"><option>全部</option><option>航母</option><option>轻母</option><option>装母</option><option>战列</option><option>航战</option><option>战巡</option><option>重巡</option><option>航巡</option><option>雷巡</option><option>轻巡</option><option>重炮</option><option>驱逐</option><option>导潜</option><option>潜艇</option><option>炮潜</option><option>补给</option><option>导驱</option><option>防驱</option><option>导巡</option><option>防巡</option><option>大巡</option><option>导战</option><option>其他</option></select>
                </div>
            </div>
            <div style="margin-bottom:8px;"><label class="checkbox"><input type="checkbox" name="nationFilterEnable" /> 国家过滤</label></div>
            <div class="nation-filter-section" style="display:none;margin-bottom:8px;">
              <label>允许国家：
                <select class="nation-allow-select field" multiple size="2" style="margin-bottom:4px;color:#222;">
                  <option>所有</option><option>C国</option><option>E国</option><option>F国</option><option>G国</option><option>I国</option><option>J国</option><option>S国</option><option>U国</option><option>其他</option>
                </select>
              </label>
              <label>禁止国家：
                <select class="nation-deny-select field" multiple size="2" style="color:#222;">
                  <option>所有</option><option>C国</option><option>E国</option><option>F国</option><option>G国</option><option>I国</option><option>J国</option><option>S国</option><option>U国</option><option>其他</option>
                </select>
              </label>
            </div>
            <div style="margin-bottom:8px;"><label class="checkbox"><input type="checkbox" name="levelFilterEnable" /> 等级过滤</label></div>
            <div class="level-filter-section" style="display:none;margin-bottom:8px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <label>等级范围：</label>
                <input type="number" min="1" max="110" value="1" class="field" style="width:60px;" />
                <span>~</span>
                <input type="number" min="1" max="110" value="110" class="field" style="width:60px;" />
              </div>
            </div>
            <div style="margin-bottom:8px;"><label class="checkbox"><input type="checkbox" name="hpFilterEnable" /> 血量过滤</label></div>
            <div class="hp-filter-section" style="display:none;margin-bottom:8px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <label>血量范围：</label>
                <input type="number" min="0" max="100" value="0" class="field" style="width:60px;" />
                <span>% ~</span>
                <input type="number" min="0" max="100" value="100" class="field" style="width:60px;" />
                <span>%</span>
              </div>
            </div>
            <div style="margin-bottom:8px;"><label class="checkbox"><input type="checkbox" name="lockFilterEnable" /> 锁定过滤</label></div>
            <div class="lock-filter-section" style="display:none;margin-bottom:8px;"></div>
          </form>
        `;
          if (!dialog) {
            dialog = document.createElement("div");
            dialog.className = "fleet-dialog";
            dialog.style.position = "fixed";
            dialog.style.left = "50%";
            dialog.style.top = "50%";
            dialog.style.transform = "translate(-50%, -50%)";
            dialog.style.zIndex = "9999";
            dialog.style.background = "#fff";
            dialog.style.border = "1px solid var(--border, #888)";
            dialog.style.boxShadow = "0 4px 24px rgba(0,0,0,0.18)";
            dialog.style.padding = "28px 36px";
            dialog.style.minWidth = "540px";
            dialog.style.borderRadius = "14px";
            dialog.style.maxWidth = "90vw";
            dialog.innerHTML = `
            <div class="fleet-dialog-title" style="font-weight:bold;font-size:20px;margin-bottom:16px;letter-spacing:1px;">${title}</div>
            <div class="fleet-dialog-content" style="margin-bottom:24px;max-height:60vh;overflow:auto;">${filterContent}</div>
            <button class="fleet-dialog-close" style="padding:8px 28px;border-radius:8px;background:var(--accent,#3b82f6);color:#fff;border:none;font-size:15px;cursor:pointer;">关闭</button>
          `;
            document.body.appendChild(dialog);
            dialog.querySelector(".fleet-dialog-close")?.addEventListener("click", () => {
              dialog?.remove();
            });
          } else {
            dialog.querySelector(".fleet-dialog-title")!.textContent = title;
            dialog.querySelector(".fleet-dialog-content")!.innerHTML = filterContent;
            dialog.style.display = "block";
          }
          // 交互：勾选后显示对应设置
          const form = dialog.querySelector(".fleet-ship-form");
          if (form) {
            // 用于跟踪每个下拉框的展开状态（key 为 root 元素的唯一标识）
            const dropdownOpenState = new Map<string, boolean>();
            const outsideClickHandlers = new Map<string, (e: MouseEvent) => void>();
            const dropdownScrollPositions = new Map<string, number>();
            let tagSelectIdCounter = 0;
            function getTagSelectId(): string {
              return `tagselect-${++tagSelectIdCounter}`;
            }
            // 通用tag-select组件，支持多行自适应、清除按钮、全选、复用
            function renderTagSelectBox(params: {
              root: HTMLElement;
              options: string[];
              selected: string[];
              onChange: (arr: string[]) => void;
              placeholder?: string;
              minWidth?: number;
              exclude?: string[]; // 互斥项
              instanceId?: string; // 实例ID，用于跟踪展开状态
            }) {
              // 固定宽度，所有标签框统一
              const FIXED_WIDTH = 260;
              const { root, options, selected, onChange, placeholder = "请选择", minWidth = FIXED_WIDTH, exclude = [], instanceId } = params;

              // 获取或创建实例ID
              const id = instanceId || (root as any)._tagSelectId || getTagSelectId();
              (root as any)._tagSelectId = id;

              // 在清空 root 之前，保存现有下拉框的滚动位置
              const existingDropdown = root.querySelector('.tagselect-dropdown') as HTMLElement | null;
              if (existingDropdown) {
                dropdownScrollPositions.set(id, existingDropdown.scrollTop);
              }

              root.innerHTML = '';
              root.style.position = 'relative';
              root.style.minWidth = minWidth + 'px';

              // 标签区容器（顶部显示已选项）
              const tagContainer = document.createElement('div');
              tagContainer.className = 'tagselect-tag-container';
              tagContainer.style.display = 'flex';
              tagContainer.style.flexWrap = 'wrap';
              tagContainer.style.gap = '4px';
              tagContainer.style.minHeight = '24px';
              tagContainer.style.marginBottom = '4px';
              tagContainer.style.padding = '4px';
              tagContainer.style.background = '#f8fafc';
              tagContainer.style.borderRadius = '4px';
              tagContainer.style.border = '1px dashed #cbd5e1';

              // 渲染已选标签
              if (selected.length === 0) {
                const ph = document.createElement('span');
                ph.style.color = '#94a3b8';
                ph.style.fontSize = '12px';
                ph.textContent = placeholder;
                tagContainer.appendChild(ph);
              } else {
                selected.forEach((type: string) => {
                  const tag = document.createElement('span');
                  tag.className = 'tagselect-tag';
                  tag.style.background = '#3b82f6';
                  tag.style.color = '#fff';
                  tag.style.borderRadius = '4px';
                  tag.style.padding = '2px 6px 2px 8px';
                  tag.style.display = 'inline-flex';
                  tag.style.alignItems = 'center';
                  tag.style.fontSize = '12px';
                  tag.style.gap = '4px';
                  tag.textContent = type;
                  const close = document.createElement('span');
                  close.className = 'tagselect-close';
                  close.textContent = '×';
                  close.style.cursor = 'pointer';
                  close.style.fontWeight = 'bold';
                  close.style.fontSize = '14px';
                  close.style.lineHeight = '1';
                  close.onmouseenter = () => { close.style.color = '#fecaca'; };
                  close.onmouseleave = () => { close.style.color = '#fff'; };
                  close.onclick = (ev: MouseEvent) => {
                    ev.stopPropagation();
                    // 标记下拉为展开状态
                    dropdownOpenState.set(id, true);
                    // 保存当前下拉框的滚动位置（通过 DOM 查询获取）
                    const existingDrop = root.querySelector('.tagselect-dropdown') as HTMLElement | null;
                    if (existingDrop) {
                      dropdownScrollPositions.set(id, existingDrop.scrollTop);
                    }
                    onChange(selected.filter((t: string) => t !== type));
                  };
                  tag.appendChild(close);
                  tagContainer.appendChild(tag);
                });
              }
              root.appendChild(tagContainer);

              // 行内容器，下拉触发区+清除按钮同行
              const row = document.createElement('div');
              row.style.display = 'flex';
              row.style.alignItems = 'center';
              row.style.gap = '8px';

              // 下拉触发区
              const input = document.createElement('div');
              input.className = 'tagselect-input';
              input.tabIndex = 0;
              input.style.display = 'flex';
              input.style.alignItems = 'center';
              input.style.justifyContent = 'space-between';
              input.style.minHeight = '28px';
              input.style.border = '1px solid #bbb';
              input.style.borderRadius = '4px';
              input.style.background = '#fff';
              input.style.cursor = 'pointer';
              input.style.padding = '4px 8px';
              input.style.width = FIXED_WIDTH + 'px';
              input.innerHTML = `<span style="color:#64748b;font-size:12px;">点击选择...</span><span style="color:#64748b;">▼</span>`;

              // 清除按钮
              const clearBtn = document.createElement('button');
              clearBtn.type = 'button';
              clearBtn.textContent = '清除';
              clearBtn.style.fontSize = '12px';
              clearBtn.style.border = '1px solid #e2e8f0';
              clearBtn.style.background = '#fff';
              clearBtn.style.borderRadius = '4px';
              clearBtn.style.cursor = 'pointer';
              clearBtn.style.padding = '4px 10px';
              clearBtn.style.color = '#64748b';
              clearBtn.onmouseenter = () => { clearBtn.style.background = '#f1f5f9'; };
              clearBtn.onmouseleave = () => { clearBtn.style.background = '#fff'; };
              clearBtn.onclick = (e: MouseEvent) => {
                e.stopPropagation();
                // 标记下拉为展开状态
                dropdownOpenState.set(id, true);
                // 保存当前下拉框的滚动位置（通过 DOM 查询获取）
                const existingDrop = root.querySelector('.tagselect-dropdown') as HTMLElement | null;
                if (existingDrop) {
                  dropdownScrollPositions.set(id, existingDrop.scrollTop);
                }
                onChange([]);
              };
              row.appendChild(input);
              row.appendChild(clearBtn);
              root.appendChild(row);

              // 下拉区
              const dropdown = document.createElement('div');
              dropdown.className = 'tagselect-dropdown';
              dropdown.style.position = 'absolute';
              dropdown.style.background = '#fff';
              dropdown.style.border = '1px solid #bbb';
              dropdown.style.borderRadius = '4px';
              dropdown.style.boxShadow = '0 4px 12px rgba(0,0,0,0.15)';
              dropdown.style.marginTop = '2px';
              dropdown.style.zIndex = '10000';
              dropdown.style.minWidth = minWidth + 'px';
              dropdown.style.maxHeight = '200px';
              dropdown.style.overflowY = 'auto';

              // 检查之前是否处于展开状态
              const wasOpen = dropdownOpenState.get(id) || false;
              dropdown.style.display = wasOpen ? 'block' : 'none';
              if (wasOpen) {
                input.querySelector('span:last-child')!.textContent = '▲';
              }

              // 全选选项
              const isAllSelected = selected.length === options.filter((t: string) => t !== '全部' && !exclude.includes(t)).length;
              const allOpt = document.createElement('div');
              allOpt.className = 'tagselect-option';
              allOpt.style.display = 'flex';
              allOpt.style.alignItems = 'center';
              allOpt.style.justifyContent = 'space-between';
              allOpt.style.padding = '6px 12px';
              allOpt.style.cursor = 'pointer';
              allOpt.style.borderBottom = '1px solid #e2e8f0';
              allOpt.innerHTML = `<span style="font-weight:600;">全部</span>${isAllSelected ? '<span style="color:#3b82f6;font-weight:bold;">✓</span>' : ''}`;
              if (isAllSelected) allOpt.style.background = '#dbeafe';
              allOpt.onmouseenter = () => { if (!isAllSelected) allOpt.style.background = '#f1f5f9'; };
              allOpt.onmouseleave = () => { allOpt.style.background = isAllSelected ? '#dbeafe' : ''; };
              allOpt.onclick = () => {
                // 标记下拉为展开状态
                dropdownOpenState.set(id, true);
                // 保存当前滚动位置
                dropdownScrollPositions.set(id, dropdown.scrollTop);
                if (isAllSelected) {
                  onChange([]);
                } else {
                  onChange(options.filter((t: string) => t !== '全部' && !exclude.includes(t)));
                }
              };
              dropdown.appendChild(allOpt);

              // 其他选项
              options.forEach((type: string) => {
                if (type === '全部') return;
                if (exclude.includes(type)) return; // 互斥：对方已选项不显示

                const isSelected = selected.includes(type);
                const opt = document.createElement('div');
                opt.className = 'tagselect-option';
                opt.style.display = 'flex';
                opt.style.alignItems = 'center';
                opt.style.justifyContent = 'space-between';
                opt.style.padding = '6px 12px';
                opt.style.cursor = 'pointer';
                opt.style.transition = 'background 0.15s';
                opt.innerHTML = `<span>${type}</span>${isSelected ? '<span style="color:#3b82f6;font-weight:bold;">✓</span>' : ''}`;
                if (isSelected) opt.style.background = '#dbeafe';
                opt.onmouseenter = () => { if (!isSelected) opt.style.background = '#f8fafc'; };
                opt.onmouseleave = () => { opt.style.background = isSelected ? '#dbeafe' : ''; };
                opt.onclick = (e: MouseEvent) => {
                  e.stopPropagation();
                  // 标记下拉为展开状态，以便重新渲染后保持展开
                  dropdownOpenState.set(id, true);
                  // 保存当前滚动位置
                  dropdownScrollPositions.set(id, dropdown.scrollTop);
                  if (isSelected) {
                    onChange(selected.filter((t: string) => t !== type));
                  } else {
                    onChange([...selected, type]);
                  }
                };
                dropdown.appendChild(opt);
              });

              root.appendChild(dropdown);

              // 恢复之前保存的滚动位置
              const savedScrollTop = dropdownScrollPositions.get(id);
              if (savedScrollTop !== undefined && wasOpen) {
                dropdown.scrollTop = savedScrollTop;
              }

              // 控制下拉显示/隐藏
              function showDropdown() {
                dropdownOpenState.set(id, true);
                dropdown.style.display = 'block';
                input.querySelector('span:last-child')!.textContent = '▲';
              }
              function hideDropdown() {
                dropdownOpenState.set(id, false);
                dropdown.style.display = 'none';
                input.querySelector('span:last-child')!.textContent = '▼';
              }
              function toggleDropdown() {
                if (dropdownOpenState.get(id)) {
                  hideDropdown();
                } else {
                  showDropdown();
                }
              }

              // 点击下拉触发区切换下拉
              input.onclick = (e: MouseEvent) => {
                e.stopPropagation();
                toggleDropdown();
              };

              // 点击下拉区内部不收起
              dropdown.onmousedown = (e: MouseEvent) => {
                e.preventDefault();
              };

              // 点击外部区域收起下拉（使用 Map 跟踪监听器以避免重复添加）
              const handleOutsideClick = (e: MouseEvent) => {
                if (!root.contains(e.target as Node)) {
                  hideDropdown();
                }
              };
              // 移除旧的监听器（如果存在）
              const oldHandler = outsideClickHandlers.get(id);
              if (oldHandler) {
                document.removeEventListener('click', oldHandler);
              }
              // 保存新的监听器引用
              outsideClickHandlers.set(id, handleOutsideClick);
              document.addEventListener('click', handleOutsideClick);

              // 键盘支持
              input.onkeydown = (e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleDropdown();
                } else if (e.key === 'Escape') {
                  hideDropdown();
                }
              };
            }

            // 用于所有多选下拉的通用调用
            function setupAllTagSelects() {
              if (!form) return;
              // 类型允许/禁止
              const typeAllowRoot = form.querySelector('.type-allow-tagselect') as HTMLElement | null;
              const typeDenySel = form.querySelector('.type-deny-select') as HTMLSelectElement | null;
              if (typeAllowRoot && typeDenySel && typeDenySel.parentElement) {
                const typeOptions = ["全部", "航母", "轻母", "装母", "战列", "航战", "战巡", "重巡", "航巡", "雷巡", "轻巡", "重炮", "驱逐", "导潜", "潜艇", "炮潜", "补给", "导驱", "防驱", "导巡", "防巡", "大巡", "导战", "其他"];
                let allow: string[] = [];
                let deny: string[] = [];
                // 禁止类型用tag-select替换select
                const typeDenyRoot = document.createElement('div');
                typeDenySel.parentElement.replaceChild(typeDenyRoot, typeDenySel);
                // 为每个实例生成唯一ID
                const typeAllowId = 'type-allow-' + Date.now();
                const typeDenyId = 'type-deny-' + Date.now();
                function rerenderType() {
                  renderTagSelectBox({
                    root: typeAllowRoot as HTMLElement,
                    options: typeOptions,
                    selected: allow,
                    exclude: deny,
                    onChange: (arr: string[]) => { allow = arr; rerenderType(); },
                    placeholder: "请选择类型",
                    instanceId: typeAllowId
                  });
                  renderTagSelectBox({
                    root: typeDenyRoot,
                    options: typeOptions,
                    selected: deny,
                    exclude: allow,
                    onChange: (arr: string[]) => { deny = arr; rerenderType(); },
                    placeholder: "请选择禁止类型",
                    instanceId: typeDenyId
                  });
                }
                rerenderType();
              }
              // 国家允许/禁止
              const nationAllowRoot = form.querySelector('.nation-allow-select') as HTMLSelectElement | null;
              const nationDenySel = form.querySelector('.nation-deny-select') as HTMLSelectElement | null;
              if (nationAllowRoot && nationAllowRoot.parentElement && nationDenySel && nationDenySel.parentElement) {
                const nationOptions = ["所有", "C国", "E国", "F国", "G国", "I国", "J国", "S国", "U国", "其他"];
                let allow: string[] = [];
                let deny: string[] = [];
                // 禁止国家用tag-select替换select
                const nationAllowDiv = document.createElement('div');
                const nationDenyDiv = document.createElement('div');
                nationAllowRoot.parentElement.replaceChild(nationAllowDiv, nationAllowRoot);
                nationDenySel.parentElement.replaceChild(nationDenyDiv, nationDenySel);
                // 为每个实例生成唯一ID
                const nationAllowId = 'nation-allow-' + Date.now();
                const nationDenyId = 'nation-deny-' + Date.now();
                function rerenderNation() {
                  renderTagSelectBox({
                    root: nationAllowDiv,
                    options: nationOptions,
                    selected: allow,
                    exclude: deny,
                    onChange: (arr: string[]) => { allow = arr; rerenderNation(); },
                    placeholder: "请选择国家",
                    instanceId: nationAllowId
                  });
                  renderTagSelectBox({
                    root: nationDenyDiv,
                    options: nationOptions,
                    selected: deny,
                    exclude: allow,
                    onChange: (arr: string[]) => { deny = arr; rerenderNation(); },
                    placeholder: "请选择禁止国家",
                    instanceId: nationDenyId
                  });
                }
                rerenderNation();
              }
              // 舰船允许/禁止
              const shipAllowRoot = form.querySelector('.ship-allow-select') as HTMLSelectElement | null;
              const shipDenySel = form.querySelector('.ship-deny-select') as HTMLSelectElement | null;
              if (shipAllowRoot && shipAllowRoot.parentElement && shipDenySel && shipDenySel.parentElement) {
                const shipOptions = Array.from((shipAllowRoot as HTMLSelectElement).options).map((o: HTMLOptionElement) => o.value);
                let allow: string[] = [];
                let deny: string[] = [];
                const shipAllowDiv = shipAllowRoot.parentElement as HTMLElement;
                const shipDenyDiv = shipDenySel.parentElement as HTMLElement;
                shipAllowRoot.style.display = 'none';
                shipDenySel.style.display = 'none';
                // 为每个实例生成唯一ID
                const shipAllowId = 'ship-allow-' + Date.now();
                const shipDenyId = 'ship-deny-' + Date.now();
                function rerenderShip() {
                  renderTagSelectBox({
                    root: shipAllowDiv,
                    options: shipOptions,
                    selected: allow,
                    exclude: deny,
                    onChange: (arr: string[]) => { allow = arr; rerenderShip(); },
                    placeholder: "请选择舰船",
                    instanceId: shipAllowId
                  });
                  renderTagSelectBox({
                    root: shipDenyDiv,
                    options: shipOptions,
                    selected: deny,
                    exclude: allow,
                    onChange: (arr: string[]) => { deny = arr; rerenderShip(); },
                    placeholder: "请选择禁止舰船",
                    instanceId: shipDenyId
                  });
                }
                rerenderShip();
              }
            }
            setupAllTagSelects();
            const pairs = [
              ["shipFilterEnable", ".ship-filter-section"],
              ["typeFilterEnable", ".type-filter-section"],
              ["nationFilterEnable", ".nation-filter-section"],
              ["levelFilterEnable", ".level-filter-section"],
              ["hpFilterEnable", ".hp-filter-section"],
              ["lockFilterEnable", ".lock-filter-section"],
            ];
            for (const [name, section] of pairs) {
              const checkbox = form.querySelector(`input[name='${name}']`) as HTMLInputElement;
              const sec = form.querySelector(section) as HTMLElement;
              if (checkbox && sec) {
                checkbox.addEventListener("change", () => {
                  sec.style.display = checkbox.checked ? "block" : "none";
                });
              }
            }
          }
        }
        // 新增装备设置弹窗函数
        function showEquipDialog(title: string, content: string) {
          let dialog = document.querySelector(".fleet-dialog") as HTMLDivElement | null;
          const equipOptions = ["1", "2", "3"];
          const filterContent = `
                  <form class="fleet-equip-form" style="display:flex;flex-direction:column;gap:16px;">
                    ${[0, 1, 2, 3].map(i => `
                      <div style="display:flex;align-items:center;gap:12px;">
                        <label style="width:80px;font-weight:500;">装备${i + 1}：</label>
                        <div class="equip-tagselect equip-tagselect-${i}" style="flex:1;"></div>
                      </div>
                    `).join("")}
                  </form>
                `;
          if (!dialog) {
            dialog = document.createElement("div");
            dialog.className = "fleet-dialog";
            dialog.style.position = "fixed";
            dialog.style.left = "50%";
            dialog.style.top = "50%";
            dialog.style.transform = "translate(-50%, -50%)";
            dialog.style.zIndex = "9999";
            dialog.style.background = "#fff";
            dialog.style.border = "1px solid var(--border, #888)";
            dialog.style.boxShadow = "0 4px 24px rgba(0,0,0,0.18)";
            dialog.style.padding = "28px 36px";
            dialog.style.minWidth = "540px";
            dialog.style.borderRadius = "14px";
            dialog.style.maxWidth = "90vw";
            dialog.innerHTML = `
                    <div class="fleet-dialog-title" style="font-weight:bold;font-size:20px;margin-bottom:16px;letter-spacing:1px;">${title}</div>
                    <div class="fleet-dialog-content" style="margin-bottom:24px;max-height:60vh;overflow:auto;">${filterContent}</div>
                    <button class="fleet-dialog-close" style="padding:8px 28px;border-radius:8px;background:var(--accent,#3b82f6);color:#fff;border:none;font-size:15px;cursor:pointer;">关闭</button>
                  `;
            document.body.appendChild(dialog);
            dialog.querySelector(".fleet-dialog-close")?.addEventListener("click", () => {
              dialog?.remove();
            });
          } else {
            dialog.querySelector(".fleet-dialog-title")!.textContent = title;
            dialog.querySelector(".fleet-dialog-content")!.innerHTML = filterContent;
            dialog.style.display = "block";
          }
          // 注入装备tag-select组件
          const form = dialog.querySelector(".fleet-equip-form");
          if (form) {
            const dropdownOpenState = new Map<string, boolean>();
            const outsideClickHandlers = new Map<string, (e: MouseEvent) => void>();
            const dropdownScrollPositions = new Map<string, number>();
            let tagSelectIdCounter = 0;
            function getTagSelectId(): string {
              return `tagselect-${++tagSelectIdCounter}`;
            }
            for (let i = 0; i < 4; ++i) {
              const root = form.querySelector(`.equip-tagselect-${i}`) as HTMLElement;
              let selected: string[] = [];
              // 通用tag-select组件，支持多行自适应、清除按钮、全选、复用
              function renderTagSelectBox(params: {
                root: HTMLElement;
                options: string[];
                selected: string[];
                onChange: (arr: string[]) => void;
                placeholder?: string;
                minWidth?: number;
                instanceId?: string; // 实例ID，用于跟踪展开状态
              }) {
                // 固定宽度，所有标签框统一
                const FIXED_WIDTH = 260;
                const { root, options, selected, onChange, placeholder = "请选择", minWidth = FIXED_WIDTH, instanceId } = params;

                // 获取或创建实例ID
                const id = instanceId || (root as any)._tagSelectId || getTagSelectId();
                (root as any)._tagSelectId = id;

                // 在清空 root 之前，保存现有下拉框的滚动位置
                const existingDropdown = root.querySelector('.tagselect-dropdown') as HTMLElement | null;
                if (existingDropdown) {
                  dropdownScrollPositions.set(id, existingDropdown.scrollTop);
                }

                root.innerHTML = '';
                root.style.position = 'relative';
                root.style.minWidth = minWidth + 'px';

                // 标签区容器（顶部显示已选项）
                const tagContainer = document.createElement('div');
                tagContainer.className = 'tagselect-tag-container';
                tagContainer.style.display = 'flex';
                tagContainer.style.flexWrap = 'wrap';
                tagContainer.style.gap = '4px';
                tagContainer.style.minHeight = '24px';
                tagContainer.style.marginBottom = '4px';
                tagContainer.style.padding = '4px';
                tagContainer.style.background = '#f8fafc';
                tagContainer.style.borderRadius = '4px';
                tagContainer.style.border = '1px dashed #cbd5e1';

                // 渲染已选标签
                if (selected.length === 0) {
                  const ph = document.createElement('span');
                  ph.style.color = '#94a3b8';
                  ph.style.fontSize = '12px';
                  ph.textContent = placeholder;
                  tagContainer.appendChild(ph);
                } else {
                  selected.forEach((type: string) => {
                    const tag = document.createElement('span');
                    tag.className = 'tagselect-tag';
                    tag.style.background = '#3b82f6';
                    tag.style.color = '#fff';
                    tag.style.borderRadius = '4px';
                    tag.style.padding = '2px 6px 2px 8px';
                    tag.style.display = 'inline-flex';
                    tag.style.alignItems = 'center';
                    tag.style.fontSize = '12px';
                    tag.style.gap = '4px';
                    tag.textContent = type;
                    const close = document.createElement('span');
                    close.className = 'tagselect-close';
                    close.textContent = '×';
                    close.style.cursor = 'pointer';
                    close.style.fontWeight = 'bold';
                    close.style.fontSize = '14px';
                    close.style.lineHeight = '1';
                    close.onmouseenter = () => { close.style.color = '#fecaca'; };
                    close.onmouseleave = () => { close.style.color = '#fff'; };
                    close.onclick = (ev: MouseEvent) => {
                      ev.stopPropagation();
                      // 标记下拉为展开状态
                      dropdownOpenState.set(id, true);
                      // 保存当前下拉框的滚动位置（通过 DOM 查询获取）
                      const existingDrop = root.querySelector('.tagselect-dropdown') as HTMLElement | null;
                      if (existingDrop) {
                        dropdownScrollPositions.set(id, existingDrop.scrollTop);
                      }
                      onChange(selected.filter((t: string) => t !== type));
                    };
                    tag.appendChild(close);
                    tagContainer.appendChild(tag);
                  });
                }
                root.appendChild(tagContainer);

                // 行内容器，下拉触发区+清除按钮同行
                const row = document.createElement('div');
                row.style.display = 'flex';
                row.style.alignItems = 'center';
                row.style.gap = '8px';

                // 下拉触发区
                const input = document.createElement('div');
                input.className = 'tagselect-input';
                input.tabIndex = 0;
                input.style.display = 'flex';
                input.style.alignItems = 'center';
                input.style.justifyContent = 'space-between';
                input.style.minHeight = '28px';
                input.style.border = '1px solid #bbb';
                input.style.borderRadius = '4px';
                input.style.background = '#fff';
                input.style.cursor = 'pointer';
                input.style.padding = '4px 8px';
                input.style.width = FIXED_WIDTH + 'px';
                input.innerHTML = `<span style="color:#64748b;font-size:12px;">点击选择...</span><span style="color:#64748b;">▼</span>`;

                // 清除按钮
                const clearBtn = document.createElement('button');
                clearBtn.type = 'button';
                clearBtn.textContent = '清除';
                clearBtn.style.fontSize = '12px';
                clearBtn.style.border = '1px solid #e2e8f0';
                clearBtn.style.background = '#fff';
                clearBtn.style.borderRadius = '4px';
                clearBtn.style.cursor = 'pointer';
                clearBtn.style.padding = '4px 10px';
                clearBtn.style.color = '#64748b';
                clearBtn.onmouseenter = () => { clearBtn.style.background = '#f1f5f9'; };
                clearBtn.onmouseleave = () => { clearBtn.style.background = '#fff'; };
                clearBtn.onclick = (e: MouseEvent) => {
                  e.stopPropagation();
                  // 标记下拉为展开状态
                  dropdownOpenState.set(id, true);
                  // 保存当前下拉框的滚动位置（通过 DOM 查询获取）
                  const existingDrop = root.querySelector('.tagselect-dropdown') as HTMLElement | null;
                  if (existingDrop) {
                    dropdownScrollPositions.set(id, existingDrop.scrollTop);
                  }
                  onChange([]);
                };
                row.appendChild(input);
                row.appendChild(clearBtn);
                root.appendChild(row);

                // 下拉区
                const dropdown = document.createElement('div');
                dropdown.className = 'tagselect-dropdown';
                dropdown.style.position = 'absolute';
                dropdown.style.background = '#fff';
                dropdown.style.border = '1px solid #bbb';
                dropdown.style.borderRadius = '4px';
                dropdown.style.boxShadow = '0 4px 12px rgba(0,0,0,0.15)';
                dropdown.style.marginTop = '2px';
                dropdown.style.zIndex = '10000';
                dropdown.style.minWidth = minWidth + 'px';
                dropdown.style.maxHeight = '200px';
                dropdown.style.overflowY = 'auto';

                // 检查之前是否处于展开状态
                const wasOpen = dropdownOpenState.get(id) || false;
                dropdown.style.display = wasOpen ? 'block' : 'none';
                if (wasOpen) {
                  input.querySelector('span:last-child')!.textContent = '▲';
                }

                // 全选选项
                const isAllSelected = selected.length === options.filter((t: string) => t !== '全部').length;
                const allOpt = document.createElement('div');
                allOpt.className = 'tagselect-option';
                allOpt.style.display = 'flex';
                allOpt.style.alignItems = 'center';
                allOpt.style.justifyContent = 'space-between';
                allOpt.style.padding = '6px 12px';
                allOpt.style.cursor = 'pointer';
                allOpt.style.borderBottom = '1px solid #e2e8f0';
                allOpt.innerHTML = `<span style="font-weight:600;">全部</span>${isAllSelected ? '<span style="color:#3b82f6;font-weight:bold;">✓</span>' : ''}`;
                if (isAllSelected) allOpt.style.background = '#dbeafe';
                allOpt.onmouseenter = () => { if (!isAllSelected) allOpt.style.background = '#f1f5f9'; };
                allOpt.onmouseleave = () => { allOpt.style.background = isAllSelected ? '#dbeafe' : ''; };
                allOpt.onclick = () => {
                  // 标记下拉为展开状态
                  dropdownOpenState.set(id, true);
                  // 保存当前滚动位置
                  dropdownScrollPositions.set(id, dropdown.scrollTop);
                  if (isAllSelected) {
                    onChange([]);
                  } else {
                    onChange(options.filter((t: string) => t !== '全部'));
                  }
                };
                dropdown.appendChild(allOpt);

                // 其他选项
                options.forEach((type: string) => {
                  if (type === '全部') return;
                  const isSelected = selected.includes(type);
                  const opt = document.createElement('div');
                  opt.className = 'tagselect-option';
                  opt.style.display = 'flex';
                  opt.style.alignItems = 'center';
                  opt.style.justifyContent = 'space-between';
                  opt.style.padding = '6px 12px';
                  opt.style.cursor = 'pointer';
                  opt.style.transition = 'background 0.15s';
                  opt.innerHTML = `<span>${type}</span>${isSelected ? '<span style="color:#3b82f6;font-weight:bold;">✓</span>' : ''}`;
                  if (isSelected) opt.style.background = '#dbeafe';
                  opt.onmouseenter = () => { if (!isSelected) opt.style.background = '#f8fafc'; };
                  opt.onmouseleave = () => { opt.style.background = isSelected ? '#dbeafe' : ''; };
                  opt.onclick = (e: MouseEvent) => {
                    e.stopPropagation();
                    // 标记下拉为展开状态，以便重新渲染后保持展开
                    dropdownOpenState.set(id, true);
                    // 保存当前滚动位置
                    dropdownScrollPositions.set(id, dropdown.scrollTop);
                    if (isSelected) {
                      onChange(selected.filter((t: string) => t !== type));
                    } else {
                      onChange([...selected, type]);
                    }
                  };
                  dropdown.appendChild(opt);
                });

                root.appendChild(dropdown);

                // 恢复之前保存的滚动位置
                const savedScrollTop = dropdownScrollPositions.get(id);
                if (savedScrollTop !== undefined && wasOpen) {
                  dropdown.scrollTop = savedScrollTop;
                }

                // 控制下拉显示/隐藏
                function showDropdown() {
                  dropdownOpenState.set(id, true);
                  dropdown.style.display = 'block';
                  input.querySelector('span:last-child')!.textContent = '▲';
                }
                function hideDropdown() {
                  dropdownOpenState.set(id, false);
                  dropdown.style.display = 'none';
                  input.querySelector('span:last-child')!.textContent = '▼';
                }
                function toggleDropdown() {
                  if (dropdownOpenState.get(id)) {
                    hideDropdown();
                  } else {
                    showDropdown();
                  }
                }

                // 点击下拉触发区切换下拉
                input.onclick = (e: MouseEvent) => {
                  e.stopPropagation();
                  toggleDropdown();
                };

                // 点击下拉区内部不收起
                dropdown.onmousedown = (e: MouseEvent) => {
                  e.preventDefault();
                };

                // 点击外部区域收起下拉（使用 Map 跟踪监听器以避免重复添加）
                const handleOutsideClick = (e: MouseEvent) => {
                  if (!root.contains(e.target as Node)) {
                    hideDropdown();
                  }
                };
                // 移除旧的监听器（如果存在）
                const oldHandler = outsideClickHandlers.get(id);
                if (oldHandler) {
                  document.removeEventListener('click', oldHandler);
                }
                // 保存新的监听器引用
                outsideClickHandlers.set(id, handleOutsideClick);
                document.addEventListener('click', handleOutsideClick);

                // 键盘支持
                input.onkeydown = (e: KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleDropdown();
                  } else if (e.key === 'Escape') {
                    hideDropdown();
                  }
                };
              }

              function rerenderEquip() {
                renderTagSelectBox({
                  root,
                  options: equipOptions,
                  selected,
                  onChange: arr => { selected = arr; rerenderEquip(); },
                  placeholder: "请选择装备"
                });
              }
              rerenderEquip();
            }
          }
        }
        // 补给任务块设置项动态显示
        if (node.blockId === "resupply" && isSelected) {
          const autoInput = el.querySelector("input[data-field='autoResupply']") as HTMLInputElement | null;
          if (autoInput) {
            autoInput.addEventListener("change", () => {
              node.settings!.autoResupply = autoInput.checked;
              this.render();
            });
          }
        }

        el.addEventListener("click", (event) => {
          event.stopPropagation();
          const target = event.target as HTMLElement | null;
          if (target?.closest("input, select, label")) return;
          // alert('[map-canvas] 点击地图节点: ' + node.id);
          if (this.activeNodeId !== node.id) {
            // 清除之前选中节点的尺寸缓存
            if (this.activeNodeId) {
              this.measuredSizes.delete(this.activeNodeId);
              this.nodeSizes.delete(this.activeNodeId);
            }
            this.activeNodeId = node.id;
            this.render();
          }
        });

        const commitSettings = () => {
          const inputs = Array.from(el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[data-field], select[data-field]"));
          inputs.forEach((input) => {
            const key = input.dataset.field ?? "";
            if (!key) return;
            if (input instanceof HTMLInputElement && input.type === "checkbox") {
              node.settings![key] = input.checked;
              if (node.blockId === "sortie" && key === "enemyDetect") {
                this.render();
              }
              return;
            }
            node.settings![key] = input.value;
          });
          this.persistNodeSettings(node);
        };

        el.querySelectorAll<HTMLInputElement>("input[data-field]").forEach((input) => {
          input.addEventListener("blur", commitSettings);
          input.addEventListener("change", commitSettings);
        });
        el.querySelectorAll<HTMLSelectElement>("select[data-field]").forEach((select) => {
          select.addEventListener("change", commitSettings);
        });

        const settingsEl = el.querySelector<HTMLElement>(".node-settings");
        settingsEl?.addEventListener("click", (event) => event.stopPropagation());
        if (node.blockId === "sortie" && settingsEl) {
          this.bindEnemyConditionControls(settingsEl, node);
        }

        this.nodesLayer.appendChild(el);
        const measuredWidth = el.offsetWidth || this.options.nodeWidth;
        const measuredHeight = el.offsetHeight || this.options.nodeHeight;
        this.measuredSizes.set(node.id, { width: measuredWidth, height: measuredHeight, labelWidth: size.labelWidth });
        if (this.activeNodeId === node.id) {
          this.nodeSizes.set(node.id, { width: measuredWidth, height: measuredHeight, labelWidth: size.labelWidth });
        }
        maxX = Math.max(maxX, node.x + measuredWidth);
        maxY = Math.max(maxY, node.y + measuredHeight);
      } catch (error) {
        console.error('Error rendering node:', node.id, error);
      }
    });

    // 渲染连线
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

    // 获取所有节点的边界框
    const getBaseSize = (blockId?: string) => {
      const width = blockId === "sortie" ? 96 : blockId === "fleet" || blockId === "resupply" ? 110 : this.options.nodeWidth;
      return { width, height: this.options.nodeHeight };
    };

    const nodeRects = this.nodes.map((node) => {
      const size = getBaseSize(node.blockId);
      return {
        id: node.id,
        x: node.x,
        y: node.y,
        width: size.width,
        height: size.height,
        cx: node.x + size.width / 2,
        cy: node.y + size.height / 2
      };
    });

    this.edges.forEach((edge) => {
      const source = nodeRects.find((n) => n.id === edge.from);
      const target = nodeRects.find((n) => n.id === edge.to);
      if (!source || !target) return;

      const pathData = this.calculateConnectionPath(source, target, nodeRects);

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", pathData);
      path.setAttribute("class", "demo-connection");
      path.setAttribute("marker-end", `url(#${this.arrowId})`);
      this.connectionsLayer.appendChild(path);
    });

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

  private getNodeSummary(node: DragNode) {
    switch (node.blockId) {
      case "sortie": {
        const formation = (node.settings?.formation as string) || "";
        if (node.mapKey === "0") return "";
        // 只显示阵型，未设置则显示空白
        return formation && formation !== "未设置" ? formation : "";
      }
      case "fleet":
        return `编队 ${(node.settings?.fleetNo as string) || "1"}`;
      case "resupply":
        return "补给";
      case "start":
        return "出发点";
      default:
        return "";
    }
  }

  public refresh() {
    this.render();
  }

  public destroy() {
    this.host.removeEventListener("click", this.handleCanvasClick);
    this.host.removeEventListener("mousedown", this.handlePanStart);
    window.removeEventListener("mousemove", this.handlePanMove);
    window.removeEventListener("mouseup", this.handlePanEnd);
    this.host.removeEventListener("wheel", this.handleZoom);
    this.host.innerHTML = "";
    this.host.classList.remove("demo-canvas");
  }

  public getMapSettings(): Record<string, DragNode["settings"]> {
    const result: Record<string, DragNode["settings"]> = {};
    this.nodes.forEach((node) => {
      if (node.mapKey && node.settings) {
        result[node.mapKey] = JSON.parse(JSON.stringify(node.settings));
      }
    });
    return result;
  }

  public getStageName(): string {
    return this.stageName;
  }
}
