export type DragNode = {
  id: string;
  label: string;
  x: number;
  y: number;
  preferredY?: number;
  blockId?: string;
  settings?: Record<string, unknown>;
  status?: "idle" | "running" | "done" | "error" | "warn";
  children?: Array<{ label: string; blockId?: string }>;
  groupFlow?: { nodes: DragNode[]; edges: DragEdge[] };
  mapKey?: string;
};

export type DragEdge = {
  from: string;
  to: string;
};

export type FlowNodeSnapshot = {
  id: string;
  label: string;
  blockId?: string;
  settings?: DragNode["settings"];
  children?: DragNode["children"];
  groupFlow?: FlowSnapshot;
  mapKey?: string;
};

export type FlowSnapshot = {
  nodes: FlowNodeSnapshot[];
  edges: DragEdge[];
};

export type DragCanvasOptions = {
  dragType: string;
  nodeWidth: number;
  nodeHeight: number;
  gapX: number;
  gapY: number;
};

export type SavedFlow = {
  id: string;
  name: string;
  steps: number;
  preview: string;
  flow?: FlowSnapshot;
};

export type SavedRunList = {
  id: string;
  name: string;
  items?: Array<{ label: string; blockId?: string }>;
  flow?: FlowSnapshot;
};

export type SettingsField = {
  key: string;
  label: string;
  type: "text" | "select" | "checkbox" | "pair";
  options?: string[];
  placeholder?: string;
};
