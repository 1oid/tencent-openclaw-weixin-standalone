import crypto from "node:crypto";

import type { GetUpdatesResp, SendMessageReq } from "./types";

type ApiRequestOptions = {
  baseUrl: string;
  endpoint: string;
  body: string;
  token?: string;
  timeoutMs: number;
  routeTag?: string;
  signal?: AbortSignal;
};

export type WeixinApiOptions = {
  baseUrl: string;
  token?: string;
  timeoutMs?: number;
  routeTag?: string;
};

const DEFAULT_LONG_POLL_TIMEOUT_MS = 35_000;
const DEFAULT_API_TIMEOUT_MS = 15_000;

function randomWechatUin(): string {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf-8").toString("base64");
}

function buildHeaders(body: string, token?: string, routeTag?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "Content-Length": String(Buffer.byteLength(body, "utf-8")),
    "X-WECHAT-UIN": randomWechatUin(),
  };
  if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  if (routeTag?.trim()) headers.SKRouteTag = routeTag.trim();
  return headers;
}

function withTrailingSlash(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

async function postJson(opts: ApiRequestOptions): Promise<string> {
  const url = new URL(opts.endpoint, withTrailingSlash(opts.baseUrl));
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  const t = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: buildHeaders(opts.body, opts.token, opts.routeTag),
      body: opts.body,
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`${opts.endpoint} ${res.status}: ${raw}`);
    return raw;
  } finally {
    opts.signal?.removeEventListener("abort", onAbort);
    clearTimeout(t);
  }
}

export async function getUpdates(params: {
  baseUrl: string;
  token?: string;
  getUpdatesBuf?: string;
  timeoutMs?: number;
  routeTag?: string;
  signal?: AbortSignal;
}): Promise<GetUpdatesResp> {
  const timeout = params.timeoutMs ?? DEFAULT_LONG_POLL_TIMEOUT_MS;
  try {
    const raw = await postJson({
      baseUrl: params.baseUrl,
      endpoint: "ilink/bot/getupdates",
      body: JSON.stringify({ get_updates_buf: params.getUpdatesBuf ?? "", base_info: {} }),
      token: params.token,
      timeoutMs: timeout,
      routeTag: params.routeTag,
      signal: params.signal,
    });
    return JSON.parse(raw) as GetUpdatesResp;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ret: 0, msgs: [], get_updates_buf: params.getUpdatesBuf ?? "" };
    }
    throw err;
  }
}

export async function sendMessage(params: WeixinApiOptions & { body: SendMessageReq }): Promise<void> {
  const raw = await postJson({
    baseUrl: params.baseUrl,
    endpoint: "ilink/bot/sendmessage",
    body: JSON.stringify({ ...params.body, base_info: {} }),
    token: params.token,
    timeoutMs: params.timeoutMs ?? DEFAULT_API_TIMEOUT_MS,
    routeTag: params.routeTag,
  });

  let parsed: { ret?: number; errcode?: number; errmsg?: string } | null = null;
  try {
    parsed = JSON.parse(raw) as { ret?: number; errcode?: number; errmsg?: string };
  } catch {
    return;
  }

  const ret = parsed.ret ?? 0;
  const errcode = parsed.errcode ?? 0;
  if (ret !== 0 || errcode !== 0) {
    throw new Error(`sendmessage failed: ret=${ret} errcode=${errcode} errmsg=${parsed.errmsg ?? ""}`);
  }
}
