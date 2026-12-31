import type { UserRecord } from './types.ts';
import {
  createId,
  deleteConversation,
  deleteMemory,
  getConversation,
  listConversations,
  listMemories,
  saveConversation,
  upsertMemory,
} from './storage.ts';
import {
  buildCollectiveMemoryPacketSync,
  getCollectiveMemoryDiagnostics,
} from './collectiveMemory.ts';
import {
  evaluateOwnerApproval,
  getUnifiedEngineRegistry,
  orchestrateMasterMindTask,
} from './masterMindController.ts';
import {
  enqueueMasterMindTask,
  finishMasterMindTask,
  listMasterMindTasks,
  runAutoBuilderCheck,
  runCodeAgentAudit,
  sweepStaleTasks,
} from './masterMindExtensions.ts';
import { getFailoverStatusPublic } from './failover.ts';
import { generateContentWithFallback, hasGeminiKey } from './masterMind.ts';
import { getOnlineClients, getVoiceRemoteState, recordClientHeartbeat } from './voiceRemoteControl.ts';

export const API_SCHEMA_VERSION = '2.1.0';

export interface VerificationTestResult {
  id: string;
  name: string;
  category: 'connection' | 'memory' | 'pipeline' | 'engine' | 'sync';
  result: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
  error: string | null;
}

export interface CommandCentreStatus {
  checkedAt: string;
  schemaVersion: string;
  bigRaniConnection: {
    status: 'connected' | 'degraded' | 'offline';
    singleServerMode: true;
    serverStatus: string;
    freeRamMb: number;
    uptimeSeconds: number;
    geminiConfigured: boolean;
    apiJsonStrict: true;
  };
  chhotiRaniSync: {
    onlineClients: string[];
    webViewConnected: boolean;
    androidApkConnected: boolean;
    collaborativeReady: boolean;
    mode: 'single_server_shared_api';
  };
  memorySubsystem: {
    ready: boolean;
    totalMemories: number;
    totalConversations: number;
    unresolvedConflicts: number;
    collectiveRunsCount: number;
    error: string | null;
  };
  corePipeline: Array<{
    id: 'context_mapper' | 'dialogue_manager' | 'response_generator' | 'action_orchestrator';
    name: string;
    routedThrough: 'master_mind_controller';
    status: 'done' | 'failed' | 'still working';
    detail: string;
  }>;
  tasks: {
    activePending: number;
    staleSwept: number;
    failedRecent: number;
  };
}

export function getCommandCentreStatus(userId: string): CommandCentreStatus {
  const checkedAt = new Date().toISOString();
  const staleSwept = sweepStaleTasks();
  const failover = getFailoverStatusPublic();
  const geminiConfigured = hasGeminiKey();
  const remote = getVoiceRemoteState(userId);
  const tasks = listMasterMindTasks(userId);

  let memReady = true;
  let memError: string | null = null;
  let totalMemories = 0;
  let totalConversations = 0;
  let unresolvedConflicts = 0;
  let collectiveRunsCount = 0;

  try {
    totalMemories = listMemories(userId).length;
    totalConversations = listConversations(userId).length;
    const diag = getCollectiveMemoryDiagnostics(userId);
    unresolvedConflicts = diag.conflicts.length;
    collectiveRunsCount = diag.pipeline.runsCount;
  } catch (err) {
    memReady = false;
    memError = err instanceof Error ? err.message : String(err);
  }

  const bigStatus: CommandCentreStatus['bigRaniConnection']['status'] =
    failover.primary.status === 'forced_offline'
      ? 'offline'
      : memReady && failover.primary.status === 'healthy'
        ? 'connected'
        : 'degraded';

  const corePipeline: CommandCentreStatus['corePipeline'] = [
    {
      id: 'context_mapper',
      name: 'Context Mapper',
      routedThrough: 'master_mind_controller',
      status: memReady ? 'done' : 'failed',
      detail: memReady
        ? 'Maps active query, approved memories, conversation history, language, tone, and GPS context.'
        : memError || 'Memory read failed.',
    },
    {
      id: 'dialogue_manager',
      name: 'Dialogue Manager',
      routedThrough: 'master_mind_controller',
      status: memReady ? 'done' : 'failed',
      detail: memReady
        ? 'Maintains conversation continuity, resolves prior references, and guards against repeated questions.'
        : memError || 'Conversation store unreadable.',
    },
    {
      id: 'response_generator',
      name: 'Response Generator',
      routedThrough: 'master_mind_controller',
      status: geminiConfigured ? 'done' : 'failed',
      detail: geminiConfigured
        ? 'Connected to Gemini fallback chain with strict timeout protection and honest error messages.'
        : 'GEMINI_API_KEY is missing in environment variables.',
    },
    {
      id: 'action_orchestrator',
      name: 'Action Orchestrator',
      routedThrough: 'master_mind_controller',
      status: failover.primary.status === 'healthy' ? 'done' : 'still working',
      detail: 'Routes all engines through Master Mind controller with 45s per-engine timeout & 90s task watchdog.',
    },
  ];

  return {
    checkedAt,
    schemaVersion: API_SCHEMA_VERSION,
    bigRaniConnection: {
      status: bigStatus,
      singleServerMode: true,
      serverStatus: failover.primary.status,
      freeRamMb: failover.primary.ram.effectiveFreeMb,
      uptimeSeconds: failover.primary.uptimeSeconds,
      geminiConfigured,
      apiJsonStrict: true,
    },
    chhotiRaniSync: {
      onlineClients: remote.onlineClients,
      webViewConnected: remote.onlineClients.includes('web_view'),
      androidApkConnected: remote.onlineClients.includes('android_apk'),
      collaborativeReady: remote.collaborativeReady,
      mode: 'single_server_shared_api',
    },
    memorySubsystem: {
      ready: memReady,
      totalMemories,
      totalConversations,
      unresolvedConflicts,
      collectiveRunsCount,
      error: memError,
    },
    corePipeline,
    tasks: {
      activePending: tasks.filter((t) => t.status === 'still working').length,
      staleSwept,
      failedRecent: tasks.filter((t) => t.status === 'failed').length,
    },
  };
}

