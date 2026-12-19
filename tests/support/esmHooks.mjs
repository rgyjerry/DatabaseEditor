// Node module hooks that let the tests import the editor's browser code (src/) directly:
// specifiers without an extension resolve like webpack's ("./x" -> "./x.js" or "./x/index.js"),
// JSON files load without an import attribute, and src/ files load as ES modules.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (!context.parentURL || !/^\.\.?(\/|$)/.test(specifier)) throw error;
    const base = new URL(specifier, context.parentURL).href.replace(/\/$/, "");
    for (const candidate of [`${base}.js`, `${base}/index.js`]) {
      if (fs.existsSync(fileURLToPath(candidate))) return nextResolve(candidate, context);
    }
    throw error;
  }
}

export async function load(url, context, nextLoad) {
  if (url.startsWith("file:") && url.includes("/src/")) {
    if (url.endsWith(".json")) {
      const text = fs.readFileSync(fileURLToPath(url), "utf8");
      return { format: "module", source: `export default ${text};`, shortCircuit: true };
    }
    if (url.endsWith(".js")) return nextLoad(url, { ...context, format: "module" });
  }
  return nextLoad(url, context);
}
