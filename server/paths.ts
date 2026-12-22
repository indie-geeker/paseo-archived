import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export function resolvePaseoHome(): string {
  const envHome = process.env.PASEO_HOME?.trim();
  if (envHome) {
    return path.resolve(expandTilde(envHome));
  }
  return path.join(os.homedir(), ".paseo");
}

export function expandTilde(input: string): string {
  if (input === "~") return os.homedir();
  if (input.startsWith("~/")) {
    return path.join(os.homedir(), input.slice(2));
  }
  return input;
}

export function resolvePaseoCli(): string | null {
  const candidates = [
    process.env.PASEO_CLI?.trim(),
    path.join(os.homedir(), ".local", "bin", "paseo"),
    "/Applications/Paseo.app/Contents/Resources/bin/paseo",
    "/opt/homebrew/bin/paseo",
    "/usr/local/bin/paseo",
  ].filter((v): v is string => Boolean(v));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return "paseo";
}

export function resolveSqliteCli(): string | null {
  const candidates = [
    "/usr/bin/sqlite3",
    "/opt/homebrew/bin/sqlite3",
    "/usr/local/bin/sqlite3",
    path.join(os.homedir(), "Library", "Android", "sdk", "platform-tools", "sqlite3"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return "sqlite3";
}

export function getAllowedCleanupRoots(paseoHome: string): string[] {
  const home = os.homedir();
  return [
    path.resolve(paseoHome, "paseo-attachments"),
    path.resolve(paseoHome, "desktop-attachments"),
    path.resolve(paseoHome, "uploads"),
    path.resolve(paseoHome, "creations"),
    path.resolve(paseoHome, "agent-requests"),
    path.resolve(home, ".gemini", "antigravity-cli", "brain"),
    path.resolve(home, ".claude", "projects"),
    path.resolve(home, ".codex", "sessions"),
    path.resolve(home, ".pi", "agent", "sessions"),
  ];
}

export function isStrictlyInsideRoot(targetPath: string, rootPath: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRoot = path.resolve(rootPath);
  if (resolvedTarget === resolvedRoot) return false;
  const relative = path.relative(resolvedRoot, resolvedTarget);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export function assertSafeCleanupTarget(targetPath: string, paseoHome: string): string {
  const resolved = path.resolve(targetPath);
  const roots = getAllowedCleanupRoots(paseoHome);
  const allowed = roots.some((root) => isStrictlyInsideRoot(resolved, root));
  if (!allowed) {
    throw new Error(`Refused to remove path outside allowed session/artifact roots: ${resolved}`);
  }
  return resolved;
}

export async function computePathStats(
  targetPath: string,
): Promise<{ sizeBytes: number; fileCount: number; kind: "file" | "directory" } | null> {
  try {
    const stat = await fs.lstat(targetPath);
    if (!stat.isDirectory()) {
      return { sizeBytes: stat.size, fileCount: 1, kind: "file" };
    }
    let sizeBytes = 0;
    let fileCount = 0;
    const stack: string[] = [targetPath];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      let entries;
      try {
        entries = await fs.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const full = path.join(current, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          stack.push(full);
        } else {
          try {
            const st = await fs.lstat(full);
            sizeBytes += st.size;
            fileCount += 1;
          } catch {
            // ignore vanishing files
          }
        }
      }
    }
    return { sizeBytes, fileCount, kind: "directory" };
  } catch {
    return null;
  }
}

export async function safeRemovePath(
  targetPath: string,
  mode: "trash" | "permanent",
  paseoHome: string,
): Promise<{ reclaimedBytes: number; destination: string | null }> {
  const resolved = assertSafeCleanupTarget(targetPath, paseoHome);
  const stats = await computePathStats(resolved);
  if (!stats) {
    return { reclaimedBytes: 0, destination: null };
  }

  if (mode === "permanent") {
    await fs.rm(resolved, { recursive: true, force: true });
    return { reclaimedBytes: stats.sizeBytes, destination: null };
  }

  const trashRoot =
    process.platform === "darwin"
      ? path.join(os.homedir(), ".Trash")
      : path.join(paseoHome, "plugin-data", "paseo-archived", "trash");
  await fs.mkdir(trashRoot, { recursive: true });

  const base = path.basename(resolved);
  const suffix = `paseo-vault-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const destination = path.join(trashRoot, `${base}.${suffix}`);

  try {
    await fs.rename(resolved, destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "EXDEV") {
      await fs.cp(resolved, destination, { recursive: true, force: true });
      await fs.rm(resolved, { recursive: true, force: true });
    } else {
      throw error;
    }
  }

  return { reclaimedBytes: stats.sizeBytes, destination };
}
