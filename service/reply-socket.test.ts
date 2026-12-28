// The WebSocket client of the reply read, against a server that writes the frames that a test gives it.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { afterEach, describe, test } from 'node:test';
import { openSocket } from './reply-socket.js';

const cleanups: Array<() => unknown> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

/** A frame of a server, which is not masked. `fin` says that it ends its message. */
const frame = (opcode: number, body: string | Buffer, fin = true): Buffer => {
  const data = Buffer.from(body);
  const head = data.length < 126 ? [(fin ? 0x80 : 0) | opcode, data.length] : [(fin ? 0x80 : 0) | opcode, 126, data.length >> 8, data.length & 255];
  return Buffer.concat([Buffer.from(head), data]);
};
const TEXT = 1;
const CONTINUATION = 0;
const PING = 9;

/** Connects a client; `write` sends bytes from the server once the client is connected. */
const connect = async (maxBytes = 1_000) => {
  let peer: Duplex | null = null;
  const server = http.createServer();
  server.on('upgrade', (_request, socket) => {
    peer = socket;
    socket.on('error', () => undefined);
    socket.on('end', () => socket.end());
    socket.resume();
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const texts: string[] = [];
  let ended = false;
  let opened: () => void = () => undefined;
  const open = new Promise<void>((resolve) => { opened = resolve; });
  const client = openSocket({ port: (server.address() as AddressInfo).port, token: 'invented', maxBytes, onOpen: () => opened(), onText: (text) => texts.push(text), onEnd: () => { ended = true; } });
  cleanups.push(() => { client.drop(); peer?.destroy(); server.close(); });
  await open;
  /** Each part goes out on its own, a moment after the one before. */
  const write = async (...parts: Buffer[]): Promise<void> => {
    for (const part of parts) {
      peer!.write(part);
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  };
  return { texts, ended: () => ended, write };
};

describe('the WebSocket client of the reply read', () => {
  test('joins a fragmented message, also when a character and a frame are cut between two parts', async () => {
    const { texts, write } = await connect();
    const bytes = Buffer.from('lantern ☀ end');
    const first = frame(TEXT, bytes.subarray(0, 9), false);
    const rest = frame(CONTINUATION, bytes.subarray(9));
    await write(first.subarray(0, 1), first.subarray(1, 5), first.subarray(5), rest.subarray(0, 3), rest.subarray(3));
    assert.deepEqual(texts, ['lantern ☀ end']);
  });

  test('passes over a ping, also one between the fragments of a message', async () => {
    const { texts, ended, write } = await connect();
    await write(frame(PING, 'are you there'), frame(TEXT, 'har', false), frame(PING, ''), frame(CONTINUATION, 'bor'), frame(TEXT, 'bell'));
    assert.deepEqual(texts, ['harbor', 'bell']);
    assert.equal(ended(), false);
  });

  test('ends the connection for a message above the size limit, whole or in fragments', async () => {
    for (const parts of [
      [frame(TEXT, 'x'.repeat(101))],
      // Only the header: the client does not wait for the body of a message that it refuses.
      [frame(TEXT, 'x'.repeat(5_000)).subarray(0, 4)],
      [frame(TEXT, 'x'.repeat(60), false), frame(CONTINUATION, 'x'.repeat(41))],
    ]) {
      const { texts, ended, write } = await connect(100);
      await write(...parts);
      assert.equal(ended(), true);
      assert.deepEqual(texts, []);
    }
    const { texts, ended, write } = await connect(100);
    await write(frame(TEXT, 'x'.repeat(60), false), frame(CONTINUATION, 'x'.repeat(40)), frame(TEXT, 'y'.repeat(100)));
    assert.deepEqual(texts.map((text) => text.length), [100, 100]);
    assert.equal(ended(), false);
  });
});
