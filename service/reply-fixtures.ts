// A stand-in for the RPC server of Magic Context: the health check and the reply socket. All data is invented.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { projectHash } from './magic-context-rpc.js';

export type Entry = { id: number; type: string; payload: unknown; sessionId?: string };

export const dialog = (id: number, title: string, message: string, sessionId = 'ses_one'): Entry =>
  ({ id, type: 'action', payload: { action: 'show-result-dialog', title, message }, sessionId });
export const action = (id: number, name: string, sessionId = 'ses_one'): Entry =>
  ({ id, type: 'action', payload: { action: name }, sessionId });
export const toast = (id: number, message: string, variant = 'info', sessionId = 'ses_one', title?: string): Entry =>
  ({ id, type: 'toast', payload: { message, variant, ...(title === undefined ? {} : { title, duration: 5000 }) }, sessionId });

const frame = (text: string): Buffer => {
  const body = Buffer.from(text);
  const head = body.length < 126 ? Buffer.from([0x81, body.length])
    : body.length < 65_536 ? Buffer.from([0x81, 126, body.length >> 8, body.length & 255])
      : Buffer.concat([Buffer.from([0x81, 127, 0, 0, 0, 0]), Buffer.from(new Uint32Array([body.length]).buffer).reverse()]);
  return Buffer.concat([head, body]);
};

/** The text messages of a client: masked frames, as a WebSocket client sends them. */
const clientMessages = (socket: Duplex, take: (text: string) => void, closing: () => void): void => {
  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 6) {
      let length = buffer[1]! & 127;
      let offset = 2;
      if (length === 126) { length = buffer.readUInt16BE(2); offset = 4; }
      if (buffer.length < offset + 4 + length) return;
      const mask = buffer.subarray(offset, offset + 4);
      const body = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
      for (let index = 0; index < body.length; index += 1) body[index] = body[index]! ^ mask[index % 4]!;
      if ((buffer[0]! & 15) === 1) take(body.toString('utf8'));
      if ((buffer[0]! & 15) === 8) closing();
      buffer = buffer.subarray(offset + 4 + length);
    }
  });
};

export type FakeMagicContext = Awaited<ReturnType<typeof fakeMagicContext>>;

/**
 * One server process. `queue` is its reply queue: every instance of a real process has the same one.
 * `mute` answers no health check, `silent` answers no upgrade, `stall` answers no frame at all, not even the
 * close of the client, and `refuse` rejects the token. `open` counts the connections that are not ended.
 */
export const fakeMagicContext = async (storageDir: string, directory: string, options: { pid?: number; instanceId?: string } = {}) => {
  const token = randomBytes(32).toString('hex');
  const pid = options.pid ?? 4_242;
  const instanceId = options.instanceId ?? randomBytes(8).toString('hex');
  const state = { queue: [] as Entry[], mute: false, silent: false, stall: false, refuse: false, ackInstance: instanceId, connections: 0, messages: [] as Array<Record<string, unknown>> };
  const sockets = new Set<Duplex>();
  const server = http.createServer((request, response) => {
    if (request.url !== '/health') { response.writeHead(404).end(); return; }
    // As a server process that is stuck: the request stays without an answer.
    if (state.mute) return;
    response.end(JSON.stringify({ ok: true, pid, instance_id: instanceId }));
  });
  server.on('upgrade', (request, socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('close', () => sockets.delete(socket));
    // The upgrade hands over a half-open socket: end it when the client ends its side.
    socket.on('end', () => socket.end());
    if (state.silent) { socket.resume(); return; }
    if (request.url !== '/ws' || request.headers.authorization !== `Bearer ${token}`) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    state.connections += 1;
    clientMessages(socket, (text) => {
      const message = JSON.parse(text) as Record<string, unknown>;
      state.messages.push(message);
      if (state.stall || message.type !== 'hello') return;
      if (state.refuse || message.token !== token) { socket.end(frame(JSON.stringify({ type: 'error', error: 'unauthorized' }))); return; }
      socket.write(frame(JSON.stringify({ type: 'hello-ack', protocol: 2, instanceId: state.ackInstance })));
      // As Magic Context does: the backlog of the named session and the entries of no session.
      for (const entry of state.queue) {
        if (entry.sessionId !== undefined && entry.sessionId !== message.sessionId) continue;
        socket.write(frame(JSON.stringify({ type: 'notification', notification: entry })));
      }
    }, () => { if (!state.stall) socket.end(Buffer.from([0x88, 0])); });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const folder = path.join(storageDir, 'rpc', projectHash(directory));
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, `port-${pid}-${instanceId}.json`);
  await fs.writeFile(file, JSON.stringify({ port, pid, started_at: Date.now(), token, instance_id: instanceId }));
  return {
    state, port, file,
    open: () => sockets.size,
    /** Ends the server. Its port file stays, as when a process is killed. */
    end: async () => {
      for (const socket of sockets) socket.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};

export const temporaryStorage = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mc-replies-'));
  return { root, storageDir: path.join(root, 'storage'), remove: () => fs.rm(root, { recursive: true, force: true }) };
};
