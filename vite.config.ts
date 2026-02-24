import { defineConfig } from "vite";
import path from "path";
import fs from "fs";

export default defineConfig({
  root: path.resolve(__dirname, "src/renderer"),
  base: "./",
  publicDir: path.resolve(__dirname, "public"),
  server: {
    fs: {
      allow: [path.resolve(__dirname)]
    }
  },
  // 使用插件提供 maps 目录服务
  plugins: [
    {
      name: "serve-maps",
      configureServer(server) {
        const mapsDir = path.resolve(__dirname, "maps");
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? "";
          // 匹配 /maps/xxx.json 格式
          if (url.startsWith("/maps/") && url.endsWith(".json")) {
            const fileName = url.slice(6); // 去掉 "/maps/" 前缀
            const filePath = path.join(mapsDir, fileName);
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              res.setHeader("Content-Type", "application/json");
              res.setHeader("Access-Control-Allow-Origin", "*");
              fs.createReadStream(filePath).pipe(res);
              return;
            }
          }
          next();
        });
      }
    },
    {
      name: "serve-resource-maps",
      configureServer(server) {
        const resourceMapsDir = path.resolve(__dirname, "resource/maps");
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? "";
          if (url.startsWith("/resource/maps/") && url.endsWith(".json")) {
            const fileName = url.slice("/resource/maps/".length);
            const filePath = path.join(resourceMapsDir, fileName);
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              res.setHeader("Content-Type", "application/json");
              res.setHeader("Access-Control-Allow-Origin", "*");
              fs.createReadStream(filePath).pipe(res);
              return;
            }
          }
          next();
        });
      }
    }
  ],
  build: {
    outDir: path.resolve(__dirname, "dist/renderer"),
    emptyOutDir: true
  }
});
