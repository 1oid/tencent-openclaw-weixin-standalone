import {
  DEFAULT_BASE_URL,
  loadAccount,
  loadGetUpdatesBuf,
  normalizeAccountId,
  saveGetUpdatesBuf,
} from "./account-store";
import { setContextToken } from "./context-token-store";
import type { StartAccountMessageEvent } from "./types";
import { getUpdates } from "./weixin-api";

export type StartAccountParams = {
  accountId: string;
  baseUrl?: string;
  token?: string;
  longPollTimeoutMs?: number;
  stateDir?: string;
  routeTag?: string;
  fromUserAllowList?: string[];
  onMessage: (event: StartAccountMessageEvent) => void | Promise<void>;
  onError?: (error: unknown) => void;
  signal?: AbortSignal;
};

export type StartAccountHandle = {
  accountId: string;
  stop: () => void;
  done: Promise<void>;
};

function extractText(itemList?: Array<{ type?: number; text_item?: { text?: string } }>): string {
  if (!itemList?.length) return "";
  for (const item of itemList) {
    if (item.type === 1 && item.text_item?.text != null) return String(item.text_item.text);
  }
  return "";
}

export function startAccount(params: StartAccountParams): StartAccountHandle {
  const accountId = normalizeAccountId(params.accountId);
  const account = loadAccount(accountId, params.stateDir);
  const baseUrl = params.baseUrl?.trim() || account?.baseUrl?.trim() || DEFAULT_BASE_URL;
  const token = params.token?.trim() || account?.token?.trim();
  if (!token) {
    throw new Error(`account ${accountId} has no token, please login first`);
  }

  const controller = new AbortController();
  const externalSignal = params.signal;
  externalSignal?.addEventListener("abort", () => controller.abort(), { once: true });
  const signal = controller.signal;

  const allowSet = params.fromUserAllowList?.length
    ? new Set(params.fromUserAllowList.map((id) => id.trim()).filter(Boolean))
    : null;

  const done = (async () => {
    let cursor = loadGetUpdatesBuf(accountId, params.stateDir);
    let timeoutMs = params.longPollTimeoutMs ?? 35_000;

    while (!signal.aborted) {
      try {
        const resp = await getUpdates({
          baseUrl,
          token,
          getUpdatesBuf: cursor,
          timeoutMs,
          routeTag: params.routeTag,
          signal,
        });

        if (resp.longpolling_timeout_ms && resp.longpolling_timeout_ms > 0) {
          timeoutMs = resp.longpolling_timeout_ms;
        }

        if (resp.get_updates_buf) {
          cursor = resp.get_updates_buf;
          saveGetUpdatesBuf(accountId, cursor, params.stateDir);
        }

        if ((resp.ret ?? 0) !== 0 || (resp.errcode ?? 0) !== 0) {
          throw new Error(`getUpdates failed: ret=${resp.ret} errcode=${resp.errcode} errmsg=${resp.errmsg ?? ""}`);
        }

        for (const message of resp.msgs ?? []) {
          const fromUserId = message.from_user_id ?? "";
          if (allowSet && !allowSet.has(fromUserId)) continue;

          if (message.context_token && fromUserId) {
            setContextToken(accountId, fromUserId, message.context_token, params.stateDir);
          }

          await params.onMessage({
            accountId,
            message,
            contextToken: message.context_token,
            text: extractText(message.item_list),
          });
        }
      } catch (error) {
        if (signal.aborted) break;
        params.onError?.(error);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  })();

  return {
    accountId,
    stop: () => controller.abort(),
    done,
  };
}
