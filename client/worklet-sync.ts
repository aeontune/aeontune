/**
 * Lets the page wait until an audio worklet has taken the messages that were sent to it. Playback
 * has no need of it, because its notes travel ahead of the clock. An offline render keeps the
 * audio thread busy, so a message that is still on its way when the render goes on waits until
 * the render stops again, and its note comes too late.
 */

/** A processor answers with `answerSync`. */
export interface SyncMessage {
  readonly type: 'sync';
  readonly port: MessagePort;
}

/** Resolves when the processor behind a port has taken every message that was sent before. */
export function synced(port: MessagePort): Promise<void> {
  return new Promise((resolve) => {
    // The answer has a channel of its own, so it is never taken for a message of the voice.
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    const message: SyncMessage = { type: 'sync', port: port2 };
    port.postMessage(message, [port2]);
  });
}

/** Messages of a port arrive in order, so an answer says that all before this one were taken. */
export function answerSync({ port }: SyncMessage) {
  port.postMessage('synced');
}
