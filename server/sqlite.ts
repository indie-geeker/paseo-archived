import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { execCommand } from "@getpaseo/plugin/server";
import { resolveSqliteCli } from "./paths";

export interface AgentTimelineStats {
  agentId: string;
  rowCount: number;
  estimatedBytes: number;
}

export interface TimelineSampleRow {
  seqStart: number;
  itemType: string;
  role: string | null;
  text: string;
}

export interface SqliteReadSnapshot {
  available: boolean;
  statsByAgentId: Map<string, AgentTimelineStats>;
  allScopeAgentIds: Set<string>;
  referencedTokens: Set<string>;
}

type NodeSqliteModule = {
  DatabaseSync: new (
    location: string,
    options?: { readOnly?: boolean; open?: boolean },
  ) => {
    prepare(sql: string): {
      all(...params: unknown[]): Record<string, unknown>[];
      run(...params: unknown[]): { changes: number };
    };
    exec(sql: string): void;
    close(): void;
  };
};

let cachedNodeSqlite: NodeSqliteModule | null | undefined;

async function tryLoadNodeSqlite(): Promise<NodeSqliteModule | null> {
  if (cachedNodeSqlite !== undefined) return cachedNodeSqlite;
  try {
    const specifier = `node:${"sqlite"}`;
    const mod = (await import(specifier)) as unknown as NodeSqliteModule;
    if (mod && typeof mod.DatabaseSync === "function") {
      cachedNodeSqlite = mod;
      return mod;
    }
  } catch {
    // Electron helper or older Node may not expose node:sqlite
  }
  cachedNodeSqlite = null;
  return null;
}

async function runSqliteCliJson<T extends Record<string, unknown>>(
  dbPath: string,
  sql: string,
  readOnly: boolean,
): Promise<T[]> {
  const cli = resolveSqliteCli();
  if (!cli) {
    throw new Error("sqlite3 binary not found");
  }
  const args = readOnly ? ["-readonly", "-json", dbPath, sql] : ["-json", dbPath, sql];
  const result = await execCommand(cli, args, { timeout: 20_000 });
  const trimmed = result.stdout.trim();
  if (!trimmed) return [];
  return JSON.parse(trimmed) as T[];
}

function extractAttachmentTokens(raw: string, into: Set<string>): void {
  const uploadMatches = raw.match(/upload_[a-f0-9-]{8,64}/gi);
  if (uploadMatches) {
    for (const m of uploadMatches) into.add(m.toLowerCase());
  }
  const attMatches = raw.match(/att_msg_[a-z0-9_-]{6,80}/gi);
  if (attMatches) {
    for (const m of attMatches) into.add(m.toLowerCase());
  }
  const hashMatches = raw.match(/[a-f0-9]{64}/gi);
  if (hashMatches) {
    for (const m of hashMatches) into.add(m.toLowerCase());
  }
}

