import os from "node:os";
import path from "node:path";

export function resolveStateDir(overrideStateDir?: string): string {
  return (
    overrideStateDir?.trim() ||
    process.env.WEIXIN_BOT_STATE_DIR?.trim() ||
    path.join(os.homedir(), ".weixin-bot")
  );
}
