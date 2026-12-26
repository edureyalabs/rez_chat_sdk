// Builds dist/: the ESM modules (client, server, react), their type declarations, and the script-tag bundle.
import { build } from "esbuild";
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

const shared = { bundle: true, sourcemap: true, logLevel: "info", legalComments: "none" };
await build({ ...shared, entryPoints: { index: "src/index.ts" }, format: "esm", platform: "browser", target: "es2022", outdir: "dist" });
await build({ ...shared, entryPoints: { server: "src/server.ts" }, format: "esm", platform: "neutral", target: "es2022", outdir: "dist", external: ["node:*"] });
await build({ ...shared, entryPoints: { react: "src/react.tsx" }, format: "esm", platform: "browser", target: "es2022", outdir: "dist", external: ["react", "react/jsx-runtime"], jsx: "automatic" });
await build({ ...shared, entryPoints: { chat: "src/global.ts" }, format: "iife", platform: "browser", target: "es2020", outfile: "dist/chat.js", minify: true });

execSync("npx tsc --emitDeclarationOnly --declaration --noEmit false --outDir dist/types --rootDir src --project tsconfig.build.json", { stdio: "inherit" });
// Declarations refer to their neighbours as .js, as consumers expect.
for (const f of readdirSync("dist/types")) {
  const path = `dist/types/${f}`;
  writeFileSync(path, readFileSync(path, "utf8").replace(/(from "\.\/[^"]+)\.ts"/g, '$1.js"'));
}
console.log("chat.js", Math.round(statSync("dist/chat.js").size / 1024) + " KB");

// Beside the backend's repository, the script-tag build is copied in, so the file the API serves is never out of date.
const backend = "../rezobedb/app/static/sdk";
if (existsSync(backend)) {
  for (const f of ["chat.js", "chat.js.map"]) copyFileSync(`dist/${f}`, `${backend}/${f}`);
  console.log("copied the script-tag build to", backend);
}
