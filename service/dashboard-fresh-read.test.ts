// The read after a write. A read that is already open may hold what was there before the write.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createEditing } from '../dashboard/editing.js';
import { createPaged } from '../dashboard/paged.js';
import { createRequestQueue, type Reply } from '../dashboard/request-queue.js';
import { createResource } from '../dashboard/resource.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
type Body = { state: 'ready'; value: number };

/** A service that answers each request when a test says so, with the number of the request. */
const held = () => {
  const sent: Array<(reply: Reply) => void> = [];
  return {
    sent,
    request: () => new Promise<Reply>((resolve) => { sent.push(resolve); }),
    answer: async (index: number, body: object = { state: 'ready', value: index }) => {
      sent[index]!({ status: 200, body: JSON.stringify(body) });
      await settle();
    },
  };
};
const resource = () => {
  const service = held();
  const read = createResource<Body>(service.request, (body) => JSON.parse(body) as Body);
  return { service, read };
};

describe('the read after a write', () => {
  test('follows the read that is open, once however often it is asked', async () => {
    const { service, read } = resource();
    void read.reload();
    let done = 0;
    for (let asked = 0; asked < 3; asked += 1) void read.reloadFresh().then(() => { done += 1; });
    await settle();
    assert.equal(service.sent.length, 1);
    await service.answer(0);
    assert.equal(service.sent.length, 2);
    assert.equal(done, 0);
    await service.answer(1);
    assert.equal(read.data!.value, 1);
    assert.equal(done, 3);
    assert.equal(service.sent.length, 2);
  });

  test('follows again when a write ends while that second read is open', async () => {
    const { service, read } = resource();
    void read.reload();
    void read.reloadFresh();
    await service.answer(0);
    void read.reloadFresh();
    await service.answer(1);
    assert.equal(service.sent.length, 3);
    await service.answer(2);
    assert.equal(read.data!.value, 2);
  });

  test('is an ordinary read when none is open', async () => {
    const { service, read } = resource();
    void read.reload();
    await service.answer(0);
    void read.reloadFresh();
    await service.answer(1);
    assert.equal(read.data!.value, 1);
    assert.equal(service.sent.length, 2);
  });

  test('reads nothing into a resource that was emptied, as the view that the user left', async () => {
    const { service, read } = resource();
    void read.reload();
    await service.answer(0);
    // The user leaves the tab before the answer to the write.
    read.reset();
    void read.reloadFresh();
    await settle();
    assert.equal(service.sent.length, 1);
    assert.equal(read.data, null);
  });

  test('reads nothing into a list in pages that was emptied', async () => {
    const service = held();
    const list = createPaged<number, Body>({
      request: service.request,
      parse: (body) => JSON.parse(body) as Body,
      items: (body) => [body.value],
      next: () => null,
    }, () => undefined);
    void list.reload();
    await service.answer(0);
    list.reset();
    void list.reloadFresh();
    await settle();
    assert.equal(service.sent.length, 1);
    assert.equal(list.data, null);
  });

  test('is not sent after a reset, or after the user left the view', async () => {
    const reset = resource();
    void reset.read.reload();
    void reset.read.reloadFresh();
    reset.read.reset();
    await reset.service.answer(0);
    assert.equal(reset.service.sent.length, 1);
    // And a later one still works.
    void reset.read.reload();
    void reset.read.reloadFresh();
    await reset.service.answer(1);
    assert.equal(reset.service.sent.length, 3);

    const left = resource();
    void left.read.reload();
    void left.read.reloadFresh();
    createRequestQueue(async () => ({ status: 200, body: '{}' })).leaveView();
    await left.service.answer(0);
    assert.equal(left.service.sent.length, 1);
  });

  test('follows the open read of a list in pages too, also a read of its next page', async () => {
    const service = held();
    const list = createPaged<number, Body>({
      request: service.request,
      parse: (body) => JSON.parse(body) as Body,
      items: (body) => [body.value],
      next: (_body, loaded) => loaded < 2 ? 'more' : null,
    }, () => undefined);
    void list.reload();
    await service.answer(0);
    void list.more();
    void list.reloadFresh();
    await service.answer(1);
    assert.equal(service.sent.length, 3);
    await service.answer(2);
    assert.deepEqual(list.data!.items, [2]);
  });

  test('that was not sent leaves no old list in pages for the next visit', async () => {
    const service = held();
    const list = createPaged<number, Body>({
      request: service.request,
      parse: (body) => JSON.parse(body) as Body,
      items: (body) => [body.value],
      next: () => null,
    }, () => undefined);
    void list.reload();
    await service.answer(0);
    void list.reload();
    void list.reloadFresh();
    createRequestQueue(async () => ({ status: 200, body: '{}' })).leaveView();
    await service.answer(1);
    assert.equal(service.sent.length, 2);
    assert.equal(list.data, null);
  });

  test('is what follows a write for the editing state', async () => {
    const service = held();
    const editing = createEditing({ get: service.request, post: async () => ({ status: 200, body: '{"done":true}' }), onChange: () => undefined });
    const state = (copies: number) => ({ schemaVersion: 1, observedAt: '', state: 'ready', editing: true, copies });
    void editing.state.reload();
    await editing.write('name', {});
    await service.answer(0, state(0));
    assert.equal(service.sent.length, 2);
    await service.answer(1, state(1));
    assert.equal(editing.state.data!.copies, 1);
  });
});
