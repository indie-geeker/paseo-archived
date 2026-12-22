import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ProviderFileItem } from "../shared/contracts";
import { computePathStats, isStrictlyInsideRoot } from "./paths";

export interface RawAgentPersistence {
  provider?: string;
  sessionId?: string;
  nativeHandle?: string;
  metadata?: Record<string, unknown>;
}

export interface ProviderSessionIndex {
  claudeBySessionId: Map<string, string[]>;
  codexBySessionId: Map<string, string[]>;
  piBySessionId: Map<string, string[]>;
}

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

async function indexDirectoryFiles(
  rootDir: string,
  targetMap: Map<string, string[]>,
  maxDepth: number,
  includeDirs = false,
): Promise<void> {
  if (!existsSync(rootDir)) return;
  const stack: Array<{ dir: string; depth: number }> = [{ dir: rootDir, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    let entries;
    try {
      entries = await fs.readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current.dir, entry.name);
      const matches = entry.name.match(UUID_PATTERN);
      if (entry.isDirectory()) {
        if (includeDirs && matches) {
          for (const id of matches) {
            const key = id.toLowerCase();
            const list = targetMap.get(key) ?? [];
            list.push(full);
            targetMap.set(key, list);
          }
        }
        if (current.depth < maxDepth) {
          stack.push({ dir: full, depth: current.depth + 1 });
        }
      } else if (entry.name.endsWith(".jsonl") && matches) {
        for (const id of matches) {
          const key = id.toLowerCase();
          const list = targetMap.get(key) ?? [];
          list.push(full);
          targetMap.set(key, list);
        }
      }
    }
  }
}

export async function buildProviderSessionIndex(): Promise<ProviderSessionIndex> {
  const home = os.homedir();
  const claudeBySessionId = new Map<string, string[]>();
  const codexBySessionId = new Map<string, string[]>();
  const piBySessionId = new Map<string, string[]>();

  await Promise.all([
    indexDirectoryFiles(path.join(home, ".claude", "projects"), claudeBySessionId, 2, true),
    indexDirectoryFiles(path.join(home, ".codex", "sessions"), codexBySessionId, 4, false),
    indexDirectoryFiles(path.join(home, ".pi", "agent", "sessions"), piBySessionId, 2, false),
  ]);

  return { claudeBySessionId, codexBySessionId, piBySessionId };
}

export function extractProviderSessionId(
  provider: string,
  persistence?: RawAgentPersistence | null,
  runtimeSessionId?: string | null,
): string | null {
  const rawProvider = provider.toLowerCase();
  const meta = persistence?.metadata;

  if (rawProvider === "antigravity") {
    const pluginPersist = meta?.pluginProviderPersistence as
      | { data?: { sessionId?: unknown } }
      | undefined;
    if (typeof pluginPersist?.data?.sessionId === "string" && pluginPersist.data.sessionId.trim()) {
      return pluginPersist.data.sessionId.trim();
    }
    const candidate = persistence?.sessionId ?? runtimeSessionId ?? "";
    if (candidate.startsWith("plugin:")) {
      try {
        const parsed = JSON.parse(candidate.slice("plugin:".length)) as {
          data?: { sessionId?: unknown };
        };
        if (typeof parsed?.data?.sessionId === "string" && parsed.data.sessionId.trim()) {
          return parsed.data.sessionId.trim();
        }
      } catch {
        // ignore malformed plugin payload
      }
    }
    const uuidMatch = candidate.match(UUID_PATTERN);
    return uuidMatch?.[0] ?? null;
  }

  const direct = persistence?.sessionId ?? runtimeSessionId ?? null;
  if (typeof direct === "string" && direct.trim()) {
    return direct.trim();
  }
  return null;
}

export async function resolveProviderSessionFiles(
  provider: string,
  persistence: RawAgentPersistence | null | undefined,
  runtimeSessionId: string | null | undefined,
  index: ProviderSessionIndex,
): Promise<{ sessionId: string | null; files: ProviderFileItem[]; totalBytes: number }> {
  const home = os.homedir();
  const rawProvider = provider.toLowerCase();
  const sessionId = extractProviderSessionId(rawProvider, persistence, runtimeSessionId);
  const candidatePaths = new Set<string>();

  if (rawProvider === "antigravity" && sessionId) {
    const brainRoot = path.join(home, ".gemini", "antigravity-cli", "brain");
    const brainDir = path.resolve(brainRoot, sessionId);
    if (isStrictlyInsideRoot(brainDir, brainRoot) && existsSync(brainDir)) {
      candidatePaths.add(brainDir);
    }
  } else if (rawProvider === "pi") {
    const piRoot = path.join(home, ".pi", "agent", "sessions");
    if (
      typeof persistence?.nativeHandle === "string" &&
      isStrictlyInsideRoot(persistence.nativeHandle, piRoot) &&
      existsSync(persistence.nativeHandle)
    ) {
      candidatePaths.add(path.resolve(persistence.nativeHandle));
    }
    if (sessionId) {
      for (const p of index.piBySessionId.get(sessionId.toLowerCase()) ?? []) {
        candidatePaths.add(p);
      }
    }
  } else if (rawProvider === "claude" && sessionId) {
    for (const p of index.claudeBySessionId.get(sessionId.toLowerCase()) ?? []) {
      candidatePaths.add(p);
    }
  } else if (rawProvider === "codex" && sessionId) {
    for (const p of index.codexBySessionId.get(sessionId.toLowerCase()) ?? []) {
      candidatePaths.add(p);
    }
  }

  const files: ProviderFileItem[] = [];
  let totalBytes = 0;
  for (const filePath of candidatePaths) {
    const stats = await computePathStats(filePath);
    if (!stats) continue;
    totalBytes += stats.sizeBytes;
    files.push({
      path: filePath,
      provider: rawProvider,
      kind: stats.kind,
      sizeBytes: stats.sizeBytes,
      exists: true,
    });
  }

  return { sessionId, files, totalBytes };
}
