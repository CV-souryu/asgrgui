import "./style.css";
import { DragCanvas, setFlowLookup, setLastDragMeta } from "./drag-canvas";
import { MapCanvas } from "./map-canvas";
import type { DragNode, SavedFlow, SavedRunList } from "./types";
import { loadFlowsFromPlansFolder, saveFlowToPlansFolder, deleteFlowFromPlansFolder } from "./plan-file-sync";

// --- plans 同步辅助 ---
function syncFlowsFromPlans() {
  savedFlows = loadFlowsFromPlansFolder();
  console.log('[debug] syncFlowsFromPlans savedFlows:', savedFlows);
  renderSavedFlows();
  renderFlowOptions();
  setFlowLookup((flowId) => savedFlows.find((flow) => flow.id === flowId)?.flow);
}
// --- plans 同步辅助 ---

const app = document.querySelector<HTMLDivElement>("#app");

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
                <div class="block" draggable="true" data-block="enter-stage" data-label="进入关卡" data-tooltip="进入指定关卡" style="--i:1">
                  进入关卡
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

        <main class="panel map-panel is-hidden" data-panel="map">
          <div class="map-layout" data-layout>
            <section class="panel-block dropzone map-canvas" data-map-dropzone>
              <div class="dropzone__header">
                <div class="title-row">
                  <h2>关卡地图</h2>
                  <button class="info" type="button" data-tooltip="地图节点由关卡数据生成，位置锁定，仅允许修改战斗设置。">?</button>
                </div>
              </div>
              <div class="drop-list" data-map-list></div>
            </section>
          </div>
        </main>
      </section>
    </div>
  `;
}

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".tab"));
const panels = Array.from(document.querySelectorAll<HTMLElement>("[data-panel]"));

const setActiveTab = (tabId: "start" | "config") => {
  tabs.forEach((tab) => tab.classList.toggle("is-active", tab.dataset.tab === tabId));
  panels.forEach((panel) => {
    if (panel.dataset.panel === "map") {
      if (tabId !== "config" || currentMapNodeId === null) {
        panel.classList.add("is-hidden");
      } else {
        panel.classList.toggle("is-hidden", lastConfigPanelType !== "map");
      }
    } else if (panel.dataset.panel === "config") {
      panel.classList.toggle("is-hidden", tabId !== "config");
      // 主流程画布显示逻辑
      const flowCanvas = panel.querySelector(".flow-canvas");
      if (flowCanvas) {
        flowCanvas.classList.toggle("is-hidden", lastConfigPanelType === "map");
      }
      // --- 修复：每次切换到配置页都重新读取 plans 并刷新下拉 ---
      syncFlowsFromPlans();
      renderFlowOptions();
      if (configCanvas) {
        // 默认选择“新建流程”
        if (flowSelect) {
          flowSelect.value = "new";
          flowSelect.dispatchEvent(new Event("change"));
        }
      }
      // --- end ---
    } else {
      panel.classList.toggle("is-hidden", panel.dataset.panel !== tabId);
    }
  });
  if (tabId === "config" && configCanvas) {
    if (configCanvas.getOrderedNodes().length === 0) {
      configCanvas.alignMidlineToViewport();
      configCanvas.centerStartNode();
    }
  }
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

const normalizeSnapshot = (value: unknown): SavedFlow["flow"] | undefined => {
  if (!value) {
    return undefined;
  }
  let snapshot = value as any;
  if (typeof snapshot === "string") {
    try {
      snapshot = JSON.parse(snapshot) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!snapshot || (!Array.isArray(snapshot.nodes) && typeof snapshot.nodes !== "object")) {
    return undefined;
  }
  if (!Array.isArray(snapshot.nodes) && snapshot.nodes) {
    snapshot.nodes = Object.values(snapshot.nodes);
  }
  if (!Array.isArray(snapshot.edges) && snapshot.edges) {
    snapshot.edges = Object.values(snapshot.edges);
  }
  if (Array.isArray(snapshot.nodes) && Array.isArray(snapshot.edges)) {
    return snapshot as SavedFlow["flow"];
  }
  return undefined;
};

const loadSavedFlows = () => {
  try {
    const raw = localStorage.getItem(savedFlowsStorageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as SavedFlow[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.map((flow) => {
      const candidate = normalizeSnapshot((flow as any).flow ?? (flow as any).snapshot ?? null);
      return { ...flow, flow: candidate ?? flow.flow };
    });
  } catch {
    return [];
  }
};

const persistSavedFlows = (flows: SavedFlow[]) => {
  localStorage.setItem(savedFlowsStorageKey, JSON.stringify(flows));
};

const saveFlowToFile = async (flow: SavedFlow) => {
  if (!flow.flow) {
    return;
  }
  const req = (globalThis as any).require as ((name: string) => any) | undefined;
  if (!req) {
    console.warn("fs write skipped: require is unavailable in this runtime.");
    return;
  }
  const fs = req("fs");
  const path = req("path");
  const proc = (globalThis as any).process as { cwd?: () => string } | undefined;
  const baseDir = typeof proc?.cwd === "function" ? proc.cwd() : ".";
  const dir = path.resolve(baseDir, "resource/plans");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const safeName = (flow.name || "flow").replace(/[\\/:*?"<>|]+/g, "-");
  const fileName = path.resolve(dir, `${safeName}.json`);
  const payload = JSON.stringify({ id: flow.id, name: flow.name, flow: flow.flow }, null, 2);
  fs.writeFileSync(fileName, payload, "utf-8");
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
      setLastDragMeta({ label, blockId: blockId ?? "", flowId: item.dataset.flowId ?? "" });
    });
    item.querySelector<HTMLButtonElement>(".flow-remove")?.addEventListener("click", (event) => {
      event.stopPropagation();
      const id = item.dataset.flowId;
      if (!id) return;
      const flow = savedFlows.find((f) => f.id === id);
      if (flow) deleteFlowFromPlansFolder(flow);
      syncFlowsFromPlans();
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

// MapCanvas setup
const mapList = document.querySelector<HTMLElement>("[data-map-list]");
const mapPanel = document.querySelector<HTMLElement>("[data-panel='map']");
const configPanel = document.querySelector<HTMLElement>("[data-panel='config']");
let mapCanvas: MapCanvas | null = null;
let currentMapNodeId: string | null = null;

if (mapList) {
  mapCanvas = new MapCanvas(mapList, {
    nodeWidth: 140,
    nodeHeight: 50
  });

  // 设置退出回调
  mapCanvas.setExitCallback(() => {
    if (mapPanel) mapPanel.classList.add("is-hidden");
    if (configPanel) configPanel.classList.remove("is-hidden");
    lastConfigPanelType = "flow";
    // 主流程画布显示逻辑：切回主流程时自动显示
    const flowCanvas = configPanel?.querySelector(".flow-canvas");
    if (flowCanvas) flowCanvas.classList.remove("is-hidden");
    // 回到主流程画布后，恢复画布本身的滚动位置
    if (configCanvas && currentMapNodeId) {
      // 恢复视图状态
      configCanvas.restoreViewState();
      // 恢复画布滚动位置
      const canvasEl = configCanvas.host;
      if ((canvasEl as any)._savedScroll) {
        canvasEl.scrollLeft = (canvasEl as any)._savedScroll.left;
        canvasEl.scrollTop = (canvasEl as any)._savedScroll.top;
      }
      // 居中入口块（会自动加偏移）
      setTimeout(() => {
        const nodeId = (configCanvas && configCanvas.lastEnterStageNodeId) || currentMapNodeId;
        if (nodeId && configCanvas) {
          configCanvas.centerOnNode(nodeId);
          // 清空记录，避免下次误用
          if (configCanvas.lastEnterStageNodeId !== undefined) configCanvas.lastEnterStageNodeId = null;
        }
      }, 0);
    }
    currentMapNodeId = null;
  });

  // 设置设置持久化回调
  mapCanvas.setPersistCallback((mapKey: string, settings: Record<string, unknown>) => {
    if (!configCanvas || !currentMapNodeId) return;
    const node = configCanvas.getNodeById(currentMapNodeId);
    if (node) {
      const mapPoints = (node.settings?.mapPoints as Record<string, DragNode["settings"]>) ?? {};
      mapPoints[mapKey] = settings;
      if (!node.settings) node.settings = {};
      node.settings.mapPoints = mapPoints;
    }
  });
}

// 设置 configCanvas 的地图设置回调
if (configCanvas) {
  configCanvas.setMapSettingsCallback((nodeId: string, stageName: string) => {
    if (!mapCanvas || !mapPanel || !configPanel) return;
    currentMapNodeId = nodeId;
    // 记录进入关卡前的入口节点id
    if (configCanvas && typeof configCanvas.recordEnterStageNode === 'function') {
      configCanvas.recordEnterStageNode(nodeId);
    }
    lastConfigPanelType = "map";
    // 保存当前视图状态（包括 panX, panY, zoom 和当前选中的节点）
    configCanvas!.saveViewState();
    // 保存画布本身的滚动位置
    const canvasEl = configCanvas!.host;
    (canvasEl as any)._savedScroll = {
      left: canvasEl.scrollLeft,
      top: canvasEl.scrollTop
    };

    // 获取已保存的地图设置
    const node = configCanvas!.getNodeById(nodeId);
    const savedSettings = (node?.settings?.mapPoints as Record<string, DragNode["settings"]>) ?? undefined;

    // 切换面板
    configPanel.classList.add("is-hidden");
    mapPanel.classList.remove("is-hidden");

    // 加载地图
    void mapCanvas.loadMap(stageName, savedSettings);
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
    setLastDragMeta({ label, blockId: block.dataset.block ?? "" });
  });
});

// 初始化时用 plans 文件夹内容覆盖 savedFlows
syncFlowsFromPlans();

let lastConfigPanelType: "flow" | "map" = "flow";

function renderFlowOptions() {
  if (!flowSelect) {
    return;
  }
  console.log('[debug] renderFlowOptions savedFlows:', savedFlows);
  flowSelect.innerHTML = `
    <option value="new">新建流程</option>
    ${savedFlows.map((flow) => `<option value="${flow.id}">${flow.name}</option>`).join("")}
  `;
  console.log('[debug] flowSelect.innerHTML:', flowSelect.innerHTML);
}

renderFlowOptions();

flowSelect?.addEventListener("change", () => {
  if (!configCanvas) {
    return;
  }
  const selectedId = flowSelect.value;
  if (selectedId === "new") {
    configCanvas.importFlowSnapshot({ nodes: [], edges: [] });
    configCanvas.alignMidlineToViewport();
    configCanvas.centerStartNode();
    if (flowNameInput) {
      flowNameInput.value = "";
    }
    return;
  }
  const flow = savedFlows.find((item) => item.id === selectedId);
  if (flow?.flow) {
    configCanvas.importFlowSnapshot(flow.flow);
  } else if (flow?.preview) {
    const items = flow.preview.split(" → ").map((label) => ({ label }));
    configCanvas.setLinearFlow(items);
  } else {
    configCanvas.importFlowSnapshot({ nodes: [], edges: [] });
  }
  configCanvas.alignMidlineToViewport();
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
  if (!configCanvas || !flowNameInput) return;
  const selectedId = flowSelect?.value ?? "new";
  const selectedFlow = selectedId !== "new" ? savedFlows.find((flow) => flow.id === selectedId) : undefined;
  const nameInput = flowNameInput.value.trim();
  const name = nameInput || selectedFlow?.name || "";
  if (!name) {
    flowNameInput.focus();
    return;
  }
  const summary = configCanvas.getFlowPreview();
  if (summary.steps === 0) return;
  const updatedFlow: SavedFlow = {
    id: selectedFlow?.id ?? `${Date.now()}`,
    name,
    steps: summary.steps,
    preview: summary.preview,
    flow: configCanvas.exportFlowSnapshot()
  };
  saveFlowToPlansFolder(updatedFlow);
  syncFlowsFromPlans();
  flowNameInput.value = "";
  if (flowSelect) flowSelect.value = updatedFlow.id;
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
  runCanvas.refresh();

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const executeNodes = async (list: DragNode[]) => {
    for (let index = 0; index < list.length; index += 1) {
      const node = list[index];
      node.status = "running";
      runCanvas.refresh();
      logBody.insertAdjacentHTML("beforeend", `<div class="log-line">开始执行: ${node.label}</div>`);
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
        logBody.insertAdjacentHTML("beforeend", `<div class="log-line error">错误: ${node.label}</div>`);
      } else if (index % 3 === 2) {
        node.status = "warn";
        logBody.insertAdjacentHTML("beforeend", `<div class="log-line warn">警告: ${node.label}</div>`);
      } else {
        node.status = "done";
        logBody.insertAdjacentHTML("beforeend", `<div class="log-line">完成: ${node.label}</div>`);
      }
      runCanvas.refresh();
      logBody.scrollTop = logBody.scrollHeight;
      await wait(200);
    }
  };

  void executeNodes(nodes);
});
