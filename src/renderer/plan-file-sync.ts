import type { SavedFlow } from "./types";

export function loadFlowsFromPlansFolder(): SavedFlow[] {
  const req = (globalThis as any).require as ((name: string) => any) | undefined;
  if (!req) return [];
  try {
    const fs = req("fs");
    const path = req("path");
    const proc = (globalThis as any).process as { cwd?: () => string } | undefined;
    const baseDir = typeof proc?.cwd === "function" ? proc.cwd() : ".";
    const dir = path.resolve(baseDir, "resource/plans");
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter((f: string) => f.endsWith(".json"));
    const flows: SavedFlow[] = [];
    for (const file of files) {
      try {
        const content = fs.readFileSync(path.join(dir, file), "utf-8");
        const obj = JSON.parse(content);
        if (obj && obj.id && obj.name && obj.flow) {
          flows.push({
            id: obj.id,
            name: obj.name,
            steps: Array.isArray(obj.flow.nodes) ? obj.flow.nodes.length : 0,
            preview: obj.name,
            flow: obj.flow
          });
        }
      } catch {}
    }
    return flows;
  } catch {
    return [];
  }
}

export function saveFlowToPlansFolder(flow: SavedFlow) {
  if (!flow.flow) return;
  const req = (globalThis as any).require as ((name: string) => any) | undefined;
  if (!req) return;
  const fs = req("fs");
  const path = req("path");
  const proc = (globalThis as any).process as { cwd?: () => string } | undefined;
  const baseDir = typeof proc?.cwd === "function" ? proc.cwd() : ".";
  const dir = path.resolve(baseDir, "resource/plans");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const safeName = (flow.name || "flow").replace(/[\\/:*?"<>|]+/g, "-");
  const fileName = path.resolve(dir, `${safeName}.json`);
  const payload = JSON.stringify({ id: flow.id, name: flow.name, flow: flow.flow }, null, 2);
  fs.writeFileSync(fileName, payload, "utf-8");
}

export function deleteFlowFromPlansFolder(flow: SavedFlow) {
  const req = (globalThis as any).require as ((name: string) => any) | undefined;
  if (!req) return;
  // alert('删除流程：' + flow.name);
  const fs = req("fs");
  const path = req("path");
  const proc = (globalThis as any).process as { cwd?: () => string } | undefined;
  const baseDir = typeof proc?.cwd === "function" ? proc.cwd() : ".";
  const dir = path.resolve(baseDir, "resource/plans");
  const safeName = (flow.name || "flow").replace(/[\\/:*?"<>|]+/g, "-");
  const fileName = path.resolve(dir, `${safeName}.json`);
  // alert('尝试删除文件：' + fileName);
  if (fs.existsSync(fileName)) fs.unlinkSync(fileName);
}
