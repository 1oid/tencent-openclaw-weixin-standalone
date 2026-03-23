import { randomUUID } from "node:crypto";

import { DEFAULT_BASE_URL, loadAccount, normalizeAccountId } from "./account-store";
import { getContextToken } from "./context-token-store";
import { MessageItemType, MessageState, MessageType } from "./types";
import { sendMessage as sendMessageApi } from "./weixin-api";

export type SendMessageParams = {
  accountId: string;
  toUserId: string;
  text: string;
  contextToken?: string;
  autoResolveContextToken?: boolean;
  token?: string;
  baseUrl?: string;
  timeoutMs?: number;
  routeTag?: string;
  stateDir?: string;
};

export type SendMessageResult = {
  messageId: string;
};

export async function sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
  const accountId = normalizeAccountId(params.accountId);
  const account = loadAccount(accountId, params.stateDir);
  const token = params.token?.trim() || account?.token?.trim();
  if (!token) throw new Error(`account ${accountId} has no token, please login first`);

  const baseUrl = params.baseUrl?.trim() || account?.baseUrl?.trim() || DEFAULT_BASE_URL;
  const contextToken =
    params.contextToken?.trim() ||
    (params.autoResolveContextToken !== false
      ? getContextToken(accountId, params.toUserId, params.stateDir)
      : undefined);

  if (!contextToken) {
    throw new Error(
      "contextToken is required. Pass contextToken directly or startAccount first to cache token from inbound messages.",
    );
  }

  const clientId = `weixin-bot-${randomUUID()}`;
  await sendMessageApi({
    baseUrl,
    token,
    timeoutMs: params.timeoutMs,
    routeTag: params.routeTag,
    body: {
      msg: {
        from_user_id: "",
        to_user_id: params.toUserId,
        client_id: clientId,
        message_type: MessageType.BOT,
        message_state: MessageState.FINISH,
        context_token: contextToken,
        item_list: [
          {
            type: MessageItemType.TEXT,
            text_item: { text: params.text },
          },
        ],
      },
    },
  });

  return { messageId: clientId };
}
