// Changes single values in the text of a JSONC file. Everything outside them keeps its bytes.
import { isDeepStrictEqual } from 'node:util';
import { createScanner, parseTree, type Node } from 'jsonc-parser/lib/esm/main.js';

export type ConfigChange = { path: string[]; value: unknown } | { path: string[]; remove: true };

export type PatchRefusal = 'duplicate_key' | 'shape_mismatch';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

type Style = { eol: string; unit: string };

const styleOf = (text: string): Style => ({ eol: text.includes('\r\n') ? '\r\n' : '\n', unit: /\n([ \t]+)"/.exec(text)?.[1] ?? '  ' });

/** A new value as text: an object takes a line for each entry where the file does. */
const render = (value: unknown, indent: string | null, style: Style): string => {
  if (indent === null || !isPlainObject(value) || !Object.keys(value).length) return JSON.stringify(value);
  const inner = indent + style.unit;
  const lines = Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${render(item, inner, style)}`);
  return `{${style.eol}${lines.join(`,${style.eol}`)}${style.eol}${indent}}`;
};

const lineStart = (text: string, offset: number): number => text.lastIndexOf('\n', offset - 1) + 1;

/** The spaces in front of a position, when nothing else comes before it on its line. */
const ownLine = (text: string, offset: number): string | null => {
  const before = text.slice(lineStart(text, offset), offset);
  return /^[ \t]*$/.test(before) ? before : null;
};

/** Where the comma that follows a position is, when only space and comments are between. */
const commaAfter = (text: string, offset: number): number | null => {
  const scanner = createScanner(text, true);
  scanner.setPosition(offset);
  scanner.scan();
  return text[scanner.getTokenOffset()] === ',' ? scanner.getTokenOffset() : null;
};

const end = (node: Node): number => node.offset + node.length;

/** The comments in a part of the text that holds no string. */
const commentsIn = (text: string, from: number, to: number): string[] => {
  const scanner = createScanner(text.slice(from, to), false);
  const found: string[] = [];
  for (scanner.scan(); scanner.getTokenLength(); scanner.scan()) {
    const token = text.slice(from, to).slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength());
    if (token.startsWith('//') || token.startsWith('/*')) found.push(token);
  }
  return found;
};

const splice = (text: string, from: number, to: number, insert: string): string => text.slice(0, from) + insert + text.slice(to);

const addProperty = (text: string, object: Node, key: string, value: unknown, style: Style): string => {
  const open = object.offset;
  const close = end(object) - 1;
  const last = object.children?.at(-1);
  const comma = last ? commaAfter(text, end(last)) : null;
  const closing = ownLine(text, close);
  if (closing !== null && lineStart(text, close) > open) {
    const indent = (last ? ownLine(text, last.offset) : null) ?? closing + style.unit;
    const line = `${indent}${JSON.stringify(key)}: ${render(value, indent, style)}${comma === null ? '' : ','}${style.eol}`;
    const added = splice(text, lineStart(text, close), lineStart(text, close), line);
    // The comma goes right after the value before, in front of a comment on its line.
    return last && comma === null ? splice(added, end(last), end(last), ',') : added;
  }
  const property = `${JSON.stringify(key)}: ${render(value, null, style)}`;
  if (!last) return splice(text, close, close, `${/\s$/.test(text.slice(0, close)) ? '' : ' '}${property} `);
  return comma === null ? splice(text, end(last), end(last), `, ${property}`) : splice(text, comma + 1, comma + 1, ` ${property},`);
};

/** Removes one property with its comma, and its line when nothing else is on it. Comments stay. */
const removeProperty = (text: string, object: Node, property: Node, style: Style): string => {
  const properties = object.children!;
  const index = properties.indexOf(property);
  let from = property.offset;
  let to = end(property);
  let result = text;
  const comma = commaAfter(text, to);
  // The comments between its name, its value, and its comma are not part of the value.
  const [name, value] = property.children!;
  const kept = [...commentsIn(text, end(name!), value!.offset), ...comma === null ? [] : commentsIn(text, to, comma)];
  if (comma !== null) {
    to = comma + 1;
  } else if (index > 0) {
    const before = commaAfter(text, end(properties[index - 1]!))!;
    result = splice(result, before, before + 1, '');
    from -= 1;
    to -= 1;
  }
  const start = lineStart(result, from);
  if (kept.length) {
    const open = kept.at(-1)!.startsWith('//') ? `${style.eol}${/^[ \t]*/.exec(result.slice(start))![0]}` : '';
    return splice(result, from, to, `${kept.map((comment) => comment.startsWith('//') ? `${comment}${style.eol}` : comment).join(' ').trimEnd()}${open}`);
  }
  const newline = result.indexOf('\n', to);
  const rest = result.slice(to, newline < 0 ? result.length : newline);
  if (ownLine(result, from) !== null) {
    return /^\s*$/.test(rest) ? splice(result, start, newline < 0 ? result.length : newline + 1, '') : splice(result, from, to, '');
  }
  if (comma !== null) return splice(result, from, to + /^[ \t]*/.exec(rest)![0].length, '');
  // Back over the spaces one by one: a pattern anchored at the end is quadratic on a long run of them.
  let back = from;
  while (result[back - 1] === ' ' || result[back - 1] === '\t') back -= 1;
  return splice(result, back, to, '');
};

type Found = { objects: Node[]; properties: Node[] };

/** The objects and properties along a path, as far as the file has them. */
const follow = (text: string, path: readonly string[]): Found | PatchRefusal => {
  const root = parseTree(text, [], { allowTrailingComma: true });
  const found: Found = { objects: [], properties: [] };
  let node = root;
  for (const name of path) {
    if (node?.type !== 'object') return 'shape_mismatch';
    found.objects.push(node);
    const matches = (node.children ?? []).filter((property) => property.children?.[0]?.value === name);
    if (matches.length > 1) return 'duplicate_key';
    if (!matches.length) return found;
    found.properties.push(matches[0]!);
    node = matches[0]!.children![1];
  }
  return found;
};

const valueAt = (config: unknown, path: readonly string[]): unknown => path.reduce<unknown>(
  (node, name) => isPlainObject(node) && Object.hasOwn(node, name) ? node[name] : undefined, config);

/** Whether an object holds nothing, not even a comment. */
const bare = (text: string, object: Node): boolean => !object.children?.length && /^\s*$/.test(text.slice(object.offset + 1, end(object) - 1));

const apply = (text: string, change: ConfigChange, current: unknown, style: Style, keep: readonly string[]): string | PatchRefusal => {
  const { path } = change;
  const found = follow(text, path);
  if (typeof found === 'string') return found;
  const depth = found.properties.length;
  if ('remove' in change) {
    if (depth < path.length) return text;
    let result = text;
    // Also the objects that are empty after it, except a top-level one that `keep` names.
    for (let level = path.length; level > 0; level -= 1) {
      const at = follow(result, path.slice(0, level));
      if (typeof at === 'string') return at;
      if (level < path.length && (!bare(result, at.properties.at(-1)!.children![1]!) || level === 1 && keep.includes(path[0]!))) break;
      result = removeProperty(result, at.objects.at(-1)!, at.properties.at(-1)!, style);
    }
    return result;
  }
  if (depth < path.length) {
    const value = path.slice(depth + 1).reduceRight<unknown>((inner, name) => ({ [name]: inner }), change.value);
    return addProperty(text, found.objects[depth]!, path[depth]!, value, style);
  }
  const before = valueAt(current, path);
  if (isDeepStrictEqual(before, change.value)) return text;
  // The entries of a map are changed one by one, so that the comments between them stay.
  if (isPlainObject(before) && isPlainObject(change.value)) return 'shape_mismatch';
  const node = found.properties.at(-1)!.children![1]!;
  const parent = found.objects.at(-1)!;
  const multiline = text.slice(parent.offset, end(parent)).includes('\n');
  const line = text.slice(lineStart(text, node.offset), node.offset);
  return splice(text, node.offset, end(node), render(change.value, multiline ? /^[ \t]*/.exec(line)![0] : null, style));
};

/** The text with every change, or why one does not fit the file. `text` must be valid JSONC. */
export const patchConfig = (text: string, parse: (text: string) => unknown, changes: readonly ConfigChange[],
  keep: readonly string[] = []): { text: string } | { code: PatchRefusal } => {
  const style = styleOf(text);
  let result = text;
  for (const change of changes) {
    const next = apply(result, change, parse(result), style, keep);
    if (next === 'duplicate_key' || next === 'shape_mismatch') return { code: next };
    result = next;
  }
  return { text: result };
};

/** Empty objects say nothing: they are left out when two states of a file are compared. */
const pruned = (value: unknown): unknown => {
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, pruned(item)] as const)
    .filter(([, item]) => !isPlainObject(item) || Object.keys(item).length > 0));
};

/** Whether the new text says what the old one said, with the changes and nothing else. */
export const onlyChanged = (before: unknown, after: unknown, changes: readonly ConfigChange[]): boolean => {
  const expected = structuredClone(before) as Record<string, unknown>;
  for (const change of changes) {
    let node = expected;
    for (const name of change.path.slice(0, -1)) {
      if (!Object.hasOwn(node, name)) node[name] = {};
      node = node[name] as Record<string, unknown>;
    }
    const name = change.path.at(-1)!;
    if ('remove' in change) delete node[name];
    else node[name] = change.value;
  }
  return isDeepStrictEqual(pruned(expected), pruned(after));
};
