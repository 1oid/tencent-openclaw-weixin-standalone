import fs from "node:fs";
import path from "node:path";

import { normalizeAccountId } from "./account-store";
import { resolveStateDir } from "./state-dir";

const tokenStore = new Map<string, string>();

function key(accountId: string, userId: string): string {
  return `${accountId}:${userId}`;
}

function resolveContextDir(stateDir?: string): string {
  return path.join(resolveStateDir(stateDir), "weixin-bot", "contexts");
}

function resolveContextFile(accountId: string, stateDir?: string): string {
  return path.join(resolveContextDir(stateDir), `${normalizeAccountId(accountId)}.json`);
}

function readPersistedMap(accountId: string, stateDir?: string): Record<string, string> {
  const file = resolveContextFile(accountId, stateDir);
  try {
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && k.trim()) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writePersistedMap(accountId: string, map: Record<string, string>, stateDir?: string): void {
  const file = resolveContextFile(accountId, stateDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(map, null, 2), "utf-8");
}

export function setContextToken(
  accountId: string,
  userId: string,
  contextToken: string,
  stateDir?: string,
): void {
  const normalizedAccountId = normalizeAccountId(accountId);
  tokenStore.set(key(normalizedAccountId, userId), contextToken);

  const existing = readPersistedMap(normalizedAccountId, stateDir);
  existing[userId] = contextToken;
  writePersistedMap(normalizedAccountId, existing, stateDir);
}

export function getContextToken(accountId: string, userId: string, stateDir?: string): string | undefined {
  const normalizedAccountId = normalizeAccountId(accountId);
  const memoryVal = tokenStore.get(key(normalizedAccountId, userId));
  if (memoryVal) return memoryVal;

  const fromFile = readPersistedMap(normalizedAccountId, stateDir)[userId];
  if (fromFile) {
    tokenStore.set(key(normalizedAccountId, userId), fromFile);
  }
  return fromFile;
}
