import fs from "node:fs";
import path from "node:path";

import { resolveStateDir } from "./state-dir";

export const DEFAULT_BASE_URL = "https://ilinkai.weixin.qq.com";

export type WeixinAccountData = {
  token?: string;
  savedAt?: string;
  baseUrl?: string;
  userId?: string;
};

function normalizeId(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function normalizeAccountId(raw: string): string {
  const id = normalizeId(raw);
  if (!id) throw new Error("accountId is empty");
  return id;
}

function resolveRootDir(stateDir?: string): string {
  return path.join(resolveStateDir(stateDir), "weixin-bot");
}

function resolveAccountsDir(stateDir?: string): string {
  return path.join(resolveRootDir(stateDir), "accounts");
}

function resolveAccountFile(accountId: string, stateDir?: string): string {
  return path.join(resolveAccountsDir(stateDir), `${normalizeAccountId(accountId)}.json`);
}

function resolveAccountIndexFile(stateDir?: string): string {
  return path.join(resolveRootDir(stateDir), "accounts.json");
}

function resolveContextFile(accountId: string, stateDir?: string): string {
  return path.join(resolveRootDir(stateDir), "contexts", `${normalizeAccountId(accountId)}.json`);
}

export function resolveSyncBufFile(accountId: string, stateDir?: string): string {
  return path.join(resolveAccountsDir(stateDir), `${normalizeAccountId(accountId)}.sync.json`);
}

export function getAccountStoragePaths(accountId: string, stateDir?: string): {
  stateDir: string;
  rootDir: string;
  accountId: string;
  accountIndexFile: string;
  accountFile: string;
  syncBufFile: string;
  contextFile: string;
} {
  const normalized = normalizeAccountId(accountId);
  return {
    stateDir: resolveStateDir(stateDir),
    rootDir: resolveRootDir(stateDir),
    accountId: normalized,
    accountIndexFile: resolveAccountIndexFile(stateDir),
    accountFile: resolveAccountFile(normalized, stateDir),
    syncBufFile: resolveSyncBufFile(normalized, stateDir),
    contextFile: resolveContextFile(normalized, stateDir),
  };
}

export function listAccountIds(stateDir?: string): string[] {
  const file = resolveAccountIndexFile(stateDir);
  try {
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  } catch {
    return [];
  }
}

export function registerAccountId(accountId: string, stateDir?: string): string {
  const normalized = normalizeAccountId(accountId);
  const dir = resolveRootDir(stateDir);
  fs.mkdirSync(dir, { recursive: true });
  const ids = listAccountIds(stateDir);
  if (ids.includes(normalized)) return normalized;
  fs.writeFileSync(resolveAccountIndexFile(stateDir), JSON.stringify([...ids, normalized], null, 2), "utf-8");
  return normalized;
}

export function deleteAccount(accountId: string, stateDir?: string): {
  accountId: string;
  removedAccountFile: boolean;
  removedSyncFile: boolean;
  removedContextFile: boolean;
  removedFromIndex: boolean;
} {
  const normalized = normalizeAccountId(accountId);
  const accountFile = resolveAccountFile(normalized, stateDir);
  const syncFile = resolveSyncBufFile(normalized, stateDir);
  const contextFile = resolveContextFile(normalized, stateDir);

  let removedAccountFile = false;
  let removedSyncFile = false;
  let removedContextFile = false;

  try {
    if (fs.existsSync(accountFile)) {
      fs.unlinkSync(accountFile);
      removedAccountFile = true;
    }
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync(syncFile)) {
      fs.unlinkSync(syncFile);
      removedSyncFile = true;
    }
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync(contextFile)) {
      fs.unlinkSync(contextFile);
      removedContextFile = true;
    }
  } catch {
    // ignore
  }

  const ids = listAccountIds(stateDir);
  const nextIds = ids.filter((id) => id !== normalized);
  const removedFromIndex = nextIds.length !== ids.length;
  if (removedFromIndex) {
    const dir = resolveRootDir(stateDir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(resolveAccountIndexFile(stateDir), JSON.stringify(nextIds, null, 2), "utf-8");
  }

  return {
    accountId: normalized,
    removedAccountFile,
    removedSyncFile,
    removedContextFile,
    removedFromIndex,
  };
}

export function loadAccount(accountId: string, stateDir?: string): WeixinAccountData | null {
  try {
    const file = resolveAccountFile(accountId, stateDir);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf-8")) as WeixinAccountData;
  } catch {
    return null;
  }
}

export function saveAccount(
  accountId: string,
  update: { token?: string; baseUrl?: string; userId?: string },
  stateDir?: string,
): string {
  const normalized = normalizeAccountId(accountId);
  const dir = resolveAccountsDir(stateDir);
  fs.mkdirSync(dir, { recursive: true });

  const existing = loadAccount(normalized, stateDir) ?? {};
  const token = update.token?.trim() || existing.token;
  const baseUrl = update.baseUrl?.trim() || existing.baseUrl;
  const userId = update.userId !== undefined ? update.userId.trim() || undefined : existing.userId;

  const data: WeixinAccountData = {
    ...(token ? { token, savedAt: new Date().toISOString() } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(userId ? { userId } : {}),
  };

  const file = resolveAccountFile(normalized, stateDir);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf-8");
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // ignore
  }
  registerAccountId(normalized, stateDir);
  return normalized;
}

export function loadGetUpdatesBuf(accountId: string, stateDir?: string): string {
  const file = resolveSyncBufFile(accountId, stateDir);
  try {
    if (!fs.existsSync(file)) return "";
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8")) as { get_updates_buf?: string };
    return typeof parsed.get_updates_buf === "string" ? parsed.get_updates_buf : "";
  } catch {
    return "";
  }
}

export function saveGetUpdatesBuf(accountId: string, getUpdatesBuf: string, stateDir?: string): void {
  const file = resolveSyncBufFile(accountId, stateDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ get_updates_buf: getUpdatesBuf }), "utf-8");
}
