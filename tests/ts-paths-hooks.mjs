// Lets node run the app's own files in a test: "@/lib/x" means src/lib/x, and an import with no extension finds the .ts file.
// Registered by tests/register-ts-paths.mjs (see the "test" script in package.json).
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const withExt = (p) => ["", ".ts", ".tsx", "/index.ts"].map((e) => p + e).find((f) => /\.\w+$/.test(f) && existsSync(f));

export async function resolve(specifier, context, nextResolve) {
  let base = null;
  if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL && !/\.\w+$/.test(specifier)) {
    base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
  }
  const found = base && withExt(base);
  return found ? { url: pathToFileURL(found).href, shortCircuit: true } : nextResolve(specifier, context);
}
