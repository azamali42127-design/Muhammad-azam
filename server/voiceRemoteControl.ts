import fs from 'fs';
import path from 'path';
import type { UserRecord } from './types.ts';
import {
  evaluateOwnerApproval,
  orchestrateMasterMindTask,
  type TaskStatusWord,
} from './masterMindController.ts';
import {
  enqueueMasterMindTask,
  finishMasterMindTask,
} from './masterMindExtensions.ts';

export type RaniClientKind = 'android_apk' | 'web_view';

export interface ClientPresenceRecord {
  client: RaniClientKind;
  userId: string;
  lastSeenAt: string;
  lastSeenMs: number;
  deviceLabel?: string;
}

export interface RemoteSubtask {
  subtaskId: string;
  client: RaniClientKind;
  title: string;
  status: TaskStatusWord;
  output: string | null;
  updatedAt: string;
}

export interface RemoteVoiceOrder {
  orderId: string;
  taskId: string;
  userId: string;
  order: string;
  originClient: RaniClientKind;
  mode: 'collaborative_both' | 'single_client';
  assignedClients: RaniClientKind[];
  status: TaskStatusWord;
  requiresApproval: boolean;
  approvalPrompt?: string;
  subtasks: RemoteSubtask[];
  serverResultSummary: string;
  spokenSummary: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

const PRESENCE_TTL_MS = 45_000;
const MAX_ORDERS = 50;
const ORDERS_DIR = path.resolve(process.cwd(), '.data');
const ORDERS_PATH = path.join(ORDERS_DIR, 'rani_remote_orders.json');

const presenceMap = new Map<string, ClientPresenceRecord>();
let ordersCache: RemoteVoiceOrder[] | null = null;

function loadOrders(): RemoteVoiceOrder[] {
  if (ordersCache) return ordersCache;
  try {
    if (fs.existsSync(ORDERS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(ORDERS_PATH, 'utf8'));
      if (Array.isArray(parsed)) {
        ordersCache = parsed.slice(0, MAX_ORDERS) as RemoteVoiceOrder[];
        return ordersCache;
      }
    }
  } catch {
    // Keep clean in-memory state without affecting existing DB
  }
  ordersCache = [];
  return ordersCache;
}

function saveOrders(list: RemoteVoiceOrder[]): void {
  ordersCache = list.slice(0, MAX_ORDERS);
  try {
    if (!fs.existsSync(ORDERS_DIR)) fs.mkdirSync(ORDERS_DIR, { recursive: true });
    const tmp = `${ORDERS_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ordersCache, null, 2), 'utf8');
    fs.renameSync(tmp, ORDERS_PATH);
  } catch {
    // Keep running in memory if disk write fails temporarily
  }
}

function normalizeClientKind(raw: unknown): RaniClientKind {
  return String(raw || '').trim().toLowerCase() === 'android_apk' ? 'android_apk' : 'web_view';
}

function presenceKey(userId: string, client: RaniClientKind): string {
  return `${userId}:${client}`;
}

export function getOnlineClients(userId: string): RaniClientKind[] {
  const now = Date.now();
  const online: RaniClientKind[] = [];
  for (const client of ['web_view', 'android_apk'] as RaniClientKind[]) {
    const rec = presenceMap.get(presenceKey(userId, client));
    if (rec && now - rec.lastSeenMs <= PRESENCE_TTL_MS) {
      online.push(client);
    }
  }
  return online;
}

export function recordClientHeartbeat(
  userId: string,
  rawClient: unknown,
  deviceLabel?: string,
) {
  const client = normalizeClientKind(rawClient);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  presenceMap.set(presenceKey(userId, client), {
    client,
    userId,
    lastSeenAt: nowIso,
    lastSeenMs: nowMs,
    deviceLabel: deviceLabel ? String(deviceLabel).trim().slice(0, 60) : undefined,
  });

  const onlineClients = getOnlineClients(userId);
  const orders = loadOrders().filter((o) => o.userId === userId);
  const pendingSubtasks = orders.flatMap((o) =>
    o.subtasks
      .filter((s) => s.client === client && s.status === 'still working')
      .map((s) => ({
        orderId: o.orderId,
        order: o.order,
        mode: o.mode,
        ...s,
      })),
  );

  return {
    singleServerMode: true,
    client,
    onlineClients,
    collaborativeReady: onlineClients.includes('web_view') && onlineClients.includes('android_apk'),
    pendingSubtasks,
    recentOrders: orders.slice(0, 10),
    serverTime: nowIso,
  };
}

export function getVoiceRemoteState(userId: string) {
  const onlineClients = getOnlineClients(userId);
  const orders = loadOrders()
    .filter((o) => o.userId === userId)
    .slice(0, 15);
  return {
    singleServerMode: true,
    onlineClients,
    collaborativeReady: onlineClients.includes('web_view') && onlineClients.includes('android_apk'),
    orders,
  };
}

function buildSplitSubtasks(
  orderText: string,
  mode: 'collaborative_both' | 'single_client',
  singleClient: RaniClientKind,
  serverSummary: string,
  serverStatus: TaskStatusWord,
): RemoteSubtask[] {
  const now = new Date().toISOString();
  const shortOrder = orderText.slice(0, 90);
  if (mode === 'collaborative_both') {
    return [
      {
        subtaskId: `sub_web_${Date.now()}`,
        client: 'web_view',
        title: `Run heavy Master Mind work, research/code, and verify result: ${shortOrder}`,
        status: serverStatus,
        output: serverSummary.slice(0, 400),
        updatedAt: now,
      },
      {
        subtaskId: `sub_apk_${Date.now()}`,
        client: 'android_apk',
        title: `Sync task on phone, handle mobile context, and speak result to Sir: ${shortOrder}`,
        status: 'still working',
        output: null,
        updatedAt: now,
      },
    ];
  }
  return [
    {
      subtaskId: `sub_${singleClient}_${Date.now()}`,
      client: singleClient,
      title: `Complete full order on ${singleClient === 'android_apk' ? 'Android APK Rani' : 'Web-View Rani'}: ${shortOrder}`,
      status: serverStatus,
      output: serverSummary.slice(0, 400),
      updatedAt: now,
    },
  ];
}

/**
 * Takes ONE voice order from either Rani (APK or Web-View), routes it through
 * Big Rani's single local Master Mind engine, splits work automatically if both
 * are online, or runs the full order on whichever Rani is open.
 */
export async function submitVoiceRemoteOrder(params: {
  user: UserRecord;
  order: string;
  originClient?: unknown;
  confirmed?: boolean;
}): Promise<RemoteVoiceOrder> {
  const orderText = String(params.order || '').trim().slice(0, 500);
  if (!orderText) {
    throw new Error('Voice order text is required.');
  }

  const originClient = normalizeClientKind(params.originClient);
  // Treat the submitting client as actively online immediately
  recordClientHeartbeat(params.user.id, originClient);

  const onlineClients = getOnlineClients(params.user.id);
  const bothOpen = onlineClients.includes('web_view') && onlineClients.includes('android_apk');
  const mode: RemoteVoiceOrder['mode'] = bothOpen ? 'collaborative_both' : 'single_client';
  const assignedClients: RaniClientKind[] = bothOpen ? ['web_view', 'android_apk'] : [originClient];

  const orderId = `vro_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();

  // Safety gate: big actions ask Sir first regardless of which Rani received the voice order
  const approval = evaluateOwnerApproval(orderText);
  if (approval.requiresApproval && !params.confirmed) {
    const queuedTask = enqueueMasterMindTask({
      userId: params.user.id,
      title: `Voice Order (Approval Needed): ${orderText}`,
      assignedAgent: 'MASTER AGENT',
      selectedEngine: 'voice_remote_control',
      priority: 'high',
    });
    const heldOrder: RemoteVoiceOrder = {
      orderId,
      taskId: queuedTask.taskId,
      userId: params.user.id,
      order: orderText,
      originClient,
      mode,
      assignedClients,
      status: 'still working',
      requiresApproval: true,
      approvalPrompt: approval.spokenPrompt || `Sir, please approve first: ${approval.reason}`,
      subtasks: assignedClients.map((client) => ({
        subtaskId: `sub_hold_${client}_${Date.now()}`,
        client,
        title: `Waiting for Sir approval: ${orderText.slice(0, 80)}`,
        status: 'still working',
        output: null,
        updatedAt: now,
      })),
      serverResultSummary: approval.reason,
      spokenSummary: approval.spokenPrompt || `Sir, please confirm before I proceed: ${approval.reason}`,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };
    const orders = loadOrders();
    orders.unshift(heldOrder);
    saveOrders(orders);
    return heldOrder;
  }

  const queuedTask = enqueueMasterMindTask({
    userId: params.user.id,
    title: `Voice Remote: ${orderText}`,
    assignedAgent: 'MASTER AGENT',
    selectedEngine: 'master_mind_controller',
    priority: 'high',
  });

  // Execute the local Master Mind work directly in-process on Big Rani (no remote servers)
  const orch = await orchestrateMasterMindTask({
    user: params.user,
    task: orderText,
    confirmed: Boolean(params.confirmed),
  });

  const serverSummary = orch.runs.length
    ? orch.runs.map((r) => `${r.engineName}: ${r.status} — ${r.output.slice(0, 180)}`).join(' | ')
    : orch.summary;

  const subtasks = buildSplitSubtasks(orderText, mode, originClient, serverSummary, orch.status);
  const overallStatus: TaskStatusWord =
    mode === 'collaborative_both' && orch.status !== 'failed' ? 'still working' : orch.status;

  const spokenSummary =
    mode === 'collaborative_both'
      ? `Sir, both Ranis received your order. Web-View Rani status is ${orch.status}. ${orch.runs[0]?.output?.slice(0, 140) || ''} Android APK Rani is finishing its mobile part.`
      : `Sir, order status is ${orch.status}. ${orch.runs[0]?.output?.slice(0, 180) || orch.summary}`;

  if (overallStatus !== 'still working') {
    finishMasterMindTask(queuedTask.taskId, {
      status: overallStatus,
      result: serverSummary.slice(0, 580),
      ...(overallStatus === 'failed' ? { error: serverSummary.slice(0, 380) } : {}),
    });
  }

  const order: RemoteVoiceOrder = {
    orderId,
    taskId: queuedTask.taskId,
    userId: params.user.id,
    order: orderText,
    originClient,
    mode,
    assignedClients,
    status: overallStatus,
    requiresApproval: false,
    subtasks,
    serverResultSummary: serverSummary.slice(0, 900),
    spokenSummary: spokenSummary.trim().slice(0, 500),
    createdAt: now,
    updatedAt: new Date().toISOString(),
    completedAt: overallStatus === 'still working' ? null : new Date().toISOString(),
  };

  const orders = loadOrders();
  orders.unshift(order);
  saveOrders(orders);
  return order;
}

export function completeRemoteSubtask(params: {
  userId: string;
  orderId: string;
  client: unknown;
  status: TaskStatusWord;
  output?: string;
}): RemoteVoiceOrder | null {
  const client = normalizeClientKind(params.client);
  const orders = loadOrders();
  const order = orders.find((o) => o.orderId === params.orderId && o.userId === params.userId);
  if (!order) return null;

  const now = new Date().toISOString();
  let subtask = order.subtasks.find((s) => s.client === client);
  if (!subtask) {
    subtask = {
      subtaskId: `sub_${client}_${Date.now()}`,
      client,
      title: `Completed part on ${client}`,
      status: params.status,
      output: params.output ? params.output.slice(0, 400) : null,
      updatedAt: now,
    };
    order.subtasks.push(subtask);
  } else {
    subtask.status = params.status;
    subtask.output = params.output !== undefined ? String(params.output).slice(0, 400) : subtask.output;
    subtask.updatedAt = now;
  }

  order.updatedAt = now;

  const anyStillWorking = order.subtasks.some((s) => s.status === 'still working');
  const anyFailed = order.subtasks.some((s) => s.status === 'failed');
  if (!anyStillWorking) {
    order.status = anyFailed ? 'failed' : 'done';
    order.completedAt = now;
    const merged = order.subtasks
      .map((s) => `${s.client === 'android_apk' ? 'Android APK Rani' : 'Web-View Rani'}: ${s.status}${s.output ? ` (${s.output.slice(0, 120)})` : ''}`)
      .join(' | ');
    order.spokenSummary = `Sir, both Ranis finished your order. Status is ${order.status}. ${merged}`.slice(0, 500);
    finishMasterMindTask(order.taskId, {
      status: order.status,
      result: merged.slice(0, 580),
      ...(order.status === 'failed' ? { error: merged.slice(0, 380) } : {}),
    });
  } else {
    order.status = 'still working';
  }

  saveOrders(orders);
  return { ...order, subtasks: order.subtasks.map((s) => ({ ...s })) };
}
