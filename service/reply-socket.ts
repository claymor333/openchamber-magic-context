// A WebSocket client for one short read of Magic Context. The client of Node cannot end a connection that the
// server does not answer: its close() waits for the server's close frame for as long as that takes. This one
// drops the connection itself.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { Duplex } from 'node:stream';

const TEXT = 1;
const CONTINUATION = 0;
const CLOSE = 8;

/** A text frame of a client: masked, as the protocol asks. Only for the short messages that are sent here. */
const clientFrame = (text: string): Buffer => {
  const body = Buffer.from(text);
  if (body.length > 65_535) throw new Error('message-too-long');
  const mask = randomBytes(4);
  const head = body.length < 126 ? [0x80 | TEXT, 0x80 | body.length] : [0x80 | TEXT, 0x80 | 126, body.length >> 8, body.length & 255];
  for (let index = 0; index < body.length; index += 1) body[index] = body[index]! ^ mask[index % 4]!;
  return Buffer.concat([Buffer.from(head), mask, body]);
};

export type ReplySocket = { send: (...texts: string[]) => void; drop: () => void };

/**
 * Connects to `/ws` on the loopback port. `onEnd` says that nothing more comes: the connection failed or ended,
 * or the server sent more than `maxBytes` in one message or something that is not a WebSocket frame.
 */
export const openSocket = ({ port, token, maxBytes, onOpen, onText, onEnd }: {
  port: number; token: string; maxBytes: number; onOpen: () => void; onText: (text: string) => void; onEnd: () => void;
}): ReplySocket => {
  let socket: Duplex | null = null;
  let dropped = false;
  let chunks: Buffer[] = [];
  let size = 0;
  /** The bytes that the next frame needs, so that a long one is joined once. */
  let needed = 2;
  let message: Buffer[] = [];
  let messageSize = 0;

  const request = http.request({
    host: '127.0.0.1', port, path: '/ws', agent: false,
    headers: {
      // The token goes in a header: Magic Context takes it in the address only for old terminal apps.
      authorization: `Bearer ${token}`,
      connection: 'Upgrade', upgrade: 'websocket',
      'sec-websocket-version': '13', 'sec-websocket-key': randomBytes(16).toString('base64'),
    },
  });

  const drop = (): void => {
    dropped = true;
    if (socket) socket.destroy();
    else request.destroy();
  };
  const end = (): void => {
    if (dropped) return;
    drop();
    onEnd();
  };

  const take = (chunk: Buffer): void => {
    chunks.push(chunk);
    size += chunk.length;
    if (size < needed) return;
    let buffer = Buffer.concat(chunks);
    needed = 2;
    while (!dropped && buffer.length >= 2) {
      const [first, second] = [buffer[0]!, buffer[1]!];
      let length = second & 127;
      let offset = 2;
      if (length === 126) offset = 4;
      else if (length === 127) offset = 10;
      if (buffer.length < offset) { needed = offset; break; }
      if (length === 126) length = buffer.readUInt16BE(2);
      else if (length === 127) length = Number(buffer.readBigUInt64BE(2));
      // A server masks no frame, and sets no extension bit that was not asked for.
      if (second & 0x80 || first & 0x70 || length + messageSize > maxBytes) return end();
      if (buffer.length < offset + length) { needed = offset + length; break; }
      const opcode = first & 15;
      const body = buffer.subarray(offset, offset + length);
      buffer = buffer.subarray(offset + length);
      if (opcode === CLOSE) return end();
      if (opcode !== TEXT && opcode !== CONTINUATION) continue;
      message.push(body);
      messageSize += length;
      if (!(first & 0x80)) continue;
      const text = Buffer.concat(message).toString('utf8');
      message = [];
      messageSize = 0;
      onText(text);
    }
    chunks = [buffer];
    size = buffer.length;
  };

  request.on('upgrade', (_response, upgraded, head) => {
    socket = upgraded;
    if (dropped) { upgraded.destroy(); return; }
    upgraded.on('error', end);
    upgraded.on('close', end);
    upgraded.on('end', end);
    upgraded.on('data', take);
    onOpen();
    if (head.length) take(head);
  });
  // An answer that is not an upgrade, such as a refused token.
  request.on('response', end);
  request.on('error', end);
  request.end();

  // One write for all of them, so that the server gets no gap between two messages that belong together.
  return { send: (...texts) => { socket?.write(Buffer.concat(texts.map(clientFrame))); }, drop };
};
