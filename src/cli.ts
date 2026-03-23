import {
  deleteAccount,
  getAccountStoragePaths,
  listAccountIds,
  loadAccount,
  loginWithQrStart,
  loginWithQrWait,
  sendMessage,
  startAccount,
} from "./index";

type ParsedArgs = {
  command: string;
  flags: Record<string, string | boolean>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const rest = argv.slice(2);
  const command = rest[0] && !rest[0].startsWith("--") ? rest[0] : "run";
  const start = command === "run" && rest[0] !== "run" ? 0 : 1;

  const flags: Record<string, string | boolean> = {};
  for (let i = start; i < rest.length; i += 1) {
    const raw = rest[i];
    if (!raw.startsWith("--")) continue;
    const key = raw.slice(2);
    const next = rest[i + 1];
    if (next && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function usage(): void {
  console.log(`
Usage:
  bun src/cli.ts run [--account <accountId>] [--echo]
  bun src/cli.ts login
  bun src/cli.ts list
  bun src/cli.ts send --account <accountId> --to <userId> --text <content> [--contextToken <token>]
  bun src/cli.ts delete --account <accountId>

Notes:
  - run: auto load and start all logged-in accounts from local state.
  - login: QR login, then print accountId/userId.
  - list: list all local logged-in accounts.
  - send: send one text message.
  - delete: delete one local account and related persisted files.
`);
}

function asString(value: string | boolean | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

async function runCommand(flags: Record<string, string | boolean>): Promise<void> {
  const onlyAccount = asString(flags.account)?.trim();
  const echo = Boolean(flags.echo);

  const accountIds = onlyAccount ? [onlyAccount] : listAccountIds();
  if (accountIds.length === 0) {
    console.log("No logged-in account found. Run: bun src/cli.ts login");
    return;
  }
  const handles = accountIds.map((accountId) => {
    const account = loadAccount(accountId);
    console.log(
      `[run] starting account=${accountId} userId=${account?.userId ?? "(unknown)"} baseUrl=${account?.baseUrl ?? "(default)"}`,
    );

    return startAccount({
      accountId,
      onMessage: async (event) => {
        const from = event.message.from_user_id ?? "";
        console.log(`[inbound] account=${event.accountId} from=${from} text=${JSON.stringify(event.text)}`);

        if (!echo || !event.text || !from) return;
        await sendMessage({
          accountId: event.accountId,
          toUserId: from,
          text: `收到: ${event.text}`,
        });
      },
      onError: (error) => {
        console.error(`[poll-error] account=${accountId}`, error);
      },
    });
  });

  const stopAll = (): void => {
    console.log("\nStopping all accounts...");
    for (const h of handles) h.stop();
  };
  process.once("SIGINT", stopAll);
  process.once("SIGTERM", stopAll);

  await Promise.all(handles.map((h) => h.done));
}

async function loginCommand(): Promise<void> {
  const start = await loginWithQrStart();
  console.log("Scan this QR URL:");
  console.log(start.qrDataUrl ?? "(empty)");

  const wait = await loginWithQrWait({ sessionKey: start.sessionKey });
  if (!wait.connected) {
    console.log(`Login failed: ${wait.message}`);
    return;
  }

  console.log("Login success");
  console.log(`accountId: ${wait.normalizedAccountId ?? ""}`);
  console.log(`rawAccountId: ${wait.accountId ?? ""}`);
  console.log(`userId: ${wait.userId ?? ""}`);

  if (wait.normalizedAccountId) {
    const paths = getAccountStoragePaths(wait.normalizedAccountId);
    console.log("Storage files:");
    console.log(`- stateDir: ${paths.stateDir}`);
    console.log(`- rootDir: ${paths.rootDir}`);
    console.log(`- accountIndexFile: ${paths.accountIndexFile}`);
    console.log(`- accountFile: ${paths.accountFile}`);
    console.log(`- syncBufFile: ${paths.syncBufFile}`);
    console.log(`- contextFile: ${paths.contextFile}`);
  }
}

async function listCommand(): Promise<void> {
  const ids = listAccountIds();
  if (ids.length === 0) {
    console.log("No logged-in account found.");
    return;
  }

  console.log(`Found ${ids.length} account(s):`);
  for (const id of ids) {
    const account = loadAccount(id);
    const hasToken = Boolean(account?.token?.trim());
    console.log(
      `- accountId=${id} userId=${account?.userId ?? ""} baseUrl=${account?.baseUrl ?? ""} token=${hasToken ? "yes" : "no"}`,
    );
  }
}

async function sendCommand(flags: Record<string, string | boolean>): Promise<void> {
  const accountId = asString(flags.account)?.trim();
  const toUserId = asString(flags.to)?.trim();
  const text = asString(flags.text);
  const contextToken = asString(flags.contextToken)?.trim();

  if (!accountId || !toUserId || !text) {
    throw new Error("send requires --account --to --text");
  }

  const result = await sendMessage({ accountId, toUserId, text, contextToken });
  console.log(`Sent. messageId=${result.messageId}`);
}

async function deleteCommand(flags: Record<string, string | boolean>): Promise<void> {
  const accountId = asString(flags.account)?.trim();
  if (!accountId) {
    throw new Error("delete requires --account");
  }

  const result = deleteAccount(accountId);
  console.log(`Deleted account: ${result.accountId}`);
  console.log(`removedAccountFile: ${String(result.removedAccountFile)}`);
  console.log(`removedSyncFile: ${String(result.removedSyncFile)}`);
  console.log(`removedContextFile: ${String(result.removedContextFile)}`);
  console.log(`removedFromIndex: ${String(result.removedFromIndex)}`);
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(Bun.argv);

  if (command === "help" || flags.help) {
    usage();
    return;
  }

  if (command === "run") {
    await runCommand(flags);
    return;
  }

  if (command === "login") {
    await loginCommand();
    return;
  }

  if (command === "list") {
    await listCommand();
    return;
  }

  if (command === "send") {
    await sendCommand(flags);
    return;
  }

  if (command === "delete") {
    await deleteCommand(flags);
    return;
  }

  throw new Error(`unknown command: ${command}`);
}

void main().catch((err) => {
  console.error(err);
  usage();
  process.exit(1);
});
