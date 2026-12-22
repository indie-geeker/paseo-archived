import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { InventorySnapshot } from "../shared/contracts";
import { buildDeletePreview } from "./actions";
import { assertSafeCleanupTarget, isStrictlyInsideRoot } from "./paths";
import { extractProviderSessionId } from "./providers";

test("isStrictlyInsideRoot allows nested files and rejects root itself or traversal", () => {
  const root = "/tmp/paseo-test/paseo-attachments";
  assert.equal(isStrictlyInsideRoot("/tmp/paseo-test/paseo-attachments/file.png", root), true);
  assert.equal(isStrictlyInsideRoot(root, root), false);
  assert.equal(isStrictlyInsideRoot("/tmp/paseo-test/paseo-attachments/../config.json", root), false);
  assert.equal(isStrictlyInsideRoot("/tmp/projects/demo-app", root), false);
});

test("assertSafeCleanupTarget permits allowed Paseo/provider paths and blocks project repos", () => {
  const fakeHome = path.join(os.homedir(), ".paseo");
  const okAttachment = path.join(fakeHome, "paseo-attachments", "sample.png");
  const okBrain = path.join(os.homedir(), ".gemini", "antigravity-cli", "brain", "session-123");
  assert.equal(assertSafeCleanupTarget(okAttachment, fakeHome), path.resolve(okAttachment));
  assert.equal(assertSafeCleanupTarget(okBrain, fakeHome), path.resolve(okBrain));

  assert.throws(() => {
    assertSafeCleanupTarget(path.join(fakeHome, "config.json"), fakeHome);
  });
  assert.throws(() => {
    assertSafeCleanupTarget(path.join(os.homedir(), "projects", "demo-app"), fakeHome);
  });
  assert.throws(() => {
    assertSafeCleanupTarget(path.join(os.homedir(), ".gemini", "antigravity-cli", "brain"), fakeHome);
  });
});

