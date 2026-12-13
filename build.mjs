import { build } from "esbuild";
import { mkdir, cp, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const manifest = JSON.parse(await readFile("plugin.json", "utf8"));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
if (manifest.name !== pkg.name || manifest.version !== pkg.version) {
  throw new Error("Keep plugin.json and package.json in sync");
}

await mkdir("dist", { recursive: true });
const result = await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  external: ["siyuan"],
  platform: "browser",
  target: "es2022",
  format: "cjs",
  outfile: "dist/index.js",
  minify: true,
  legalComments: "eof",
  metafile: true,
});

// Ship the license text for each dependency that esbuild included.
const notices = new Map();
for (const source of Object.keys(result.metafile.inputs)) {
  const folder = source.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
  if (!folder || notices.has(folder)) continue;
  const { name, version } = JSON.parse(
    await readFile(folder + "/package.json", "utf8"),
  );
  const license = await readFile(folder + "/license", "utf8");
  notices.set(folder, name + " " + version + "\n\n" + license.trim());
}
await writeFile(
  "dist/THIRD_PARTY_NOTICES.txt",
  [...notices.values()].sort().join("\n\n") + "\n",
);

// Keep the archive independent of old builds or untracked files in dist/.
const files = ["index.js", "THIRD_PARTY_NOTICES.txt"];
for (const path of [
  "plugin.json",
  "LICENSE",
  "README.md",
  "README.zh-CN.md",
  "icon.png",
  "preview.png",
  "src/i18n/en.json",
  "src/i18n/zh-CN.json",
  "src/index.css",
  "docs/images/share-en.png",
  "docs/images/manage-en.png",
  "docs/images/share-zh-CN.png",
  "docs/images/manage-zh-CN.png",
]) {
  const target = path.replace(/^src\//, "");
  await cp(path, "dist/" + target);
  files.push(target);
}
execFileSync("python3", [
  "-c",
  `
import pathlib, sys, zipfile
with zipfile.ZipFile('package.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for name in sorted(sys.argv[1:]):
        archive.writestr(zipfile.ZipInfo(name), pathlib.Path('dist',name).read_bytes(),
                         compress_type=zipfile.ZIP_DEFLATED)
`,
  ...files,
]);