export async function readSqliteSnapshot(dbPath: string): Promise<SqliteReadSnapshot> {
  const statsByAgentId = new Map<string, AgentTimelineStats>();
  const allScopeAgentIds = new Set<string>();
  const referencedTokens = new Set<string>();

  if (!existsSync(dbPath)) {
    return { available: false, statsByAgentId, allScopeAgentIds, referencedTokens };
  }

  const statsSql = `
    SELECT
      s.agent_id AS agent_id,
      COALESCE(r.row_count, 0) AS row_count,
      COALESCE(r.row_bytes, 0) + COALESCE(t.text_bytes, 0) AS est_bytes
    FROM timeline_scopes s
    LEFT JOIN (
      SELECT scope_id, COUNT(*) AS row_count, SUM(LENGTH(row)) AS row_bytes
      FROM timeline_rows
      GROUP BY scope_id
    ) r ON r.scope_id = s.id
    LEFT JOIN (
      SELECT scope_id, SUM(LENGTH(text_json)) AS text_bytes
      FROM timeline_text
      GROUP BY scope_id
    ) t ON t.scope_id = s.id
  `;

  const refsSql = `
    SELECT row AS payload FROM timeline_rows
    WHERE row LIKE '%upload_%' OR row LIKE '%att_msg_%' OR row LIKE '%paseo-attachments%' OR row LIKE '%desktop-attachments%'
    LIMIT 4000
  `;

  const nodeSqlite = await tryLoadNodeSqlite();
  if (nodeSqlite) {
    let db: InstanceType<NodeSqliteModule["DatabaseSync"]> | null = null;
    try {
      db = new nodeSqlite.DatabaseSync(dbPath, { readOnly: true });
      const rows = db.prepare(statsSql).all();
      for (const row of rows) {
        const agentId = String(row.agent_id ?? "");
        if (!agentId) continue;
        allScopeAgentIds.add(agentId);
        const existing = statsByAgentId.get(agentId) ?? {
          agentId,
          rowCount: 0,
          estimatedBytes: 0,
        };
        existing.rowCount += Number(row.row_count ?? 0);
        existing.estimatedBytes += Number(row.est_bytes ?? 0);
        statsByAgentId.set(agentId, existing);
      }

      const refRows = db.prepare(refsSql).all();
      for (const row of refRows) {
        if (typeof row.payload === "string") {
          extractAttachmentTokens(row.payload, referencedTokens);
        }
      }
      return { available: true, statsByAgentId, allScopeAgentIds, referencedTokens };
    } catch {
      // fall through to sqlite3 CLI
    } finally {
      try {
        db?.close();
      } catch {
        // ignore close error
      }
    }
  }

  try {
    const rows = await runSqliteCliJson<Record<string, unknown>>(dbPath, statsSql, true);
    for (const row of rows) {
      const agentId = String(row.agent_id ?? "");
      if (!agentId) continue;
      allScopeAgentIds.add(agentId);
      const existing = statsByAgentId.get(agentId) ?? {
        agentId,
        rowCount: 0,
        estimatedBytes: 0,
      };
      existing.rowCount += Number(row.row_count ?? 0);
      existing.estimatedBytes += Number(row.est_bytes ?? 0);
      statsByAgentId.set(agentId, existing);
    }

    const refRows = await runSqliteCliJson<Record<string, unknown>>(dbPath, refsSql, true);
    for (const row of refRows) {
      if (typeof row.payload === "string") {
        extractAttachmentTokens(row.payload, referencedTokens);
      }
    }
    return { available: true, statsByAgentId, allScopeAgentIds, referencedTokens };
  } catch {
    return { available: false, statsByAgentId, allScopeAgentIds, referencedTokens };
  }
}

function parseTimelineSampleText(rawRow: string, fallbackText: string | null): {
  role: string | null;
  text: string;
} {
  try {
    const parsed = JSON.parse(rawRow) as Record<string, unknown>;
    const type = typeof parsed.type === "string" ? parsed.type : null;
    const directText =
      typeof parsed.text === "string"
        ? parsed.text
        : typeof parsed.message === "string"
          ? parsed.message
          : typeof parsed.summary === "string"
            ? parsed.summary
            : typeof parsed.title === "string"
              ? parsed.title
              : null;
    if (directText && directText.trim()) {
      return { role: type, text: directText.trim() };
    }
    if (fallbackText) {
      try {
        const decoded = JSON.parse(fallbackText);
        if (typeof decoded === "string" && decoded.trim()) {
          return { role: type, text: decoded.trim() };
        }
      } catch {
        if (fallbackText.trim()) return { role: type, text: fallbackText.trim() };
      }
    }
    if (typeof parsed.name === "string") {
      return { role: type, text: `[${parsed.name}]` };
    }
    return { role: type, text: rawRow.slice(0, 240) };
  } catch {
    return { role: null, text: (fallbackText ?? rawRow).slice(0, 240) };
  }
}

