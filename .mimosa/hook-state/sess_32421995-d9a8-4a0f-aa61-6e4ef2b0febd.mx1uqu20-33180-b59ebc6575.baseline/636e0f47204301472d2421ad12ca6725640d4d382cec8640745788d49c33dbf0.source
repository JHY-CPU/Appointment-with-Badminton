// 聊天消息实时事件总线（单实例部署；多实例需换 Redis pub/sub）
import { EventEmitter } from 'node:events';

const globalForChat = globalThis as unknown as { __chatEmitter?: EventEmitter };
export const chatEmitter = globalForChat.__chatEmitter ?? (globalForChat.__chatEmitter = new EventEmitter());

export interface DmEvent {
  senderId: string;
  receiverId: string;
  message: {
    id: string;
    type: string;
    content: string;
    meetupId: string | null;
    createdAt: string;
  };
}

/** 新消息投递事件（私聊 SSE 订阅用） */
export function publishDm(event: DmEvent): void {
  chatEmitter.emit(`dm:${event.senderId}`, event);
  chatEmitter.emit(`dm:${event.receiverId}`, event);
}

/** 订阅我与某好友之间的消息事件；返回取消订阅函数 */
export function subscribeDm(
  meId: string,
  otherId: string,
  handler: (message: DmEvent['message']) => void,
): () => void {
  const listener = (ev: DmEvent) => {
    // 只推送该会话的新消息
    if (
      (ev.senderId === otherId && ev.receiverId === meId) ||
      (ev.senderId === meId && ev.receiverId === otherId)
    ) {
      handler(ev.message);
    }
  };
  chatEmitter.on(`dm:${meId}`, listener);
  return () => chatEmitter.off(`dm:${meId}`, listener);
}