test("extractProviderSessionId parses antigravity plugin payload and standard providers", () => {
  const agId = extractProviderSessionId("antigravity", {
    provider: "antigravity",
    sessionId: 'plugin:{"version":1,"data":{"sessionId":"11111111-2222-3333-4444-555555555555"}}',
  });
  assert.equal(agId, "11111111-2222-3333-4444-555555555555");

  const agMetaId = extractProviderSessionId("antigravity", {
    metadata: {
      pluginProviderPersistence: {
        version: 1,
        data: { sessionId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" },
      },
    },
  });
  assert.equal(agMetaId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");

  const claudeId = extractProviderSessionId("claude", {
    sessionId: "99999999-8888-7777-6666-555555555555",
  });
  assert.equal(claudeId, "99999999-8888-7777-6666-555555555555");
});

test("buildDeletePreview skips running agents and detects orphaned empty parent workspaces", () => {
  const snapshot: InventorySnapshot = {
    generatedAt: new Date().toISOString(),
    paseoHome: "/tmp/.paseo",
    paseoCliAvailable: true,
    sqliteAvailable: true,
    summary: {
      totalWorkspaces: 1,
      activeWorkspaces: 1,
      archivedWorkspaces: 0,
      emptyActiveWorkspaces: 1,
      quietActiveWorkspaces: 0,
      totalAgents: 2,
      activeAgents: 1,
      archivedAgents: 1,
      runningAgents: 1,
      orphanTimelineScopes: 0,
      orphanFileCount: 0,
      orphanFilesBytes: 0,
      paseoDbBytes: 1024,
      paseoDbWalBytes: 0,
      totalPaseoDataBytes: 2048,
      archivedAgentsEstimatedBytes: 500,
      archivedAgentsProviderBytes: 1000,
    },
    projects: [],
    providers: ["antigravity"],
    workspaces: [
      {
        workspaceId: "wks_demo_1",
        projectId: "prj_demo_1",
        projectName: "demo-app",
        title: "Sample empty workspace",
        displayName: "main",
        cwd: "/tmp/projects/demo-app",
        kind: "local_checkout",
        branch: "main",
        isPaseoOwnedWorktree: false,
        isPaseoOwnedDirectory: false,
        background: false,
        createdAt: null,
        updatedAt: null,
        archivedAt: null,
        isArchived: false,
        activeAgentCount: 0,
        archivedAgentCount: 1,
        runningAgentCount: 0,
        totalTimelineRows: 10,
        estimatedBytes: 500,
        providerTotalBytes: 1000,
        isEmpty: true,
        isQuiet: false,
        lastActivityAt: null,
        agents: [],
      },
    ],
    agents: [
      {
        id: "agent-archived",
        shortId: "agent-a",
        title: "Archived session",
        provider: "antigravity",
        model: "gemini-4-neon",
        status: "closed",
        workspaceId: "wks_demo_1",
        workspaceName: "Sample empty workspace",
        workspaceArchived: false,
        projectId: "prj_demo_1",
        projectName: "demo-app",
        cwd: "/tmp/projects/demo-app",
        createdAt: null,
        updatedAt: null,
        lastActivityAt: null,
        archivedAt: "2026-01-01T00:00:00.000Z",
        isArchived: true,
        isRunning: false,
        jsonPath: "/tmp/.paseo/agents/demo-app/agent-archived.json",
        jsonSizeBytes: 200,
        timelineRows: 10,
        timelineEstimatedBytes: 300,
        providerSessionId: "brain-1",
        providerFiles: [
          {
            path: "/tmp/example-home/.gemini/antigravity-cli/brain/brain-1",
            provider: "antigravity",
            kind: "directory",
            sizeBytes: 1000,
            exists: true,
          },
        ],
        providerTotalBytes: 1000,
      },
      {
        id: "agent-running",
        shortId: "agent-r",
        title: "Running session",
        provider: "antigravity",
        model: "gemini-4-neon",
        status: "running",
        workspaceId: "wks_demo_1",
        workspaceName: "Sample empty workspace",
        workspaceArchived: false,
        projectId: "prj_demo_1",
        projectName: "demo-app",
        cwd: "/tmp/projects/demo-app",
        createdAt: null,
        updatedAt: null,
        lastActivityAt: null,
        archivedAt: null,
        isArchived: false,
        isRunning: true,
        jsonPath: "/tmp/.paseo/agents/demo-app/agent-running.json",
        jsonSizeBytes: 200,
        timelineRows: 5,
        timelineEstimatedBytes: 100,
        providerSessionId: null,
        providerFiles: [],
        providerTotalBytes: 0,
      },
    ],
    diskBuckets: [],
    orphanScopeIds: [],
    orphanFiles: [],
  };

  const preview = buildDeletePreview(
    {
      agentIds: ["agent-archived", "agent-running"],
      workspaceIdsToArchive: ["wks_demo_1"],
      includeProviderFiles: true,
      deleteMode: "trash",
    },
    snapshot,
  );

  assert.equal(preview.deletableAgents.length, 1);
  assert.equal(preview.deletableAgents[0]?.id, "agent-archived");
  assert.equal(preview.skippedAgents.length, 1);
  assert.equal(preview.skippedAgents[0]?.id, "agent-running");
  assert.equal(preview.workspacesToArchive.length, 1);
  assert.equal(preview.orphanedParentWorkspaces.length, 0);
  assert.equal(preview.providerPaths.length, 1);
  assert.equal(preview.estimatedPaseoBytes, 500);
  assert.equal(preview.estimatedProviderBytes, 1000);

  const agentOnlyPreview = buildDeletePreview(
    {
      agentIds: ["agent-archived"],
      workspaceIdsToArchive: [],
      includeProviderFiles: false,
      deleteMode: "trash",
    },
    snapshot,
  );
  assert.equal(agentOnlyPreview.orphanedParentWorkspaces.length, 1);
  assert.equal(agentOnlyPreview.orphanedParentWorkspaces[0]?.workspaceId, "wks_demo_1");
});