export async function readAgentTimelineSamples(
  dbPath: string,
  agentId: string,
  limit = 10,
): Promise<{ totalRows: number; samples: TimelineSampleRow[] }> {
  if (!existsSync(dbPath)) return { totalRows: 0, samples: [] };
  const safeLimit = Math.max(1, Math.min(30, Math.floor(limit)));
  const escapedId = agentId.replace(/'/g, "''");

  const countSql = `
    SELECT COUNT(*) AS cnt
    FROM timeline_rows r
    JOIN timeline_scopes s ON s.id = r.scope_id
    WHERE s.agent_id = '${escapedId}' AND r.retired_by IS NULL
  `;
  const rowsSql = `
    SELECT
      r.seq_start AS seq_start,
      r.item_type AS item_type,
      r.row AS row_json,
      (
        SELECT GROUP_CONCAT(t.text_json, ' ')
        FROM timeline_text t
        WHERE t.scope_id = r.scope_id AND t.seq_start = r.seq_start
      ) AS text_joined
    FROM timeline_rows r
    JOIN timeline_scopes s ON s.id = r.scope_id
    WHERE s.agent_id = '${escapedId}' AND r.retired_by IS NULL
    ORDER BY r.seq_start ASC
    LIMIT ${safeLimit}
  `;

  const nodeSqlite = await tryLoadNodeSqlite();
  if (nodeSqlite) {
    let db: InstanceType<NodeSqliteModule["DatabaseSync"]> | null = null;
    try {
      db = new nodeSqlite.DatabaseSync(dbPath, { readOnly: true });
      const countRow = db.prepare(countSql).all()[0];
      const totalRows = Number(countRow?.cnt ?? 0);
      const rawRows = db.prepare(rowsSql).all();
      const samples = rawRows.map((row) => {
        const parsed = parseTimelineSampleText(
          String(row.row_json ?? ""),
          typeof row.text_joined === "string" ? row.text_joined : null,
        );
        return {
          seqStart: Number(row.seq_start ?? 0),
          itemType: String(row.item_type ?? "unknown"),
          role: parsed.role,
          text: parsed.text.slice(0, 500),
        };
      });
      return { totalRows, samples };
    } catch {
      // fall back to CLI
    } finally {
      try {
        db?.close();
      } catch {
        // ignore
      }
    }
  }

  try {
    const countRows = await runSqliteCliJson<Record<string, unknown>>(dbPath, countSql, true);
    const totalRows = Number(countRows[0]?.cnt ?? 0);
    const rawRows = await runSqliteCliJson<Record<string, unknown>>(dbPath, rowsSql, true);
    const samples = rawRows.map((row) => {
      const parsed = parseTimelineSampleText(
        String(row.row_json ?? ""),
        typeof row.text_joined === "string" ? row.text_joined : null,
      );
      return {
        seqStart: Number(row.seq_start ?? 0),
        itemType: String(row.item_type ?? "unknown"),
        role: parsed.role,
        text: parsed.text.slice(0, 500),
      };
    });
    return { totalRows, samples };
  } catch {
    return { totalRows: 0, samples: [] };
  }
}

export async function vacuumPaseoDb(
  dbPath: string,
  orphanScopeIds: readonly string[],
): Promise<{
  beforeBytes: number;
  afterBytes: number;
  reclaimedBytes: number;
  removedOrphanScopes: number;
}> {
  if (!existsSync(dbPath)) {
    return { beforeBytes: 0, afterBytes: 0, reclaimedBytes: 0, removedOrphanScopes: 0 };
  }

  const measureDbTotal = async (): Promise<number> => {
    let total = 0;
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        const st = await fs.stat(`${dbPath}${suffix}`);
        total += st.size;
      } catch {
        // ignore absent wal/shm
      }
    }
    return total;
  };

  const beforeBytes = await measureDbTotal();
  let removedOrphanScopes = 0;

  const validIds = orphanScopeIds.filter((id) => /^[a-zA-Z0-9_-]{4,128}$/.test(id));
  const nodeSqlite = await tryLoadNodeSqlite();

  if (nodeSqlite) {
    let db: InstanceType<NodeSqliteModule["DatabaseSync"]> | null = null;
    try {
      db = new nodeSqlite.DatabaseSync(dbPath, { readOnly: false });
      db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
      if (validIds.length > 0) {
        const stmt = db.prepare("DELETE FROM timeline_scopes WHERE agent_id = ?");
        for (const id of validIds) {
          const res = stmt.run(id);
          removedOrphanScopes += Number(res.changes ?? 0);
        }
      }
      db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
      const afterBytes = await measureDbTotal();
      return {
        beforeBytes,
        afterBytes,
        reclaimedBytes: Math.max(0, beforeBytes - afterBytes),
        removedOrphanScopes,
      };
    } finally {
      try {
        db?.close();
      } catch {
        // ignore
      }
    }
  }

  const cli = resolveSqliteCli();
  if (!cli) {
    throw new Error("Neither node:sqlite nor sqlite3 CLI is available to vacuum paseo.db");
  }
  const deleteSql =
    validIds.length > 0
      ? `DELETE FROM timeline_scopes WHERE agent_id IN (${validIds.map((id) => `'${id}'`).join(",")});`
      : "";
  const fullSql = `PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; ${deleteSql} PRAGMA wal_checkpoint(TRUNCATE); VACUUM;`;
  await execCommand(cli, [dbPath, fullSql], { timeout: 60_000 });
  removedOrphanScopes = validIds.length;
  const afterBytes = await measureDbTotal();
  return {
    beforeBytes,
    afterBytes,
    reclaimedBytes: Math.max(0, beforeBytes - afterBytes),
    removedOrphanScopes,
  };
}
