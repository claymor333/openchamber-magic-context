// The version token of a stored entry. A read gives it to the page with the entry, and a write is
// refused unless the entry still gives the same token. It covers the raw fields that the user saw,
// and the page cannot learn anything about a hidden value from it.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// OpenChamber gives the service a new token at each start. Both threads of the service see it, so a
// token of a read thread is good on the thread that writes, and a restart makes old tokens invalid.
const serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN;
const key = serviceToken ? createHmac('sha256', serviceToken).update('magic-context-version').digest() : randomBytes(32);

/** `columns` are the stored fields that the page shows and that the write changes. Include the ID. */
export const entryVersion = (kind: string, columns: readonly string[]) => {
  const of = (row: object): string => createHmac('sha256', key)
    .update(JSON.stringify([kind, ...columns.map((column) => (row as Record<string, unknown>)[column] ?? null)]))
    .digest('base64url');
  return {
    of,
    matches: (row: object, sent: string): boolean => {
      const expected = Buffer.from(of(row));
      const given = Buffer.from(sent);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
};
export type EntryVersion = ReturnType<typeof entryVersion>;
