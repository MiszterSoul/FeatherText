import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(ROOT_DIR, "dist");
const packageJson = JSON.parse(
  await readFile(path.join(ROOT_DIR, "package.json"), "utf8"),
);
const define = { __FEATHER_VERSION__: JSON.stringify(packageJson.version) };

const javascriptBase = {
  absWorkingDir: ROOT_DIR,
  bundle: true,
  charset: "utf8",
  define,
  legalComments: "none",
  logLevel: "warning",
  target: ["es2020"],
  treeShaking: true,
};
const developmentSourceMap = {
  sourcemap: "external",
  sourcesContent: true,
};
const packageEntry = "src/feathertext.performance-entry.js";

await rm(DIST_DIR, { force: true, recursive: true });
await mkdir(DIST_DIR, { recursive: true });

// Keep a readable browser build for debugging. Module consumers receive
// compact output, with external source maps available in local builds.
const globalEntry = "src/feathertext.global.js";
const javascriptTargets = [
  ["esm.js", "esm", packageEntry],
  ["cjs", "cjs", packageEntry],
  ["js", "iife", globalEntry],
  ["min.js", "iife", globalEntry],
];
await Promise.all([
  ...javascriptTargets.map(([extension, format, entry]) =>
    build({
      ...javascriptBase,
      ...(extension === "min.js" ? {} : developmentSourceMap),
      entryPoints: [entry],
      format,
      minify: extension !== "js",
      // Only shorten private implementation fields. Preserve public/plugin keys.
      mangleProps: extension === "js" ? undefined : /^_[a-z]/,
      outfile: `dist/feathertext.${extension}`,
      platform: format === "iife" ? "browser" : "neutral",
    }),
  ),
  ...[false, true].map((minify) =>
    build({
      absWorkingDir: ROOT_DIR,
      bundle: true,
      charset: "utf8",
      entryPoints: ["src/feathertext.css"],
      legalComments: "none",
      logLevel: "warning",
      minify,
      outfile: minify ? "dist/feathertext.min.css" : "dist/feathertext.css",
      ...(minify ? {} : developmentSourceMap),
    }),
  ),
]);

const npmFiles = Object.freeze([
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "index.d.ts",
  "package.json",
  "dist/feathertext.cjs",
  "dist/feathertext.esm.js",
  "dist/feathertext.js",
  "dist/feathertext.min.js",
  "dist/feathertext.css",
  "dist/feathertext.min.css",
]);
const releaseZipFiles = Object.freeze([
  "README.md",
  "LICENSE",
  "index.d.ts",
  "dist/feathertext.cjs",
  "dist/feathertext.esm.js",
  "dist/feathertext.js",
  "dist/feathertext.min.js",
  "dist/feathertext.css",
  "dist/feathertext.min.css",
]);
const developmentSourceMapFiles = Object.freeze([
  "dist/feathertext.cjs.map",
  "dist/feathertext.esm.js.map",
  "dist/feathertext.js.map",
  "dist/feathertext.css.map",
]);

async function describeFile(fileName) {
  const contents = await readFile(path.join(DIST_DIR, fileName));
  return {
    bytes: contents.byteLength,
    sha256: createHash("sha256").update(contents).digest("hex"),
  };
}

const compareFileNames = (left, right) =>
  left < right ? -1 : left > right ? 1 : 0;
const artifactNames = (await readdir(DIST_DIR)).sort(compareFileNames);
const artifacts = Object.fromEntries(
  await Promise.all(
    artifactNames.map(async (fileName) => [
      fileName,
      await describeFile(fileName),
    ]),
  ),
);
const buildManifest = {
  name: packageJson.name,
  version: packageJson.version,
  fileListBase: "project-root",
  files: artifacts,
  npmFiles,
  releaseZipFiles,
  developmentSourceMapFiles,
};
await writeFile(
  path.join(DIST_DIR, "build-manifest.json"),
  `${JSON.stringify(buildManifest, null, 2)}\n`,
  "utf8",
);

for (const fileName of await readdir(DIST_DIR)) {
  const filePath = path.join(DIST_DIR, fileName);
  if ((await stat(filePath)).isFile()) await chmod(filePath, 0o644);
}

// Keep stdout available for npm pack --json during the prepack hook.
if (process.env.npm_config_json !== "true") {
  const names = Object.keys(artifacts).concat("build-manifest.json").sort(compareFileNames);
  console.log(`Built ${names.length} deterministic artifacts in dist/\n  ${names.join("\n  ")}`);
}
