import type { ChatContext } from "@verifica-ec/shared";
import { DurableObject } from "cloudflare:workers";

type Session = {
  messageId: number;
  expiresAt: number;
  context: ChatContext | null;
};

const ttlMs = 45 * 60 * 1000;
const sessionKey = "session";

export class TelegramContext extends DurableObject {
  async read(messageId: number) {
    const session = await this.ctx.storage.get<Session>(sessionKey);
    return session &&
      session.expiresAt > Date.now() &&
      session.messageId < messageId
      ? session.context
      : null;
  }

  async remember(messageId: number, context: ChatContext | null) {
    const storage = this.ctx.storage;
    const previous = await storage.get<Session>(sessionKey);
    const now = Date.now();
    if (previous && previous.expiresAt > now && previous.messageId >= messageId)
      return;
    const expiresAt = now + ttlMs;
    await Promise.all([
      storage.put(sessionKey, { messageId, expiresAt, context }),
      storage.setAlarm(expiresAt),
    ]);
  }

  async alarm() {
    const storage = this.ctx.storage;
    const session = await storage.get<Session>(sessionKey);
    if (session && session.expiresAt <= Date.now())
      await storage.delete(sessionKey);
  }
}
