/**
 * What a bundled pi half imports. pi supplies its own packages and TypeBox, so the build leaves
 * them out of the bundle, and asks an extension to declare them as peers. The build refuses a plugin
 * that does not (build.ts), and so does the npm step (npm.ts), which reads releases made before that.
 */
import { isBuiltin } from "node:module";

/** The packages a bundled module imports, by name; node's own are left out. */
export function importsOf(code: string): string[] {
  const names = [
    ...code.matchAll(/^(?:(?:import|export)\b[^"'\n]*|\}\s*from\s*)["']([^"'\n]+)["'];?$/gm),
  ]
    .map((m) => m[1] as string)
    .filter((name) => !isBuiltin(name) && !/^[./]/.test(name))
    .map((name) =>
      name
        .split("/")
        .slice(0, name.startsWith("@") ? 2 : 1)
        .join("/"),
    );
  return [...new Set(names)].sort();
}

/** The packages a bundle imports that its package.json does not declare as peers. */
export const undeclaredImports = (code: string, peers: Record<string, string> = {}): string[] =>
  importsOf(code).filter((name) => !(name in peers));