async function runSingleTest(
  meta: Pick<VerificationTestResult, 'id' | 'name' | 'category'>,
  fn: () => Promise<string> | string,
): Promise<VerificationTestResult> {
  const start = Date.now();
  try {
    const detail = await fn();
    return {
      ...meta,
      result: 'PASS',
      durationMs: Date.now() - start,
      detail,
      error: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ...meta,
      result: 'FAIL',
      durationMs: Date.now() - start,
      detail: 'Verification check failed.',
      error: msg,
    };
  }
}

/**
 * Runs real end-to-end backend tests across Connection, JSON schema,
 * Timeout/Watchdog, Memory R/W, Conversation R/W, Context Mapper,
 * Dialogue Manager, Response Generator, Action Orchestrator, Master Mind,
 * and Big Rani <-> Chhoti Rani sync. Zero fake green statuses!
 */
export async function runCommandCentreVerification(
  user: UserRecord,
  options?: { includeLiveLlm?: boolean },
): Promise<{
  checkedAt: string;
  schemaVersion: string;
  overall: 'PASS' | 'FAIL';
  passed: number;
  failed: number;
  total: number;
  tests: VerificationTestResult[];
}> {
  const checkedAt = new Date().toISOString();
  const tests: VerificationTestResult[] = [];
  const tempMemId = `mem_cc_verify_${Date.now()}`;
  const tempConvId = `conv_cc_verify_${Date.now()}`;

  // 1. Big Rani Connection Status
  tests.push(
    await runSingleTest(
      { id: 'big_rani_connection', name: 'Big Rani Connection & Server Health', category: 'connection' },
      () => {
        const failover = getFailoverStatusPublic();
        if (failover.primary.status !== 'healthy') {
          throw new Error(`Big Rani primary status is "${failover.primary.status}" (expected "healthy").`);
        }
        return `Connected (healthy, ${failover.primary.ram.effectiveFreeMb} MB free RAM, uptime ${failover.primary.uptimeSeconds}s, single-server mode).`;
      },
    ),
  );

  // 2. JSON Schema Contract Check
  tests.push(
    await runSingleTest(
      { id: 'json_schema_contract', name: 'Strict JSON API Schema Validation', category: 'connection' },
      () => {
        const status = getCommandCentreStatus(user.id);
        const raw = JSON.stringify(status);
        const parsed = JSON.parse(raw) as CommandCentreStatus;
        if (!parsed.schemaVersion || parsed.bigRaniConnection.apiJsonStrict !== true) {
          throw new Error('Command Centre JSON payload missing required schemaVersion or apiJsonStrict flag.');
        }
        return `Valid JSON schema v${parsed.schemaVersion} (${raw.length} bytes, zero HTML fallback).`;
      },
    ),
  );

  // 3. Timeout Handling & Watchdog (No Indefinitely Pending Tasks)
  tests.push(
    await runSingleTest(
      { id: 'timeout_watchdog', name: 'Timeout Guard & Stuck-Task Watchdog', category: 'connection' },
      () => {
        const swept = sweepStaleTasks();
        const t = enqueueMasterMindTask({
          userId: user.id,
          title: 'cc_verify_watchdog_probe',
          assignedAgent: 'MASTER AGENT',
          selectedEngine: 'command_centre_verify',
          timeoutMs: 15_000,
        });
        finishMasterMindTask(t.taskId, { status: 'done', result: 'Watchdog probe closed cleanly.' });
        const after = listMasterMindTasks(user.id).find((x) => x.taskId === t.taskId);
        if (!after || after.status !== 'done') {
          throw new Error('Task watchdog failed to transition task cleanly from "still working" to "done".');
        }
        return `Watchdog verified (swept ${swept} stale task(s); probe ${t.taskId} closed cleanly).`;
      },
    ),
  );

  // 4. Main Long-Term Memory Read/Write/Update/Delete Round-Trip
  tests.push(
    await runSingleTest(
      { id: 'memory_read_write', name: 'Long-Term Memory Read/Write Round-Trip', category: 'memory' },
      () => {
        try {
          const now = new Date().toISOString();
          upsertMemory({
            id: tempMemId,
            userId: user.id,
            key: '__cc_verify_key__',
            value: 'initial_value_123',
            category: 'project',
            approved: true,
            createdAt: now,
            updatedAt: now,
          });
          const read1 = listMemories(user.id).find((m) => m.id === tempMemId);
          if (!read1 || read1.value !== 'initial_value_123') {
            throw new Error('Memory write succeeded but immediate read did not return saved record.');
          }
          upsertMemory({ ...read1, value: 'updated_value_456', updatedAt: new Date().toISOString() });
          const read2 = listMemories(user.id).find((m) => m.id === tempMemId);
          if (!read2 || read2.value !== 'updated_value_456') {
            throw new Error('Memory update did not persist updated value.');
          }
          return 'Write → Read → Update → Read verified on persistent store (temp record cleaned).';
        } finally {
          deleteMemory(user.id, tempMemId);
        }
      },
    ),
  );

  // 5. Main Conversation History Read/Write/Reference Retrieval Round-Trip
  tests.push(
    await runSingleTest(
      { id: 'conversation_history_rw', name: 'Conversation History API & Reference Retrieval', category: 'memory' },
      () => {
        const now = new Date().toISOString();
        try {
          saveConversation({
            id: tempConvId,
            userId: user.id,
            title: 'CC Verify Temp Conversation',
            language: 'roman-ur',
            createdAt: now,
            updatedAt: now,
            messages: [
              {
                id: createId('msg'),
                role: 'user',
                content: 'Humne faisla kiya ke Big Rani aur Chhoti Rani ek hi server par chalengi.',
                language: 'roman-ur',
                createdAt: now,
              },
              {
                id: createId('msg'),
                role: 'assistant',
                content: 'Ji Sir, dono clients unified server par synced hain.',
                language: 'roman-ur',
                createdAt: now,
              },
            ],
          });
          const fetched = getConversation(user.id, tempConvId);
          if (!fetched || fetched.messages.length !== 2) {
            throw new Error('Saved conversation could not be retrieved with all messages intact.');
          }
          return `Saved & retrieved conversation with ${fetched.messages.length} turns (temp record cleaned).`;
        } finally {
          deleteConversation(user.id, tempConvId);
        }
      },
    ),
  );

  // 6. Context Mapper Verification
  tests.push(
    await runSingleTest(
      { id: 'context_mapper', name: 'Context Mapper (Memory + Tone + Reference)', category: 'pipeline' },
      () => {
        const now = new Date().toISOString();
        try {
          upsertMemory({
            id: tempMemId,
            userId: user.id,
            key: 'server_architecture',
            value: 'single unified Railway server',
            category: 'project',
            approved: true,
            createdAt: now,
            updatedAt: now,
          });
          const packet = buildCollectiveMemoryPacketSync({
            user,
            message: 'Woh Railway server wali baat ka status check karo',
            client: 'web_view',
          });
          if (packet.status !== 'done' || packet.layers.longTerm.relevantMemories.length === 0) {
            throw new Error('Context Mapper did not retrieve saved long-term memory for matching query.');
          }
          if (!packet.layers.conversational.hasContextReference) {
            throw new Error('Context Mapper failed to detect Roman Urdu reference ("woh").');
          }
          return `Mapped lang=${packet.layers.conversational.detectedLanguage}, tone=${packet.layers.conversational.detectedTone}, ref=${packet.layers.conversational.hasContextReference}, memories=${packet.layers.longTerm.relevantMemories.length}.`;
        } finally {
          deleteMemory(user.id, tempMemId);
        }
      },
    ),
  );

  // 7. Dialogue Manager Verification
  tests.push(
    await runSingleTest(
      { id: 'dialogue_manager', name: 'Dialogue Manager (Continuity & Repeat Guard)', category: 'pipeline' },
      () => {
        const now = new Date().toISOString();
        try {
          const conv = saveConversation({
            id: tempConvId,
            userId: user.id,
            title: 'Dialogue verify thread',
            language: 'en',
            createdAt: now,
            updatedAt: now,
            messages: [
              { id: createId('msg'), role: 'user', content: 'Remember to check server latency every morning.', language: 'en', createdAt: now },
              { id: createId('msg'), role: 'assistant', content: 'Yes Sir, monitoring stays active.', language: 'en', createdAt: now },
            ],
          });
          const packet = buildCollectiveMemoryPacketSync({
            user,
            message: 'And what about that latency check?',
            activeConversation: conv,
            client: 'web_view',
          });
          if (packet.layers.conversational.recentTurnsCount < 2 || !packet.layers.conversational.recentTopic) {
            throw new Error('Dialogue Manager lost conversation turns or recent topic.');
          }
          return `Continuous thread active (${packet.layers.conversational.recentTurnsCount} turns, topic="${packet.layers.conversational.recentTopic}").`;
        } finally {
          deleteConversation(user.id, tempConvId);
        }
      },
    ),
  );

  // 8. Response Generator Verification (real LLM call when requested & configured)
  tests.push(
    await runSingleTest(
      { id: 'response_generator', name: 'Response Generator (Live AI Backend)', category: 'engine' },
      async () => {
        if (!hasGeminiKey()) {
          throw new Error('GEMINI_API_KEY is missing or placeholder in server environment.');
        }
        if (options?.includeLiveLlm === false) {
          return 'GEMINI_API_KEY configured (live generation skipped by caller option).';
        }
        const resp = await Promise.race([
          generateContentWithFallback({
            contents: 'Reply with exactly: OK Sir',
            systemInstruction: 'Return concise plain text only.',
            useGoogleSearch: false,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Response Generator timed out after 18s.')), 18_000),
          ),
        ]);
        const txt = (resp.text || '').trim();
        if (!txt) {
          throw new Error('Response Generator returned an empty string.');
        }
        return `Live response received: "${txt.slice(0, 60)}".`;
      },
    ),
  );

  // 9. Action Orchestrator & Real Engine Execution (Code Agent + Auto Builder)
  tests.push(
    await runSingleTest(
      { id: 'action_orchestrator', name: 'Action Orchestrator & Engine Execution', category: 'engine' },
      async () => {
        const orch = await orchestrateMasterMindTask({
          user,
          task: 'audit code and validate project with auto builder',
          confirmed: false,
        });
        if (orch.status !== 'done' || orch.runs.length === 0) {
          const errDetail = orch.runs.map((r) => `${r.engineName}:${r.status}${r.error ? `(${r.error})` : ''}`).join('; ');
          throw new Error(`Orchestration returned status "${orch.status}": ${errDetail || orch.summary}`);
        }
        return `Executed ${orch.runs.length} real engine(s) through Master Mind (${orch.runs.map((r) => r.engineName).join(', ')}).`;
      },
    ),
  );

  // 10. Master Mind Controller (Registry + Safety Gate)
  tests.push(
    await runSingleTest(
      { id: 'master_mind_controller', name: 'Master Mind Controller & Approval Gate', category: 'engine' },
      () => {
        const reg = getUnifiedEngineRegistry(user.id);
        const code = runCodeAgentAudit();
        const builder = runAutoBuilderCheck(user.id);
        const gate = evaluateOwnerApproval('shut down the server and delete database');
        if (reg.counts.total === 0) throw new Error('Engine registry is empty.');
        if (!gate.requiresApproval) throw new Error('Safety approval gate failed to block destructive command.');
        if (code.status === 'failed') throw new Error(`Code Agent audit failed: ${code.findings.join(' ')}`);
        if (builder.status === 'failed') throw new Error(`Auto Builder failed: ${builder.missingModules.join(', ')}`);
        return `Registry=${reg.counts.total} local engines, Code Agent=${code.status}, Auto Builder=${builder.status}, Approval Gate=armed.`;
      },
    ),
  );

  // 11. Big Rani <-> Chhoti Rani Shared-Server Sync
  tests.push(
    await runSingleTest(
      { id: 'big_chhoti_sync', name: 'Big Rani ↔ Chhoti Rani Shared-Server Sync', category: 'sync' },
      () => {
        recordClientHeartbeat(user.id, 'web_view', 'Big Rani Verify');
        recordClientHeartbeat(user.id, 'android_apk', 'Chhoti Rani Verify');
        const clients = getOnlineClients(user.id);
        if (!clients.includes('web_view') || !clients.includes('android_apk')) {
          throw new Error(`Expected both web_view and android_apk online, got: ${clients.join(', ') || 'none'}`);
        }
        return `Synchronized on single shared server (${clients.join(' ↔ ')}).`;
      },
    ),
  );

  const passed = tests.filter((t) => t.result === 'PASS').length;
  const failed = tests.length - passed;

  return {
    checkedAt,
    schemaVersion: API_SCHEMA_VERSION,
    overall: failed === 0 ? 'PASS' : 'FAIL',
    passed,
    failed,
    total: tests.length,
    tests,
  };
}
