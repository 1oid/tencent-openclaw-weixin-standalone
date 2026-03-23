import { randomUUID } from "node:crypto";

import {
  DEFAULT_BASE_URL,
  loadAccount,
  normalizeAccountId,
  saveAccount,
} from "./account-store";

type ActiveLogin = {
  sessionKey: string;
  qrcode: string;
  qrcodeUrl: string;
  startedAt: number;
};

type QRCodeResponse = {
  qrcode: string;
  qrcode_img_content: string;
};

type StatusResponse = {
  status: "wait" | "scaned" | "confirmed" | "expired";
  bot_token?: string;
  ilink_bot_id?: string;
  baseurl?: string;
  ilink_user_id?: string;
};

export type LoginWithQrStartParams = {
  accountId?: string;
  baseUrl?: string;
  botType?: string;
  force?: boolean;
  stateDir?: string;
  routeTag?: string;
};

export type LoginWithQrStartResult = {
  sessionKey: string;
  qrDataUrl?: string;
  message: string;
};

export type LoginWithQrWaitParams = {
  sessionKey?: string;
  accountId?: string;
  timeoutMs?: number;
  baseUrl?: string;
  stateDir?: string;
  routeTag?: string;
};

export type LoginWithQrWaitResult = {
  connected: boolean;
  accountId?: string;
  normalizedAccountId?: string;
  userId?: string;
  message: string;
};

const DEFAULT_BOT_TYPE = "3";
const ACTIVE_LOGIN_TTL_MS = 5 * 60_000;
const QR_LONG_POLL_TIMEOUT_MS = 35_000;
const activeLogins = new Map<string, ActiveLogin>();

function isFresh(login: ActiveLogin): boolean {
  return Date.now() - login.startedAt < ACTIVE_LOGIN_TTL_MS;
}

function purgeExpired(): void {
  for (const [k, v] of activeLogins) {
    if (!isFresh(v)) activeLogins.delete(k);
  }
}

function headers(routeTag?: string): Record<string, string> {
  const h: Record<string, string> = {};
  if (routeTag?.trim()) h.SKRouteTag = routeTag.trim();
  return h;
}

function resolveBaseUrl(params: { baseUrl?: string; accountId?: string; stateDir?: string }): string {
  if (params.baseUrl?.trim()) return params.baseUrl.trim();
  if (params.accountId?.trim()) {
    return loadAccount(params.accountId, params.stateDir)?.baseUrl?.trim() || DEFAULT_BASE_URL;
  }
  return DEFAULT_BASE_URL;
}

async function fetchQRCode(baseUrl: string, botType: string, routeTag?: string): Promise<QRCodeResponse> {
  const url = new URL(`ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(botType)}`, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const res = await fetch(url, { headers: headers(routeTag) });
  const raw = await res.text();
  if (!res.ok) throw new Error(`get_bot_qrcode ${res.status}: ${raw}`);
  return JSON.parse(raw) as QRCodeResponse;
}

async function pollQRStatus(baseUrl: string, qrcode: string, routeTag?: string): Promise<StatusResponse> {
  const url = new URL(`ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), QR_LONG_POLL_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "iLink-App-ClientVersion": "1",
        ...headers(routeTag),
      },
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`get_qrcode_status ${res.status}: ${raw}`);
    return JSON.parse(raw) as StatusResponse;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return { status: "wait" };
    throw err;
  } finally {
    clearTimeout(t);
  }
}

export async function loginWithQrStart(params: LoginWithQrStartParams = {}): Promise<LoginWithQrStartResult> {
  const sessionKey = params.accountId?.trim() || randomUUID();
  purgeExpired();

  const existing = activeLogins.get(sessionKey);
  if (!params.force && existing && isFresh(existing)) {
    return {
      sessionKey,
      qrDataUrl: existing.qrcodeUrl,
      message: "二维码已就绪，请使用微信扫描。",
    };
  }

  const baseUrl = resolveBaseUrl(params);
  const qr = await fetchQRCode(baseUrl, params.botType || DEFAULT_BOT_TYPE, params.routeTag);
  activeLogins.set(sessionKey, {
    sessionKey,
    qrcode: qr.qrcode,
    qrcodeUrl: qr.qrcode_img_content,
    startedAt: Date.now(),
  });
  return {
    sessionKey,
    qrDataUrl: qr.qrcode_img_content,
    message: "使用微信扫描以下二维码，以完成连接。",
  };
}

export async function loginWithQrWait(params: LoginWithQrWaitParams): Promise<LoginWithQrWaitResult> {
  const sessionKey = params.sessionKey?.trim() || params.accountId?.trim() || "";
  if (!sessionKey) {
    return { connected: false, message: "缺少 sessionKey（或 accountId）" };
  }

  let login = activeLogins.get(sessionKey);
  if (!login) {
    return { connected: false, message: "当前没有进行中的登录，请先发起登录。" };
  }
  if (!isFresh(login)) {
    activeLogins.delete(sessionKey);
    return { connected: false, message: "二维码已过期，请重新生成。" };
  }

  const timeoutMs = Math.max(params.timeoutMs ?? 480_000, 1000);
  const deadline = Date.now() + timeoutMs;
  const baseUrl = resolveBaseUrl(params);

  while (Date.now() < deadline) {
    const status = await pollQRStatus(baseUrl, login.qrcode, params.routeTag);
    if (status.status === "confirmed") {
      activeLogins.delete(sessionKey);
      if (!status.ilink_bot_id || !status.bot_token) {
        return { connected: false, message: "登录失败：缺少 bot_id 或 token" };
      }
      const normalized = normalizeAccountId(status.ilink_bot_id);
      saveAccount(
        normalized,
        {
          token: status.bot_token,
          baseUrl: status.baseurl || baseUrl,
          userId: status.ilink_user_id,
        },
        params.stateDir,
      );
      return {
        connected: true,
        accountId: status.ilink_bot_id,
        normalizedAccountId: normalized,
        userId: status.ilink_user_id,
        message: "✅ 与微信连接成功！",
      };
    }
    if (status.status === "expired") {
      const qr = await fetchQRCode(baseUrl, DEFAULT_BOT_TYPE, params.routeTag);
      login = {
        ...login,
        qrcode: qr.qrcode,
        qrcodeUrl: qr.qrcode_img_content,
        startedAt: Date.now(),
      };
      activeLogins.set(sessionKey, login);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  activeLogins.delete(sessionKey);
  return { connected: false, message: "登录超时，请重试。" };
}
