import { loginWithQrStart, loginWithQrWait, sendMessage, startAccount } from "./index";

async function main(): Promise<void> {
  const start = await loginWithQrStart();
  console.log("Scan this QR URL:", start.qrDataUrl);

  const wait = await loginWithQrWait({ sessionKey: start.sessionKey });
  if (!wait.connected || !wait.normalizedAccountId) {
    console.log("Login failed:", wait.message);
    return;
  }

  const accountId = wait.normalizedAccountId;
  console.log("Login success");
  console.log("accountId:", accountId);
  console.log("rawAccountId:", wait.accountId);
  console.log("userId:", wait.userId);

  const handle = startAccount({
    accountId,
    onMessage: async (event) => {
      console.log("Inbound:", event.message.from_user_id, event.text);
      if (!event.text) return;
      await sendMessage({
        accountId,
        toUserId: event.message.from_user_id || "",
        text: `收到: ${event.text}`,
      });
    },
    onError: (err) => console.error("poll error:", err),
  });

  process.once("SIGINT", () => {
    console.log("\nStopping...");
    handle.stop();
  });
  process.once("SIGTERM", () => {
    console.log("\nStopping...");
    handle.stop();
  });

  await handle.done;
}

void main();
