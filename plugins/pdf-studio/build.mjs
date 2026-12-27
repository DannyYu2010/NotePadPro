import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");
const workerPath = path.join(rootDir, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs");
const workerCode = fs.readFileSync(workerPath, "utf8");

await build({
  entryPoints: [path.join(__dirname, "src/entry.mjs")],
  outfile: path.join(__dirname, "main.js"),
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022", "safari15", "chrome105"],
  define: {
    __PDF_WORKER_CODE__: JSON.stringify(workerCode),
  },
});

const outStat = fs.statSync(path.join(__dirname, "main.js"));
console.log(`Built plugins/pdf-studio/main.js (${(outStat.size / 1024).toFixed(1)} KB)`);
