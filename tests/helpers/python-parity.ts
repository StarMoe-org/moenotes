import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export interface PythonParityEnv {
  pythonExe: string;
  assetsRoot: string;
}

const cache = new Map<string, PythonParityEnv | null>();

/**
 * Locate a Python interpreter and a moenotes-assets checkout that can import the
 * given module (e.g. "updater.story_motion_packs").
 *
 * Overrides (when set, used exclusively so missing paths cleanly disable parity):
 * - MOENOTES_PYTHON: Python executable path
 * - MOENOTES_ASSETS_WORKTREE / MOENOTES_ASSETS_ROOT: moenotes-assets checkout path
 */
export function findPythonParity(moduleName: string): PythonParityEnv | null {
  if (cache.has(moduleName)) return cache.get(moduleName)!;

  const explicitPython = process.env.MOENOTES_PYTHON?.trim();
  const explicitRoot = (process.env.MOENOTES_ASSETS_WORKTREE || process.env.MOENOTES_ASSETS_ROOT)?.trim();

  const roots = (explicitRoot
    ? [explicitRoot]
    : [
        resolve(process.cwd(), "../moenotes-assets"),
        resolve(process.cwd(), "../../moenotes-assets"),
        resolve(process.cwd(), "../../../moenotes-assets"),
      ]).filter((root, index, list) => list.indexOf(root) === index && existsSync(resolve(root, "updater")));

  const pythons = (explicitPython
    ? [explicitPython]
    : [
        "python3",
        "python",
        ...(process.platform === "win32"
          ? [
              resolve(homedir(), "AppData/Local/Programs/Python/Python313/python.exe"),
              resolve(homedir(), "AppData/Local/Programs/Python/Python312/python.exe"),
              resolve(homedir(), "AppData/Local/Programs/Python/Python311/python.exe"),
            ]
          : []),
      ]).filter((exe, index, list) => list.indexOf(exe) === index);

  let found: PythonParityEnv | null = null;
  for (const assetsRoot of roots) {
    for (const pythonExe of pythons) {
      const result = spawnSync(pythonExe, ["-B", "-c", `import ${moduleName}`], {
        cwd: assetsRoot,
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: assetsRoot },
        stdio: "ignore",
        timeout: 15_000,
      });
      if (!result.error && result.status === 0) {
        found = { pythonExe, assetsRoot };
        break;
      }
    }
    if (found) break;
  }

  cache.set(moduleName, found);
  return found;
}
