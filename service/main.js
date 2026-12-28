// service/main.ts
import { isMainThread, parentPort, workerData } from "node:worker_threads";
// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = new WeakMap;
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== undefined)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1000));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_IDLE_MS = 10 * 60000;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var OPENCHAMBER_LOCALE_ENV = "OPENCHAMBER_LOCALE";
var SERVICE_HOST_TIMEOUT_MS = 30000;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
var MENTIONS_IDLE_MS = 10 * 60000;
class ServiceHostError extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
}
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== undefined)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === undefined ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    readLocale: () => call("locale.read", {}).then(({ locale }) => locale),
    opencodePlugin: {
      getOptions: () => call("opencodePlugin.getOptions", {}),
      setOptions: (options, update) => {
        const input = { options };
        if (update?.unset !== undefined)
          input.unset = update.unset;
        if (update?.replace !== undefined)
          input.replace = update.replace;
        return call("opencodePlugin.setOptions", input);
      }
    },
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark }),
    notify: (input) => call("notifications.send", input),
    providerAccounts: {
      list: () => call("providerAccounts.list", {}).then(({ providers }) => providers),
      activate: (input) => call("providerAccounts.activate", input)
    }
  };
};
// node_modules/@openchamber/sdk/dist/file-editor.js
var patternExpressions = new Map;
// node_modules/@openchamber/sdk/dist/opencode-plugin.js
var RESERVED_OPTION_KEYS = new Set(["prototype", "constructor"]);
// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "TOO_MANY_NOTIFICATIONS",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
var HOST_PUSH_TYPES = new Set([
  "workspace",
  "shells",
  "knowledge",
  "workflow-runs",
  "ready",
  "directory",
  "session",
  "connection",
  "settings",
  "opencode-plugin-options",
  "session-lifecycle",
  "item",
  "resolve",
  "action",
  "service-event",
  "status-control-event",
  "popover-closed",
  "file-open",
  "file-snapshot",
  "file-saved",
  "generate-late",
  "microphone-audio",
  "microphone-ended"
]);
// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
var OPENCHAMBER_SERVICE_DATA_DIR = "OPENCHAMBER_SERVICE_DATA_DIR";
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
// service/cache-thread.ts
import { Worker } from "node:worker_threads";

// dashboard-cache-model.ts
var prompt = (event) => event.input + event.read + event.write;
var isBust = (severity) => severity === "bust" || severity === "full_bust";
var cardSummary = (events) => {
  let read = 0;
  let total = 0;
  for (const event of events) {
    read += event.read;
    total += prompt(event);
  }
  const busts = events.filter((event) => isBust(event.severity)).length;
  if (!events.some((event) => event.read > 0))
    return { events: events.length, busts, ratio: null, neutral: true };
  const neutral = new Set(events.map((event) => event.turn)).size === 1 && events.some((event) => event.severity === "info");
  return { events: events.length, busts, ratio: read / total, neutral };
};

// service/dashboard-db.ts
import { statSync } from "node:fs";
import { stat as stat2 } from "node:fs/promises";

// service/database-wait.ts
import { AsyncLocalStorage } from "node:async_hooks";
var BUSY_WAIT_MS = 200;
var SQLITE_BUSY = 5;
var reads = new AsyncLocalStorage;
var asOneRead = (read) => reads.run({ left: BUSY_WAIT_MS }, read);
var openDatabase = (sqlite, filePath) => {
  const database = new sqlite.DatabaseSync(filePath, { readOnly: true });
  try {
    database.exec("PRAGMA query_only = ON");
    const firstRead = () => {
      database.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get();
    };
    try {
      firstRead();
    } catch (error) {
      const wait = reads.getStore() ?? { left: BUSY_WAIT_MS };
      if (((error.errcode ?? 0) & 255) !== SQLITE_BUSY || wait.left <= 0)
        throw error;
      database.exec(`PRAGMA busy_timeout = ${wait.left}`);
      const started = performance.now();
      try {
        firstRead();
      } finally {
        wait.left = Math.max(0, wait.left - Math.ceil(performance.now() - started));
        database.exec("PRAGMA busy_timeout = 0");
      }
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
};

// service/diagnostics.ts
import { stat } from "node:fs";

// node_modules/zod/v4/core/util.js
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}

class Cached {
  constructor(getter) {
    this._getter = getter;
    this._value = undefined;
  }
  get value() {
    const getter = this._getter;
    if (getter !== undefined) {
      this._value = getter();
      this._getter = undefined;
    }
    return this._value;
  }
}
function cached(getter) {
  return new Cached(getter);
}
function nullish(input) {
  return input === null || input === undefined;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== undefined) {
    if (params?.error !== undefined)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== undefined && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-340282346638528860000000000000000000000, 340282346638528860000000000000000000000],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a;
    (_a = iss).path ?? (_a.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function attachSchema(issues, start, inst) {
  var _a;
  for (let i = start;i < issues.length; i++) {
    (_a = issues[i]).schema ?? (_a.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config) {
  var _a;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a = iss).schema ?? (_a.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : undefined;
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config.customError?.(iss)) ?? unwrapMessage(config.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count = units;
  for (let i = 0;i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count--;
      i++;
    }
  }
  return count;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function members(proto, table) {
  for (const key in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key);
    if (desc.get)
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    else
      defineBound(proto, key, desc.value);
  }
}
function own(inst, key, value, enumerable = true) {
  Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key, value) {
  return own(inst, key, value, false);
}
function defineBound(proto, key, fn) {
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key, fn.bind(this));
    },
    set(value) {
      own(this, key, value);
    }
  });
}
function claim(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? undefined : proto;
}
var installing;
var broke = false;
var breaker = {
  configurable: true,
  get() {
    broke = true;
    return;
  }
};
function defineLazyInternal(inst, key, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key in proto && installing !== inst._zod) {
    installing = undefined;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      Object.defineProperty(this, key, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key];
        else
          Object.defineProperty(this, key, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key, make, enumerable) {
  const proto = claim(inst, key);
  if (!proto)
    return;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: undefined };
      Object.defineProperty(this, key, desc);
      desc.value = make(this);
      Object.defineProperty(this, key, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
    }
  });
}

// node_modules/zod/v4/core/core.js
var _a;
var _zodDesc = { value: undefined, enumerable: false };
var _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved = E.stackTraceLimit;
    if (typeof saved === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition;
      }
      try {
        return new Definition;
      } finally {
        E.stackTraceLimit = saved;
      }
    }
  }
  return new Definition;
}
function $constructor(name, initializer, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = new Set;
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && new WeakSet;
  function init(inst, def) {
    if (!inst._zod) {
      _zodDesc.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc);
      } finally {
        _zodDesc.value = undefined;
      }
    } else if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer(inst, def);
    if (initialized) {
      const own = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
      }
    }
    const proto = _.prototype;
    for (const k in proto) {
      if (!Object.prototype.hasOwnProperty.call(proto, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;

  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init(inst, def);
    const deferred = inst._zod.deferred;
    if (deferred) {
      for (const fn of deferred) {
        fn();
      }
      inst._zod.deferred = undefined;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
class $ZodAsyncError extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
}
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}

// node_modules/zod/v4/core/errors.js
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
var _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
var _issuesDesc = { value: undefined, enumerable: false };
var _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _issuesDesc.value = undefined;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, undefined, {
  Parent: Error
});

// node_modules/zod/v4/core/parse.js
var _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError;
    }
    if (result.issues.length) {
      const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var parse = /* @__PURE__ */ _parse($ZodRealError);
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    if (result.issues.length) {
      const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var parseAsync = /* @__PURE__ */ _parseAsync($ZodRealError);
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
var safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
function failure(Err, issues, ctx) {
  let error;
  return {
    success: false,
    get error() {
      if (!error) {
        error = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
        issues = undefined;
        ctx = undefined;
      }
      return error;
    },
    set error(e) {
      error = e;
      issues = undefined;
      ctx = undefined;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
var safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);

// node_modules/zod/v4/core/regexes.js
var anyString = /^[\s\S]{0,}$/;
var bigint = /^-?\d+n?$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;

// node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a = inst._zod).onattach ?? (_a.onattach = []);
});
var _whenHasLength = (payload) => {
  const val = payload.value;
  return !nullish(val) && val.length !== undefined;
};
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a, _b;
  $ZodCheck.init(inst, def);
  if (def.pattern)
    (_a = inst._zod).check ?? (_a.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {});
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 6,
  patch: 5
};

// node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError;
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return checkResult.then((checkResult) => inst._zod.parse(checkResult, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary) => {
            return handleCanaryResult(canary, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return result.then((result) => runChecks(result, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
}, {
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
async function validateAsync(inst, value) {
  const ctx = { async: true };
  return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
}
function standardProps(inst) {
  return {
    validate: (value) => {
      const ctx = { async: false };
      try {
        const r = inst._zod.run({ value, issues: [] }, ctx);
        if (!(r instanceof Promise))
          return toStandardResult(r, ctx);
      } catch (_) {}
      return validateAsync(inst, value);
    },
    vendor: "zod",
    version: 1
  };
}
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = def.pattern ?? anyString;
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_) {}
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : undefined : undefined;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodBigInt = /* @__PURE__ */ $constructor("$ZodBigInt", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = bigint;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = BigInt(payload.value);
      } catch (_) {}
    if (typeof payload.value === "bigint")
      return payload;
    payload.issues.push({
      expected: "bigint",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo ? memo.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    const abortEarly = ctx?.abortEarly;
    for (let i = 0;i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result) => handleArrayResult(result, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
        if (abortEarly && result.issues.length !== 0 && aborted(result))
          break;
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
function handlePropertyResult(result, final, key, input, optin, optout) {
  const isPresent = key in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result.issues.length) {
    if (optin !== undefined && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && optin === undefined) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: undefined,
        path: [key]
      });
    }
    return;
  }
  if (result.value === undefined) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key] = undefined;
    }
  } else {
    final.value[key] = result.value;
  }
}
var NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key in input) {
    if (abortEarly && payload.issues.length !== seen) {
      if (aborted(payload, seen))
        break;
      seen = payload.issues.length;
    }
    if (keySet.has(key))
      continue;
    if (key === "__proto__") {
      if (t === "never")
        unrecognized.push(key);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  const sh = desc?.get ? desc.get.raw : def.shape ?? {};
  if (sh) {
    const get = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get.raw = newSh;
      return newSh;
    };
    get.raw = sh;
    Object.defineProperty(def, "shape", { get });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
          assignProp(propValues, key, new Set);
        }
        for (const v of field.values)
          propValues[key].add(v);
        if (field.optin !== undefined)
          propValues[key].add(undefined);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload.issues.length;
    for (const key of value.allKeys) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (key === "__proto__")
        continue;
      const el = shape[key];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== undefined) ? "optional" : undefined);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : undefined);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results) => {
      return handleUnionResults(results, payload, inst, ctx);
    });
  };
});
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  defineLazyInternal(inst, "pattern", (zod) => {
    const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
    return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values = new Set(def.values);
  inst._zod.values = values;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
function handleOptionalResult(payload, result) {
  payload.value = result.issues.length ? undefined : result.value;
  return payload;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values = zod.def.innerType._zod.values;
    return values ? new Set([...values, undefined]) : undefined;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === undefined) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result instanceof Promise)
        return result.then((result) => handleOptionalResult(payload, result));
      return handleOptionalResult(payload, result);
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : undefined;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? new Set([...zod.def.innerType._zod.values, null]) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r) => handleRefineResult(r, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      path: [...inst._zod.def.path ?? []],
      continue: !inst._zod.def.abort
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}

// node_modules/zod/v4/core/api.js
function snapshotChecks(def) {
  if (def.checks)
    def.checks = [...def.checks];
  return def;
}
function _string(Class, params) {
  return new Class(snapshotChecks({ type: "string", ...normalizeParams(params) }));
}
function _number(Class, params) {
  return new Class(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
}
function _int(Class, params) {
  return new Class({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
function _boolean(Class, params) {
  return new Class({
    type: "boolean",
    ...normalizeParams(params)
  });
}
function _bigint(Class, params) {
  return new Class({
    type: "bigint",
    ...normalizeParams(params)
  });
}
function _unknown(Class) {
  return new Class({
    type: "unknown"
  });
}
function _never(Class, params) {
  return new Class({
    type: "never",
    ...normalizeParams(params)
  });
}
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
function _trim() {
  return _overwrite((input) => input.trim());
}
function _refine(Class, fn, _params) {
  const schema = new Class({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
// node_modules/zod/v4/mini/schemas.js
var ZodMiniType = /* @__PURE__ */ $constructor("ZodMiniType", (inst, def) => {
  if (!inst._zod)
    throw new Error("Uninitialized schema in ZodMiniType.");
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
}, {
  get with() {
    return this.check;
  },
  set with(value) {
    own(this, "with", value);
  },
  parse(data, params) {
    return parse(this, data, params, { callee: this.parse });
  },
  parseAsync(data, params) {
    return parseAsync(this, data, params, { callee: this.parseAsync });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  check(...checks) {
    const def = this.def;
    return this.clone({
      ...def,
      checks: [
        ...def.checks ?? [],
        ...checks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }, { parent: true });
  },
  clone(_def, params) {
    return clone(this, _def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta) {
    reg.add(this, meta);
    return this;
  },
  apply(fn, ...args) {
    return args.length === 0 ? fn(this) : fn(this, ...args);
  }
});
var ZodMiniString = /* @__PURE__ */ $constructor("ZodMiniString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodMiniType.init(inst, def);
});
function string2(params) {
  return _string(ZodMiniString, params);
}
var ZodMiniNumber = /* @__PURE__ */ $constructor("ZodMiniNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodMiniType.init(inst, def);
});
function number2(params) {
  return _number(ZodMiniNumber, params);
}
var ZodMiniNumberFormat = /* @__PURE__ */ $constructor("ZodMiniNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodMiniNumber.init(inst, def);
});
function int(params) {
  return _int(ZodMiniNumberFormat, params);
}
var ZodMiniBoolean = /* @__PURE__ */ $constructor("ZodMiniBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodMiniType.init(inst, def);
});
function boolean2(params) {
  return _boolean(ZodMiniBoolean, params);
}
var ZodMiniBigInt = /* @__PURE__ */ $constructor("ZodMiniBigInt", (inst, def) => {
  $ZodBigInt.init(inst, def);
  ZodMiniType.init(inst, def);
});
function bigint2(params) {
  return _bigint(ZodMiniBigInt, params);
}
var ZodMiniUnknown = /* @__PURE__ */ $constructor("ZodMiniUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodMiniType.init(inst, def);
});
function unknown() {
  return _unknown(ZodMiniUnknown);
}
var ZodMiniNever = /* @__PURE__ */ $constructor("ZodMiniNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodMiniType.init(inst, def);
});
function never(params) {
  return _never(ZodMiniNever, params);
}
var ZodMiniArray = /* @__PURE__ */ $constructor("ZodMiniArray", (inst, def) => {
  $ZodArray.init(inst, def);
  ZodMiniType.init(inst, def);
});
function array(element, params) {
  return new ZodMiniArray({
    type: "array",
    element,
    ...normalizeParams(params)
  });
}
var ZodMiniObject = /* @__PURE__ */ $constructor("ZodMiniObject", (inst, def) => {
  $ZodObject.init(inst, def);
  ZodMiniType.init(inst, def);
  installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...normalizeParams(params)
  };
  return new ZodMiniObject(def);
}
function strictObject(shape, params) {
  return new ZodMiniObject({
    type: "object",
    shape,
    catchall: never(),
    ...normalizeParams(params)
  });
}
var ZodMiniUnion = /* @__PURE__ */ $constructor("ZodMiniUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodMiniType.init(inst, def);
});
function union(options, params) {
  return new ZodMiniUnion({
    type: "union",
    options,
    ...normalizeParams(params)
  });
}
var ZodMiniEnum = /* @__PURE__ */ $constructor("ZodMiniEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodMiniType.init(inst, def);
  inst.options = [...inst._zod.values];
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodMiniEnum({
    type: "enum",
    entries,
    ...normalizeParams(params)
  });
}
var ZodMiniLiteral = /* @__PURE__ */ $constructor("ZodMiniLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodMiniType.init(inst, def);
});
function literal(value, params) {
  return new ZodMiniLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...normalizeParams(params)
  });
}
var ZodMiniOptional = /* @__PURE__ */ $constructor("ZodMiniOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodMiniType.init(inst, def);
});
function optional(innerType) {
  return new ZodMiniOptional({
    type: "optional",
    innerType
  });
}
var ZodMiniNullable = /* @__PURE__ */ $constructor("ZodMiniNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodMiniType.init(inst, def);
});
function nullable(innerType) {
  return new ZodMiniNullable({
    type: "nullable",
    innerType
  });
}
var ZodMiniCustom = /* @__PURE__ */ $constructor("ZodMiniCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodMiniType.init(inst, def);
});
function refine(fn, _params = {}) {
  return _refine(ZodMiniCustom, fn, _params);
}
// service/config.ts
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
var CONFIG_RELATIVE_PATH = path.join(".config", "openchamber", "extensions", "openchamber-magic-context.json");
var MAX_CONFIG_BYTES = 16 * 1024;
var MAX_PATH_LENGTH = 4096;
var logIn = (folder) => path.join(folder, "magic-context", "magic-context.log");
var logFallbacks = (storageDir, temp) => [
  logIn(path.join(temp, "opencode2")),
  path.join(storageDir, "logs", "opencode2", "magic-context.log"),
  path.join(storageDir, "logs", "opencode", "magic-context.log")
];
var viewLogs = (storageDir, temp, configured) => [...new Set([
  ...configured ? [configured] : [],
  ...["opencode", "opencode2", "pi", "omp", "dashboard"].map((harness) => logIn(path.join(temp, harness))),
  ...["opencode.", "opencode2.", "pi.", "omp.", ""].map((name) => path.join(storageDir, "logs", `magic-context.${name}log`)),
  ...logFallbacks(storageDir, temp)
])];
var userConfigIn = (home) => {
  const xdg = process.env.XDG_CONFIG_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(home, ".config"), "cortexkit", "magic-context.jsonc");
};
var defaultDataPaths = (home = os.homedir(), temp = os.tmpdir()) => {
  const magicContextStorageDir = path.join(home, ".local", "share", "cortexkit", "magic-context");
  return {
    magicContextStorageDir,
    magicContextDatabase: path.join(magicContextStorageDir, "context.db"),
    openCodeDatabase: path.join(home, ".local", "share", "opencode", "opencode.db"),
    magicContextLog: logIn(path.join(temp, "opencode")),
    magicContextLogFallbacks: logFallbacks(magicContextStorageDir, temp),
    magicContextViewLogs: viewLogs(magicContextStorageDir, temp),
    magicContextUserConfig: userConfigIn(home)
  };
};
var configFilePath = (home = os.homedir()) => path.join(home, CONFIG_RELATIVE_PATH);
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var validAbsolutePath = (value) => typeof value === "string" && value.length > 0 && value.length <= MAX_PATH_LENGTH && !value.includes("\x00") && path.isAbsolute(value);
var parseOverrides = (value) => {
  if (!isRecord(value))
    return null;
  const allowed = new Set(["magicContextStorageDir", "openCodeDatabasePath", "magicContextLogPath"]);
  if (Object.keys(value).some((key) => !allowed.has(key)))
    return null;
  const overrides = {};
  for (const key of allowed) {
    const item = value[key];
    if (item === undefined)
      continue;
    if (!validAbsolutePath(item))
      return null;
    if (key === "magicContextStorageDir")
      overrides.magicContextStorageDir = path.resolve(item);
    if (key === "openCodeDatabasePath")
      overrides.openCodeDatabasePath = path.resolve(item);
    if (key === "magicContextLogPath")
      overrides.magicContextLogPath = path.resolve(item);
  }
  return overrides;
};
var readBoundedConfig = async (filePath) => {
  let handle = null;
  try {
    handle = await fs.open(filePath, "r");
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_CONFIG_BYTES)
      return null;
    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_CONFIG_BYTES)
      return null;
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle?.close().catch(() => {
      return;
    });
  }
};
var resolveServiceConfig = async ({
  home = os.homedir(),
  temp = os.tmpdir(),
  filePath = configFilePath(home)
} = {}) => {
  const defaults = defaultDataPaths(home, temp);
  let text;
  try {
    text = await readBoundedConfig(filePath);
  } catch (error) {
    return error.code === "ENOENT" ? { paths: defaults, state: "default" } : { paths: defaults, state: "invalid" };
  }
  if (text === null)
    return { paths: defaults, state: "invalid" };
  let decoded;
  try {
    decoded = JSON.parse(text);
  } catch {
    return { paths: defaults, state: "invalid" };
  }
  const overrides = parseOverrides(decoded);
  if (!overrides)
    return { paths: defaults, state: "invalid" };
  const magicContextStorageDir = overrides.magicContextStorageDir ?? defaults.magicContextStorageDir;
  return {
    paths: {
      magicContextStorageDir,
      magicContextDatabase: path.join(magicContextStorageDir, "context.db"),
      openCodeDatabase: overrides.openCodeDatabasePath ?? defaults.openCodeDatabase,
      magicContextLog: overrides.magicContextLogPath ?? defaults.magicContextLog,
      ...overrides.magicContextLogPath ? {} : { magicContextLogFallbacks: logFallbacks(magicContextStorageDir, temp) },
      magicContextViewLogs: viewLogs(magicContextStorageDir, temp, overrides.magicContextLogPath),
      magicContextUserConfig: userConfigIn(home)
    },
    state: Object.keys(decoded).length ? "configured" : "default"
  };
};

// service/magic-context-rpc.ts
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import fs2 from "node:fs/promises";
import path2 from "node:path";
var MAX_DISCOVERY_FILES = 64;
var MAX_PORT_FILE_BYTES = 8 * 1024;
var MAX_RESPONSE_BYTES = 512 * 1024;
var REQUEST_TIMEOUT_MS = 2000;
var RPC_METHODS = ["sidebar-snapshot", "status-detail"];
var isRecord2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var hashOf = (value) => createHash("sha256").update(value).digest("hex").slice(0, 16);
var canonicalDirectory = (directory) => {
  let resolved = directory;
  try {
    resolved = realpathSync.native(directory);
  } catch {}
  const slashed = resolved.replaceAll("\\", "/").replace(/^\/\/\?\/UNC\//i, "//").replace(/^\/\/\?\//, "");
  return /^[a-z]:\//i.test(slashed) || slashed.startsWith("//") ? path2.win32.normalize(slashed).replaceAll("\\", "/").replace(/\/$/, "").toLowerCase() : path2.resolve(resolved);
};
var projectHash = (directory) => hashOf(canonicalDirectory(directory));
var legacyProjectHash = (directory) => hashOf(directory.replace(/\/+$/, ""));
var validateProjectDirectory = (value) => typeof value === "string" && value.length > 0 && value.length <= 4096 && !value.includes("\x00") && !/(^|[\\/])\.\.([\\/]|$)/.test(value) && value.trim() === value && path2.isAbsolute(value) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value);
var validateSessionId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
var parsePortRecord = (text) => {
  if (Buffer.byteLength(text, "utf8") > MAX_PORT_FILE_BYTES)
    return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord2(value))
    return null;
  const { port, pid, started_at: startedAt, token, instance_id: instanceId } = value;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return null;
  if (!Number.isSafeInteger(pid) || pid < 1)
    return null;
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt) || startedAt < 0)
    return null;
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token))
    return null;
  if (instanceId !== undefined && (typeof instanceId !== "string" || !/^[a-f0-9]{16,64}$/i.test(instanceId)))
    return null;
  return {
    port,
    pid,
    started_at: startedAt,
    token,
    ...typeof instanceId === "string" ? { instance_id: instanceId } : {}
  };
};
var readPortRecord = async (filePath) => {
  let handle = null;
  try {
    handle = await fs2.open(filePath, "r");
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_PORT_FILE_BYTES)
      return null;
    const buffer = Buffer.alloc(MAX_PORT_FILE_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_PORT_FILE_BYTES)
      return null;
    return parsePortRecord(buffer.subarray(0, bytesRead).toString("utf8"));
  } finally {
    await handle?.close().catch(() => {
      return;
    });
  }
};
var fetchBoundedJson = async (response, maxBytes) => {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes)
    return null;
  try {
    const reader = response.body?.getReader();
    if (!reader)
      return null;
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done)
        break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text);
  } catch {
    return null;
  }
};
var healthIdentityMatches = (record, body) => {
  if (!isRecord2(body) || body.ok !== true || body.pid !== record.pid)
    return false;
  const healthInstance = body.instance_id;
  if (healthInstance !== undefined && (typeof healthInstance !== "string" || !/^[a-f0-9]{16,64}$/i.test(healthInstance)))
    return false;
  if (record.instance_id === undefined && healthInstance === undefined)
    return true;
  return typeof healthInstance === "string" && record.instance_id === healthInstance;
};
var refusedConnection = (error) => {
  const { code, cause } = error ?? {};
  return cause?.code === "ECONNREFUSED" || code === "ConnectionRefused";
};
var healthCheck = async (record, fetcher) => {
  try {
    const response = await fetcher(`http://127.0.0.1:${record.port}/health`, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok)
      return "unavailable";
    const body = await fetchBoundedJson(response, 4 * 1024);
    return healthIdentityMatches(record, body) ? "ready" : "mismatch";
  } catch (error) {
    return refusedConnection(error) ? "refused" : "unavailable";
  }
};
var projectPortRecords = async (storageDir, directory) => {
  if (!validateProjectDirectory(directory) || !path2.isAbsolute(storageDir))
    return null;
  const discoveryDirs = [...new Set([projectHash(directory), legacyProjectHash(directory)])].map((hash) => path2.join(storageDir, "rpc", hash));
  const portFiles = [];
  let exceededDiscoveryLimit = false;
  let readableDirs = 0;
  for (const discoveryDir of discoveryDirs) {
    try {
      const directoryHandle = await fs2.opendir(discoveryDir);
      for await (const entry of directoryHandle) {
        if (!entry.isFile() || !/^port-[^/]+\.json$/.test(entry.name))
          continue;
        if (portFiles.length >= MAX_DISCOVERY_FILES) {
          exceededDiscoveryLimit = true;
          break;
        }
        portFiles.push(path2.join(discoveryDir, entry.name));
      }
      readableDirs += 1;
    } catch (error) {
      if (error.code === "ENOENT")
        continue;
      return null;
    }
  }
  const records = [];
  let sawUnsupportedRecord = exceededDiscoveryLimit;
  for (const filePath of portFiles) {
    try {
      const parsed = await readPortRecord(filePath);
      if (!parsed) {
        sawUnsupportedRecord = true;
        continue;
      }
      records.push(parsed);
    } catch (error) {
      if (error.code !== "ENOENT")
        sawUnsupportedRecord = true;
    }
  }
  records.sort((left, right) => right.started_at - left.started_at);
  return { records, folders: readableDirs, unsupported: sawUnsupportedRecord };
};
var discoverRpcProcesses = async ({ storageDir, directory, limit, fetcher = fetch }) => {
  const listed = await projectPortRecords(storageDir, directory);
  if (!listed)
    throw new Error("rpc-discovery-unreadable");
  const found = [];
  let unclear = listed.unsupported;
  for (const record of listed.records) {
    if (found.length >= limit)
      break;
    if (found.some((other) => other.pid === record.pid))
      continue;
    const health = await healthCheck(record, fetcher);
    if (health === "ready")
      found.push(record);
    else if (health !== "refused")
      unclear = true;
  }
  if (!found.length && unclear)
    throw new Error("rpc-discovery-unclear");
  return found;
};
var discoverRpcEndpoint = async ({
  storageDir,
  directory,
  fetcher = fetch
}) => {
  const found = await projectPortRecords(storageDir, directory);
  if (!found)
    return { endpoint: null, state: "error", sawIdentityMismatch: false, sawUnsupportedRecord: false };
  if (!found.folders)
    return { endpoint: null, state: "missing", sawIdentityMismatch: false, sawUnsupportedRecord: false };
  const { records, unsupported: sawUnsupportedRecord } = found;
  let sawIdentityMismatch = false;
  let sawReachableRecord = false;
  for (const record of records) {
    const health = await healthCheck(record, fetcher);
    if (health === "ready") {
      return { endpoint: record, state: sawUnsupportedRecord ? "partial" : "ready", sawIdentityMismatch, sawUnsupportedRecord };
    }
    if (health === "mismatch")
      sawIdentityMismatch = true;
    else
      sawReachableRecord = true;
  }
  return {
    endpoint: null,
    state: sawIdentityMismatch || sawReachableRecord ? "error" : sawUnsupportedRecord ? "unsupported" : "missing",
    sawIdentityMismatch,
    sawUnsupportedRecord
  };
};
var finiteValue = (object, key, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const value = object[key];
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
};
var booleanValue = (object, key) => typeof object[key] === "boolean" ? object[key] : null;
var safeTtlMs = (value) => {
  if (typeof value !== "string")
    return null;
  if (value === "never")
    return -1;
  const match = value.trim().match(/^(\d+)\s*(ms|s|m|h|d)$/i);
  if (!match)
    return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit === "ms" ? 1 : unit === "s" ? 1000 : unit === "m" ? 60000 : unit === "h" ? 3600000 : 86400000;
  const milliseconds = amount * multiplier;
  return Number.isSafeInteger(milliseconds) ? milliseconds : null;
};
var safeRecompProgress = (value) => {
  if (!isRecord2(value))
    return null;
  const phase = value.phase;
  if (!["recomp", "migration", "done", "failed", "skipped"].includes(String(phase)))
    return null;
  const processedMessages = finiteValue(value, "processedMessages");
  const totalMessages = finiteValue(value, "totalMessages");
  const passCount = finiteValue(value, "passCount");
  const compartmentsCreated = finiteValue(value, "compartmentsCreated");
  if (processedMessages === null || totalMessages === null || passCount === null || compartmentsCreated === null)
    return null;
  const kind = value.kind;
  return {
    kind: kind === "recomp" || kind === "upgrade" || kind === "embed" || kind === "wrapup" ? kind : null,
    phase,
    processedMessages,
    totalMessages,
    passCount,
    compartmentsCreated
  };
};
var mapLiveSidebar = (sidebar, detail) => {
  const recomp = safeRecompProgress(sidebar.recompProgress) ?? (detail ? safeRecompProgress(detail.recompProgress) : null);
  const cacheTtlMs = detail ? finiteValue(detail, "cacheTtlMs", -1) : null;
  const rawCacheTtlMs = cacheTtlMs ?? safeTtlMs(sidebar.cacheTtl);
  const dreamerProgress = sidebar.dreamerProgress;
  return {
    usage: {
      inputTokens: finiteValue(sidebar, "inputTokens"),
      contextLimit: finiteValue(sidebar, "contextLimit"),
      usagePercent: finiteValue(sidebar, "usagePercentage", 0, 100)
    },
    composition: {
      systemPromptTokens: finiteValue(sidebar, "systemPromptTokens"),
      conversationTokens: finiteValue(sidebar, "conversationTokens"),
      toolCallTokens: finiteValue(sidebar, "toolCallTokens"),
      toolDefinitionTokens: finiteValue(sidebar, "toolDefinitionTokens"),
      compartmentTokens: finiteValue(sidebar, "compartmentTokens"),
      factTokens: finiteValue(sidebar, "factTokens"),
      memoryTokens: finiteValue(sidebar, "memoryTokens"),
      docsTokens: finiteValue(sidebar, "docsTokens"),
      profileTokens: finiteValue(sidebar, "profileTokens")
    },
    counts: {
      compartments: finiteValue(sidebar, "compartmentCount"),
      memories: finiteValue(sidebar, "memoryCount"),
      memoryBlocks: finiteValue(sidebar, "memoryBlockCount"),
      pendingOperations: finiteValue(sidebar, "pendingOpsCount"),
      sessionNotes: finiteValue(sidebar, "sessionNoteCount"),
      readySmartNotes: finiteValue(sidebar, "readySmartNoteCount")
    },
    activity: {
      historianRunning: booleanValue(sidebar, "historianRunning"),
      dreamerRunning: dreamerProgress === undefined ? null : dreamerProgress === null ? false : isRecord2(dreamerProgress) ? true : null,
      lastDreamerRunAt: finiteValue(sidebar, "lastDreamerRunAt"),
      historianFailures: detail ? finiteValue(detail, "historianFailureCount") : null
    },
    transform: {
      hasLastError: "lastTransformError" in sidebar && (typeof sidebar.lastTransformError === "string" || sidebar.lastTransformError === null) ? typeof sidebar.lastTransformError === "string" && sidebar.lastTransformError.length > 0 : detail && ("lastTransformError" in detail) && (typeof detail.lastTransformError === "string" || detail.lastTransformError === null) ? typeof detail.lastTransformError === "string" && detail.lastTransformError.length > 0 : null,
      inProgress: booleanValue(sidebar, "compartmentInProgress"),
      recomp
    },
    cache: {
      ttlMs: rawCacheTtlMs,
      remainingMs: detail ? finiteValue(detail, "cacheRemainingMs", -1) : null,
      expired: detail ? booleanValue(detail, "cacheExpired") : null,
      thresholdPercent: finiteValue(sidebar, "executeThreshold", 0, 100),
      compactionEnabled: booleanValue(sidebar, "compaction_enabled")
    }
  };
};
var status = (state, observedAt, capabilities) => ({
  source: "magic-context-rpc",
  state,
  observedAt,
  freshness: state === "ready" || state === "partial" ? "fresh" : "unknown",
  ageMs: 0,
  capabilities
});
var decodeRpcResult = async (response) => ({
  status: response.status,
  body: await fetchBoundedJson(response, MAX_RESPONSE_BYTES)
});
var invokeAllowlistedRpc = async (endpoint, method, parameters, fetcher) => {
  if (!RPC_METHODS.includes(method))
    return { status: 404, body: null };
  const response = await fetcher(`http://127.0.0.1:${endpoint.port}/rpc/${method}`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${endpoint.token}` },
    body: JSON.stringify(parameters),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  return decodeRpcResult(response);
};
var readLiveSidebar = async ({
  storageDir,
  directory,
  sessionId,
  fetcher = fetch,
  now = () => new Date
}) => {
  const observedAt = now().toISOString();
  const discovery = await discoverRpcEndpoint({ storageDir, directory, fetcher });
  if (!discovery.endpoint) {
    const state = discovery.state;
    return {
      status: status(state, observedAt, [
        { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "unavailable" },
        { id: "rpc.bearer-auth", state: discovery.sawUnsupportedRecord ? "unsupported" : "unavailable" },
        { id: "rpc.sidebar-snapshot", state: "unavailable" },
        { id: "rpc.status-detail", state: "unavailable" },
        { id: "rpc.activity-status", state: "unavailable" }
      ]),
      sidebar: null
    };
  }
  if (!sessionId || !validateSessionId(sessionId)) {
    return {
      status: status("partial", observedAt, [
        { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "available" },
        { id: "rpc.bearer-auth", state: "available" },
        { id: "rpc.sidebar-snapshot", state: "unavailable" },
        { id: "rpc.status-detail", state: "unavailable" },
        { id: "rpc.activity-status", state: "unavailable" }
      ]),
      sidebar: null
    };
  }
  const parameters = { sessionId, directory };
  let sidebarReply;
  try {
    sidebarReply = await invokeAllowlistedRpc(discovery.endpoint, "sidebar-snapshot", parameters, fetcher);
  } catch {
    return {
      status: status("error", now().toISOString(), [
        { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "available" },
        { id: "rpc.bearer-auth", state: "available" },
        { id: "rpc.sidebar-snapshot", state: "unavailable" },
        { id: "rpc.status-detail", state: "unavailable" },
        { id: "rpc.activity-status", state: "unavailable" }
      ]),
      sidebar: null
    };
  }
  if (!sidebarReply.body || sidebarReply.status < 200 || sidebarReply.status >= 300 || !isRecord2(sidebarReply.body)) {
    const unsupported = sidebarReply.status === 404;
    return {
      status: status(unsupported ? "unsupported" : "error", now().toISOString(), [
        { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "available" },
        { id: "rpc.bearer-auth", state: sidebarReply.status === 401 ? "unavailable" : "available" },
        { id: "rpc.sidebar-snapshot", state: unsupported ? "unsupported" : "unavailable" },
        { id: "rpc.status-detail", state: "unavailable" },
        { id: "rpc.activity-status", state: "unavailable" }
      ]),
      sidebar: null
    };
  }
  const rawSidebar = sidebarReply.body;
  if (typeof rawSidebar.error === "string") {
    return {
      status: status("error", now().toISOString(), [
        { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "available" },
        { id: "rpc.bearer-auth", state: "available" },
        { id: "rpc.sidebar-snapshot", state: "unavailable" },
        { id: "rpc.status-detail", state: "unavailable" },
        { id: "rpc.activity-status", state: "unavailable" }
      ]),
      sidebar: null
    };
  }
  if (rawSidebar.sessionId !== sessionId) {
    return {
      status: status("partial", now().toISOString(), [
        { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "available" },
        { id: "rpc.bearer-auth", state: "available" },
        { id: "rpc.sidebar-snapshot", state: "partial" },
        { id: "rpc.status-detail", state: "unavailable" },
        { id: "rpc.activity-status", state: "unavailable" }
      ]),
      sidebar: null
    };
  }
  let detail = null;
  let detailCapability = "unavailable";
  let bearerRejected = false;
  try {
    const result = await invokeAllowlistedRpc(discovery.endpoint, "status-detail", parameters, fetcher);
    bearerRejected = result.status === 401;
    if (result.status === 404)
      detailCapability = "unsupported";
    else if (result.status >= 200 && result.status < 300 && isRecord2(result.body) && typeof result.body.error === "string")
      detailCapability = "unavailable";
    else if (result.status >= 200 && result.status < 300 && isRecord2(result.body) && result.body.sessionId === sessionId) {
      detail = result.body;
      const hasCurrentStatusFields = finiteValue(detail, "cacheTtlMs", -1) !== null && finiteValue(detail, "cacheRemainingMs", -1) !== null && typeof detail.cacheExpired === "boolean" && finiteValue(detail, "historianFailureCount") !== null;
      detailCapability = hasCurrentStatusFields ? "available" : "partial";
    } else if (result.body && isRecord2(result.body))
      detailCapability = "partial";
  } catch {
    detailCapability = "unavailable";
  }
  const sidebar = mapLiveSidebar(rawSidebar, detail);
  const requiredUsage = sidebar.usage.inputTokens !== null && sidebar.usage.contextLimit !== null && sidebar.usage.usagePercent !== null;
  const compositionValues = Object.values(sidebar.composition);
  const countValues = Object.values(sidebar.counts);
  const compositionCapability = compositionValues.every((value) => value !== null) ? "available" : "partial";
  const countsCapability = countValues.every((value) => value !== null) ? "available" : "partial";
  const transformCapability = sidebar.transform.hasLastError !== null && sidebar.transform.inProgress !== null && "recompProgress" in rawSidebar && (rawSidebar.recompProgress === null || safeRecompProgress(rawSidebar.recompProgress) !== null) ? "available" : "partial";
  const validLastDreamerRunAt = rawSidebar.lastDreamerRunAt === null || finiteValue(rawSidebar, "lastDreamerRunAt") !== null;
  const activityCapability = typeof rawSidebar.historianRunning === "boolean" && "lastDreamerRunAt" in rawSidebar && validLastDreamerRunAt && "dreamerProgress" in rawSidebar ? "available" : "partial";
  const cacheCapability = sidebar.cache.ttlMs !== null || sidebar.cache.thresholdPercent !== null ? "available" : "partial";
  const state = requiredUsage && discovery.state === "ready" && detailCapability === "available" && compositionCapability === "available" && countsCapability === "available" && activityCapability === "available" && transformCapability === "available" && cacheCapability === "available" ? "ready" : "partial";
  return {
    status: status(state, now().toISOString(), [
      { id: "rpc.discovery", state: discovery.sawUnsupportedRecord ? "partial" : "available" },
      { id: "rpc.bearer-auth", state: bearerRejected ? "unavailable" : "available" },
      { id: "rpc.sidebar-snapshot", state: requiredUsage ? "available" : "partial" },
      { id: "rpc.sidebar-composition", state: compositionCapability },
      { id: "rpc.sidebar-counts", state: countsCapability },
      { id: "rpc.status-detail", state: detailCapability },
      { id: "rpc.activity-status", state: activityCapability },
      { id: "rpc.transform-status", state: transformCapability },
      { id: "rpc.cache-status", state: cacheCapability }
    ]),
    sidebar
  };
};

// service/diagnostics.ts
var MAX_CACHE_ROWS = 50;
var MESSAGE_TABLES = ["message", "session_message"];
var OPENCODE_HARNESSES = ["opencode", "opencode2"];
var USAGE_COLUMNS = [
  "last_input_tokens",
  "last_context_percentage",
  "last_usage_percentage",
  "last_usage_context_limit"
];
var sqliteNumberSchema = union([
  number2(),
  bigint2(),
  string2().check(_trim(), _minLength(1))
]);
var sqliteStringSchema = string2().check(_minLength(1));
var sqliteModulePromise = null;
var loadSqlite = () => {
  sqliteModulePromise ??= import("node:sqlite").catch(() => null);
  return sqliteModulePromise;
};
var fileState = (filePath) => new Promise((resolve) => {
  stat(filePath, (error) => {
    if (!error)
      resolve("ready");
    else
      resolve(error.code === "ENOENT" ? "missing" : "error");
  });
});
var finiteNumber = (value) => {
  const parsed = sqliteNumberSchema.safeParse(value);
  if (!parsed.success)
    return null;
  const number = Number(parsed.data);
  return Number.isFinite(number) ? number : null;
};
var stringValue = (value) => {
  const parsed = sqliteStringSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
var timestamp = (value) => {
  const text = sqliteStringSchema.safeParse(value);
  if (text.success) {
    const parsed = Date.parse(text.data);
    if (Number.isFinite(parsed))
      return new Date(parsed).toISOString();
  }
  const number = finiteNumber(value);
  if (number === null)
    return null;
  const milliseconds = number < 1000000000000 ? number * 1000 : number;
  const parsed = new Date(milliseconds);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};
var ratio = (cacheRead, cacheWrite, inputTokens) => {
  if (cacheRead === null || inputTokens === null)
    return null;
  const prompt = cacheRead + (cacheWrite ?? 0) + inputTokens;
  return prompt <= 0 ? null : Math.max(0, Math.min(1, cacheRead / prompt));
};
var REASON_CAUSES = new Map(Object.entries({
  threshold: ["pressure_refold", "fit_retry"],
  cache: ["ttl_idle", "ttl_expiry"],
  compaction: ["host_compaction"],
  materialized: [
    "system_hash",
    "model_change",
    "project_memory_epoch",
    "explicit_flush",
    "user_flush",
    "user_wrapup",
    "pending_materialization",
    "variant_change",
    "recomp",
    "boundary_repair",
    "host_history_change",
    "thinking_hold",
    "mutation_drift",
    "max_mutation_id",
    "first_render",
    "upgrade_state",
    "cached_m1_missing",
    "project_change",
    "compartment_render_epoch",
    "m1_delta",
    "epoch_change",
    "coverage_fold",
    "profile_transition",
    "tag_identity_repair",
    "latest_turn_thinking_removed"
  ]
}).flatMap(([cause, reasons]) => reasons.map((reason) => [reason, cause])));
var reasonCause = (reason) => REASON_CAUSES.get(reason.match(/(?:^|;)materialize_reason=([a-z0-9_]+)/)?.[1] ?? reason) ?? (reason.startsWith("lkg_frozen_release") ? "materialized" : undefined);
var safeCause = (decision, reason, emergency) => {
  if (emergency === 1)
    return "emergency";
  const normalizedDecision = (decision ?? "").toLowerCase();
  if (normalizedDecision.includes("material"))
    return "materialized";
  if (normalizedDecision.includes("threshold"))
    return "threshold";
  if (normalizedDecision.includes("compact"))
    return "compaction";
  if (normalizedDecision.includes("cache"))
    return "cache";
  const combined = (reason ?? "").toLowerCase();
  const known = reasonCause(combined);
  if (known)
    return known;
  if (combined.includes("threshold"))
    return "threshold";
  if (combined.includes("material"))
    return "materialized";
  if (combined.includes("compact"))
    return "compaction";
  if (combined.includes("cache"))
    return "cache";
  return combined.trim() ? "unknown" : null;
};
var quoteIdentifier = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
var tableNames = (database) => {
  const rows = database.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").all();
  const names = new Set;
  for (const row of rows) {
    const name = stringValue(row.name);
    if (name)
      names.add(name);
  }
  return names;
};
var tableColumns = (database, table) => {
  const rows = database.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all();
  const names = new Set;
  for (const row of rows) {
    const name = stringValue(row.name);
    if (name)
      names.add(name);
  }
  return names;
};
var projectIdentity = (database, sessionId) => {
  const columns = tableColumns(database, "session_projects");
  if (!columns.has("session_id") || !columns.has("project_path"))
    return null;
  const row = database.prepare("SELECT project_path FROM session_projects WHERE session_id = ? LIMIT 1").get(sessionId);
  return stringValue(row?.project_path);
};
var projectMemoryCount = (database, sessionId) => {
  const columns = tableColumns(database, "memories");
  if (!sessionId || !columns.has("project_path") || !columns.has("status"))
    return null;
  const project = projectIdentity(database, sessionId);
  if (!project)
    return null;
  const row = database.prepare("SELECT COUNT(*) AS count FROM memories WHERE project_path = ? AND status = 'active'").get(project);
  return finiteNumber(row?.count);
};
var sessionNoteCount = (database, sessionId) => {
  const columns = tableColumns(database, "notes");
  if (!sessionId || !["session_id", "type", "status"].every((column) => columns.has(column)))
    return null;
  const row = database.prepare("SELECT COUNT(*) AS count FROM notes WHERE session_id = ? AND type = 'session' AND status = 'active'").get(sessionId);
  return finiteNumber(row?.count);
};
var countRows = (database, table, sessionId) => {
  const columns = tableColumns(database, table);
  if (!columns.size)
    return null;
  const clauses = [];
  const parameters = [];
  if (sessionId && columns.has("session_id")) {
    clauses.push(`${quoteIdentifier("session_id")} = ?`);
    parameters.push(sessionId);
  }
  if (columns.has("deleted_at"))
    clauses.push(`${quoteIdentifier("deleted_at")} IS NULL`);
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const result = database.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}${where}`).get(...parameters);
  return finiteNumber(result?.count);
};
var COUNT_COLUMNS = {
  compartments: [],
  memories: ["project_path", "status"],
  session_projects: ["session_id", "project_path"],
  pending_ops: [],
  notes: ["session_id", "type", "status"]
};
var hasCountSchema = (database) => Object.entries(COUNT_COLUMNS).every(([table, required]) => {
  const columns = tableColumns(database, table);
  return columns.size > 0 && required.every((column) => columns.has(column));
});
var usageFromContextDb = (database, sessionId) => {
  if (!sessionId)
    return null;
  const tables = tableNames(database);
  if (!tables.has("session_meta"))
    return null;
  const columns = tableColumns(database, "session_meta");
  if (!columns.has("session_id"))
    return null;
  const selected = USAGE_COLUMNS.filter((column) => columns.has(column));
  if (!selected.length)
    return null;
  const filters = [`${quoteIdentifier("session_id")} = ?`];
  const parameters = [sessionId];
  if (columns.has("harness")) {
    filters.push(`${quoteIdentifier("harness")} IN (?, ?)`);
    parameters.push(...OPENCODE_HARNESSES);
  }
  const fields = selected.map(quoteIdentifier).join(", ");
  const row = database.prepare(`SELECT ${fields} FROM ${quoteIdentifier("session_meta")} WHERE ${filters.join(" AND ")} LIMIT 1`).get(...parameters);
  if (!row)
    return null;
  const usagePercent = finiteNumber(row.last_context_percentage) ?? finiteNumber(row.last_usage_percentage);
  return {
    inputTokens: finiteNumber(row.last_input_tokens),
    contextLimit: finiteNumber(row.last_usage_context_limit),
    usagePercent: usagePercent === null ? null : Math.max(0, Math.min(100, usagePercent))
  };
};
var savedSessionColumns = [
  "last_response_time",
  "system_prompt_tokens",
  "conversation_tokens",
  "tool_call_tokens",
  "compartment_in_progress",
  "cache_ttl"
];
var savedFromContextDb = (database, sessionId) => {
  if (!sessionId)
    return null;
  const columns = tableColumns(database, "session_meta");
  const selected = savedSessionColumns.filter((column) => columns.has(column));
  const harnessFilter = columns.has("harness") ? ` AND harness IN (${OPENCODE_HARNESSES.map(() => "?").join(", ")})` : "";
  const row = columns.has("session_id") && selected.length ? database.prepare(`SELECT ${selected.map(quoteIdentifier).join(", ")} FROM session_meta WHERE session_id = ?${harnessFilter} LIMIT 1`).get(sessionId, ...harnessFilter ? OPENCODE_HARNESSES : []) : undefined;
  const savedAt = (finiteNumber(row?.last_response_time) ?? 0) > 0 ? timestamp(row?.last_response_time) : null;
  const tokens = (value) => savedAt ? finiteNumber(value) : null;
  const inProgress = finiteNumber(row?.compartment_in_progress);
  const cacheTtl = stringValue(row?.cache_ttl);
  const project = projectIdentity(database, sessionId);
  const taskColumns = tableColumns(database, "task_schedule_state");
  const lastRun = project && taskColumns.has("project_path") && taskColumns.has("last_run_at") ? finiteNumber(database.prepare("SELECT MAX(last_run_at) AS last_run_at FROM task_schedule_state WHERE project_path = ?").get(project)?.last_run_at) : null;
  return {
    source: "magic-context-db",
    savedAt,
    systemPromptTokens: tokens(row?.system_prompt_tokens),
    conversationTokens: tokens(row?.conversation_tokens),
    toolCallTokens: tokens(row?.tool_call_tokens),
    compartmentInProgress: inProgress === null ? null : inProgress !== 0,
    cacheTtl: cacheTtl && /^(never|\d{1,6}\s*(ms|s|m|h|d))$/i.test(cacheTtl) ? cacheTtl : null,
    lastDreamerRunAt: lastRun ? timestamp(lastRun) : null
  };
};
var contextDatabase = async (filePath, sessionId, messageIds, sqlite) => {
  if (!sqlite)
    return { state: "unsupported", counts: null, context: null, causes: new Map, transformDecisionsCapability: "unsupported" };
  const pathState = await fileState(filePath);
  if (pathState !== "ready")
    return { state: pathState, counts: null, context: null, causes: new Map, transformDecisionsCapability: "unavailable" };
  let database = null;
  try {
    database = openDatabase(sqlite, filePath);
    const tables = tableNames(database);
    const counts = {
      compartments: tables.has("compartments") ? countRows(database, "compartments", sessionId) : null,
      memories: projectMemoryCount(database, sessionId),
      pendingOps: tables.has("pending_ops") ? countRows(database, "pending_ops", sessionId) : null,
      sessionNotes: sessionNoteCount(database, sessionId)
    };
    const context = usageFromContextDb(database, sessionId);
    const saved = savedFromContextDb(database, sessionId);
    const causes = readDecisionCauses(database, sessionId, messageIds);
    let transformDecisionsCapability = "unsupported";
    if (tables.has("transform_decisions")) {
      const columns = tableColumns(database, "transform_decisions");
      const hasDecisionFields = ["decision", "materialize_reason", "emergency"].some((column) => columns.has(column));
      transformDecisionsCapability = columns.has("session_id") && columns.has("message_id") && hasDecisionFields ? "available" : "partial";
    }
    return {
      state: hasCountSchema(database) ? "ready" : "partial",
      counts,
      context,
      causes,
      saved,
      transformDecisionsCapability
    };
  } catch {
    return { state: "error", counts: null, context: null, causes: new Map, transformDecisionsCapability: "unavailable" };
  } finally {
    database?.close();
  }
};
var readDecisionCauses = (database, sessionId, messageIds) => {
  if (!sessionId || !messageIds.length || !tableNames(database).has("transform_decisions"))
    return new Map;
  const columns = tableColumns(database, "transform_decisions");
  if (!columns.has("session_id") || !columns.has("message_id"))
    return new Map;
  const selected = ["message_id", "decision", "materialize_reason", "emergency"].filter((column) => columns.has(column));
  if (selected.length < 2)
    return new Map;
  const filters = [`${quoteIdentifier("session_id")} = ?`];
  const parameters = [sessionId];
  if (columns.has("harness")) {
    filters.push(`${quoteIdentifier("harness")} IN (?, ?)`);
    parameters.push(...OPENCODE_HARNESSES);
  }
  filters.push(`${quoteIdentifier("message_id")} IN (${messageIds.map(() => "?").join(", ")})`);
  parameters.push(...messageIds);
  const rows = database.prepare(`SELECT ${selected.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier("transform_decisions")} WHERE ${filters.join(" AND ")} LIMIT ${messageIds.length}`).all(...parameters);
  const causes = new Map;
  for (const row of rows) {
    const id = stringValue(row.message_id);
    if (!id)
      continue;
    const cause = safeCause(stringValue(row.decision), stringValue(row.materialize_reason), finiteNumber(row.emergency));
    if (cause)
      causes.set(id, cause);
  }
  return causes;
};
var messageSource = (database, table) => {
  const columns = tableColumns(database, table);
  const timeColumn = columns.has("time_created") ? "time_created" : columns.has("created_at") ? "created_at" : null;
  if (!columns.has("id") || !columns.has("session_id") || !columns.has("data") || !timeColumn)
    return null;
  const roleExpression = columns.has("type") ? quoteIdentifier("type") : `CASE WHEN json_valid(${quoteIdentifier("data")}) THEN json_extract(${quoteIdentifier("data")}, '$.role') END`;
  return { table, timeColumn, roleExpression };
};
var sessionMessageSource = (database, sources, sessionId) => {
  let selected = sources[0];
  if (sources.length === 1)
    return selected;
  let newest = -Infinity;
  for (const source of sources) {
    const row = database.prepare(`SELECT ${quoteIdentifier(source.timeColumn)} AS created_at FROM ${quoteIdentifier(source.table)}
       WHERE ${quoteIdentifier("session_id")} = ? AND ${source.roleExpression} = 'assistant'
       ORDER BY ${quoteIdentifier(source.timeColumn)} DESC LIMIT 1`).get(sessionId);
    const at = Date.parse(timestamp(row?.created_at) ?? "");
    if (at > newest) {
      newest = at;
      selected = source;
    }
  }
  return selected;
};
var openCodeCacheEvents = (database, sessionId) => {
  if (!sessionId)
    return { state: "partial", lastInputTokens: null, events: [] };
  const tables = tableNames(database);
  const sources = MESSAGE_TABLES.filter((name) => tables.has(name)).map((name) => messageSource(database, name)).filter((source) => source !== null);
  if (!sources.length)
    return { state: "partial", lastInputTokens: null, events: [] };
  const { table, timeColumn, roleExpression } = sessionMessageSource(database, sources, sessionId);
  const filters = [`${roleExpression} = 'assistant'`, `${quoteIdentifier("session_id")} = ?`];
  const parameters = [sessionId];
  const rows = database.prepare(`
    SELECT ${quoteIdentifier("id")} AS message_id, ${quoteIdentifier(timeColumn)} AS created_at,
      ${roleExpression} AS role,
      json_extract(${quoteIdentifier("data")}, '$.tokens.input') AS input_tokens,
      json_extract(${quoteIdentifier("data")}, '$.tokens.cache.read') AS cache_read,
      json_extract(${quoteIdentifier("data")}, '$.tokens.cache.write') AS cache_write,
      json_extract(${quoteIdentifier("data")}, '$.tokens.total') AS total_tokens
    FROM ${quoteIdentifier(table)} WHERE ${filters.join(" AND ")}
    ORDER BY ${quoteIdentifier(timeColumn)} DESC LIMIT ${MAX_CACHE_ROWS}
  `).all(...parameters);
  const events = [];
  let assistantRows = 0;
  let usageShapeSeen = false;
  for (const row of rows) {
    if (stringValue(row.role) !== "assistant")
      continue;
    assistantRows += 1;
    const inputTokens = finiteNumber(row.input_tokens);
    const cacheRead = finiteNumber(row.cache_read);
    const cacheWrite = finiteNumber(row.cache_write);
    const rowTotalTokens = finiteNumber(row.total_tokens);
    usageShapeSeen ||= inputTokens !== null || cacheRead !== null || cacheWrite !== null || rowTotalTokens !== null;
    const totalTokens = rowTotalTokens ?? [inputTokens, cacheRead, cacheWrite].reduce((sum, value) => sum + (value ?? 0), 0);
    if (totalTokens <= 0)
      continue;
    const messageId = stringValue(row.message_id);
    events.push({
      messageId,
      event: {
        at: timestamp(row.created_at),
        inputTokens,
        cacheRead,
        cacheWrite,
        totalTokens,
        hitRatio: ratio(cacheRead, cacheWrite, inputTokens),
        cause: null
      }
    });
  }
  return {
    state: assistantRows > 0 && !usageShapeSeen ? "partial" : "ready",
    lastInputTokens: events[0]?.event.inputTokens ?? null,
    events
  };
};
var openCodeDatabase = async (filePath, sessionId, sqlite) => {
  if (!sqlite)
    return { state: "unsupported", lastInputTokens: null, events: [] };
  const pathState = await fileState(filePath);
  if (pathState !== "ready")
    return { state: pathState, lastInputTokens: null, events: [] };
  let database = null;
  try {
    database = openDatabase(sqlite, filePath);
    return openCodeCacheEvents(database, sessionId);
  } catch {
    return { state: "error", lastInputTokens: null, events: [] };
  } finally {
    database?.close();
  }
};
var statusFor = (source, state, observedAt, capabilities) => ({
  source,
  state,
  observedAt,
  freshness: state === "ready" || state === "partial" ? "fresh" : "unknown",
  ageMs: 0,
  capabilities
});
var MagicContextDatabaseProvider = {
  read: contextDatabase
};
var OpenCodeUsageProvider = {
  read: openCodeDatabase
};
var emptyDatabaseDiagnostics = () => ({
  magicContext: { counts: null, context: null },
  openCode: { lastInputTokens: null, cacheEvents: [] }
});
var readDatabaseProviders = async ({
  sessionId,
  paths,
  sqlite: sqliteOverride,
  now = () => new Date
}) => {
  const sqlite = sqliteOverride === undefined ? await loadSqlite() : sqliteOverride;
  const openCode = await OpenCodeUsageProvider.read(paths.openCodeDatabase, sessionId, sqlite);
  const messageIds = openCode.events.flatMap(({ messageId }) => messageId ? [messageId] : []);
  const contextWithCauses = await MagicContextDatabaseProvider.read(paths.magicContextDatabase, sessionId, messageIds, sqlite);
  const observedAt = now().toISOString();
  const mcCountValues = contextWithCauses.counts ? Object.values(contextWithCauses.counts) : [];
  const mcCountsCapability = contextWithCauses.state === "unsupported" ? "unsupported" : contextWithCauses.state === "missing" || contextWithCauses.state === "error" ? "unavailable" : contextWithCauses.counts && mcCountValues.every((value) => value !== null) ? "available" : "partial";
  const magicContextStatus = statusFor("magic-context-db", contextWithCauses.state, observedAt, [
    { id: "db.session-counts", state: mcCountsCapability },
    { id: "db.session-usage", state: contextWithCauses.state === "unsupported" ? "unsupported" : contextWithCauses.state === "missing" || contextWithCauses.state === "error" ? "unavailable" : contextWithCauses.context ? "available" : "partial" },
    { id: "db.transform-decisions", state: contextWithCauses.state === "unsupported" ? "unsupported" : contextWithCauses.state === "missing" || contextWithCauses.state === "error" ? "unavailable" : contextWithCauses.transformDecisionsCapability }
  ]);
  const openCodeStatus = statusFor("opencode-db", openCode.state, observedAt, [
    { id: "db.assistant-usage", state: openCode.state === "ready" ? "available" : openCode.state === "partial" ? "partial" : openCode.state === "unsupported" ? "unsupported" : "unavailable" }
  ]);
  return {
    saved: contextWithCauses.saved ?? null,
    database: {
      magicContext: {
        counts: contextWithCauses.counts,
        context: contextWithCauses.context
      },
      openCode: {
        lastInputTokens: openCode.lastInputTokens,
        cacheEvents: openCode.events.map(({ messageId, event }) => ({
          ...event,
          cause: messageId ? contextWithCauses.causes.get(messageId) ?? null : null
        }))
      }
    },
    magicContextStatus,
    openCodeStatus
  };
};
var unavailableStatus = (source, observedAt) => statusFor(source, "error", observedAt, []);
var noProjectStatus = (observedAt) => statusFor("magic-context-rpc", "missing", observedAt, [
  { id: "rpc.bearer-auth", state: "unavailable" },
  { id: "rpc.sidebar-snapshot", state: "unavailable" },
  { id: "rpc.status-detail", state: "unavailable" }
]);
var buildSnapshot = async ({
  sessionId,
  directory,
  paths,
  logStatus,
  configurationValid = true,
  now = () => new Date
}) => {
  const observedAt = now().toISOString();
  if (!configurationValid) {
    return {
      schemaVersion: 2,
      observedAt,
      sessionId,
      sources: {
        liveRpc: unavailableStatus("magic-context-rpc", observedAt),
        magicContextDatabase: unavailableStatus("magic-context-db", observedAt),
        openCodeDatabase: unavailableStatus("opencode-db", observedAt),
        logTail: logStatus
      },
      liveSidebar: null,
      savedSidebar: null,
      database: emptyDatabaseDiagnostics()
    };
  }
  const [live, databases] = await Promise.all([
    directory ? readLiveSidebar({ storageDir: paths.magicContextStorageDir, directory, sessionId, now }) : Promise.resolve({ status: noProjectStatus(now().toISOString()), sidebar: null }),
    asOneRead(() => readDatabaseProviders({ sessionId, paths, now }))
  ]);
  return {
    schemaVersion: 2,
    observedAt,
    sessionId,
    sources: {
      liveRpc: live.status,
      magicContextDatabase: databases.magicContextStatus,
      openCodeDatabase: databases.openCodeStatus,
      logTail: logStatus
    },
    liveSidebar: live.sidebar,
    savedSidebar: live.sidebar ? null : databases.saved,
    database: databases.database
  };
};

// service/dashboard-db.ts
var openReadOnly = async (filePath) => {
  const sqlite = await loadSqlite();
  if (!sqlite)
    return { state: "unsupported" };
  const state = await fileState(filePath);
  if (state !== "ready")
    return { state: state === "missing" ? "missing" : "error" };
  try {
    return { state: "ready", database: openDatabase(sqlite, filePath) };
  } catch {
    return { state: "error" };
  }
};
var eventLoopTurn = () => new Promise((resolve) => setImmediate(resolve));
var readFrom = async (filePath, read) => {
  const opened = await openReadOnly(filePath);
  if (opened.state !== "ready")
    return { state: opened.state, value: null };
  try {
    const value = await read(opened.database);
    return value === null ? { state: "unsupported", value: null } : { state: "ready", value };
  } catch {
    return { state: "error", value: null };
  } finally {
    opened.database.close();
  }
};
var readBoth = async (paths, read) => {
  const openCode = await openReadOnly(paths.openCodeDatabase);
  if (openCode.state !== "ready")
    return { state: openCode.state, value: null };
  try {
    return await readFrom(paths.magicContextDatabase, (magicContext) => read(magicContext, openCode.database));
  } finally {
    openCode.database.close();
  }
};
var IDLE_CLOSE_MS = 15000;
var PARTS = ["", "-wal", "-shm"];
var connections = new Map;
var idle;
var drop = (filePath) => {
  connections.get(filePath)?.database.close();
  connections.delete(filePath);
};
var closeWhenIdle = () => {
  clearTimeout(idle);
  idle = setTimeout(() => [...connections.keys()].forEach(drop), IDLE_CLOSE_MS);
  idle.unref?.();
};
var identity = (found) => `${found.dev}:${found.ino}`;
var filesAt = async (filePath) => {
  try {
    const files = await Promise.all(PARTS.map((part) => stat2(filePath + part).then(identity, (error) => {
      if (error.code === "ENOENT")
        return null;
      throw error;
    })));
    return files[0] ? { files } : { state: "missing" };
  } catch {
    return { state: "error" };
  }
};
var replaced = (kept, files) => kept.files.some((known, part) => known !== null && known !== files[part]);
var readBothKept = async (paths, read) => {
  const sqlite = await loadSqlite();
  if (!sqlite)
    return { state: "unsupported", value: null };
  const wanted = [paths.openCodeDatabase, paths.magicContextDatabase];
  const found = await Promise.all(wanted.map(filesAt));
  const databases = [];
  try {
    for (const [index, filePath] of wanted.entries()) {
      const now = found[index];
      if ("state" in now) {
        drop(filePath);
        return { state: now.state, value: null };
      }
      let kept = connections.get(filePath);
      if (!kept || replaced(kept, now.files)) {
        drop(filePath);
        kept = { database: openDatabase(sqlite, filePath), files: now.files };
        connections.set(filePath, kept);
      }
      databases.push(kept.database);
    }
    const value = read(databases[1], databases[0]);
    for (const filePath of wanted) {
      const kept = connections.get(filePath);
      kept.files = kept.files.map((known, part) => {
        const created = known === null ? statSync(filePath + PARTS[part], { throwIfNoEntry: false }) : undefined;
        return created ? identity(created) : known;
      });
    }
    return value === null ? { state: "unsupported", value: null } : { state: "ready", value };
  } catch {
    wanted.forEach(drop);
    return { state: "error", value: null };
  } finally {
    closeWhenIdle();
  }
};
var hasColumns = (columns, ...wanted) => wanted.every((column) => columns.has(column));

// service/dashboard-sessions.ts
var STORES = [
  { harness: "opencode2", sessions: "session_v2", messages: "session_message" },
  { harness: "opencode", sessions: "session", messages: "message" }
];
var identityLookup = (magicContext) => {
  if (!hasColumns(tableColumns(magicContext, "session_projects"), "session_id", "harness", "project_path"))
    return null;
  const exact = new Map;
  const any = new Map;
  for (const row of magicContext.prepare("SELECT session_id, harness, project_path FROM session_projects").all()) {
    const id = stringValue(row.session_id);
    const identity = stringValue(row.project_path);
    if (!id || !identity)
      continue;
    exact.set(`${stringValue(row.harness)}
${id}`, identity);
    if (!any.has(id))
      any.set(id, identity);
  }
  return (harness, id) => exact.get(`${harness}
${id}`) ?? any.get(id) ?? "";
};
var subagents = (magicContext) => {
  if (!hasColumns(tableColumns(magicContext, "session_meta"), "session_id", "harness", "is_subagent"))
    return new Set;
  return new Set(magicContext.prepare("SELECT session_id FROM session_meta WHERE harness IN ('opencode', 'opencode2') AND is_subagent != 0").all().map((row) => stringValue(row.session_id) ?? ""));
};
var readSessions = (magicContext, openCode) => {
  const identityOf = identityLookup(magicContext);
  if (!identityOf)
    return null;
  const subagentIds = subagents(magicContext);
  const projects = hasColumns(tableColumns(openCode, "project"), "id", "name", "worktree");
  const owned = new Set;
  const sessions = [];
  let readable = false;
  for (const store of STORES) {
    const columns = tableColumns(openCode, store.sessions);
    if (!hasColumns(columns, "id", "directory", "time_updated"))
      continue;
    readable = true;
    const field = (name) => columns.has(name) ? `s.${name}` : "NULL";
    const rows = openCode.prepare(`
      SELECT s.id AS id, ${field("title")} AS title, s.directory AS directory, s.time_updated AS updated,
        ${field("time_archived")} AS archived, ${field("parent_id")} AS parent_id,
        ${projects && columns.has("project_id") ? "p.name" : "NULL"} AS name,
        ${projects && columns.has("project_id") ? "p.worktree" : "NULL"} AS worktree
      FROM ${store.sessions} s ${projects && columns.has("project_id") ? "LEFT JOIN project p ON p.id = s.project_id" : ""}
    `).all();
    for (const row of rows) {
      const id = stringValue(row.id);
      if (!id || owned.has(id))
        continue;
      owned.add(id);
      sessions.push({
        id,
        harness: store.harness,
        title: stringValue(row.title) ?? "",
        projectName: stringValue(row.name) ?? "",
        worktree: stringValue(row.worktree) ?? "",
        directory: stringValue(row.directory) ?? "",
        updatedAt: finiteNumber(row.updated) ?? 0,
        archived: row.archived !== null,
        parentId: stringValue(row.parent_id) ?? "",
        identity: identityOf(store.harness, id),
        subagent: subagentIds.has(id)
      });
    }
  }
  return readable ? sessions : null;
};

// service/redaction.ts
var SECRET_WORDS = [
  "key",
  "token",
  "secret",
  "password",
  "auth",
  "authorization",
  "bearer",
  "credential"
];
var SECRET_SEGMENT_PATTERN = new RegExp(`^(?:${SECRET_WORDS.map((w) => `${w}s?`).join("|")})$`, "i");
var TRAILING_DESCRIPTORS = new Set(["id", "ids", "value", "values", "header", "headers"]);
function redactionTypeForKey(key) {
  const normalized = key.replace(/\\/g, "").trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, "_");
  const suffix = normalized.split(".").filter(Boolean).at(-1) ?? normalized;
  return suffix || "secret";
}
var NON_SECRET_PLACEHOLDERS = new Set([
  "true",
  "false",
  "null",
  "undefined",
  "unavailable",
  "unknown",
  "none"
]);
function isNonSecretScalarValue(value) {
  const v = value.trim();
  if (NON_SECRET_PLACEHOLDERS.has(v))
    return true;
  return /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:ns|us|µs|ms|s|m|min|h|b|kb|mb|gb|kib|mib|gib|%)?$/i.test(v);
}
var trailingDelimiters = (value) => {
  let start = value.length;
  while (start > 0 && ";,)]\\".includes(value[start - 1]))
    start -= 1;
  return value.slice(start);
};
var SECRET_QUALIFIERS = new Set([
  "api",
  "access",
  "private",
  "client",
  "auth",
  "authorization",
  "secret",
  "bearer",
  "session",
  "refresh",
  "service",
  "x",
  "openai",
  "anthropic",
  "google",
  "github",
  "huggingface",
  "aws",
  "azure",
  "id"
]);
var UNQUALIFIED_SECRET_SEGMENT_PATTERN = /^(?:password|secret|credential|bearer|authorization)s?$/;
function isSecretKey(key) {
  const segments = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[._-]+/).filter(Boolean);
  if (segments.length === 0)
    return false;
  if (segments.length === 1) {
    const first = segments[0];
    return Boolean(first && SECRET_SEGMENT_PATTERN.test(first));
  }
  for (let i = 0;i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || !SECRET_SEGMENT_PATTERN.test(seg))
      continue;
    let trailingOk = true;
    for (let j = i + 1;j < segments.length; j++) {
      const tail = segments[j];
      if (!tail)
        continue;
      if (TRAILING_DESCRIPTORS.has(tail))
        continue;
      if (SECRET_SEGMENT_PATTERN.test(tail))
        continue;
      trailingOk = false;
      break;
    }
    if (!trailingOk)
      continue;
    if (UNQUALIFIED_SECRET_SEGMENT_PATTERN.test(seg))
      return true;
    for (let k = i - 1;k >= 0; k--) {
      const lead = segments[k];
      if (lead && SECRET_QUALIFIERS.has(lead))
        return true;
    }
  }
  return false;
}
function isRedactionPlaceholder(value) {
  const v = value.trim();
  return v.startsWith("<") && v.indexOf("<", 1) === -1 && v.indexOf(">") === v.length - 1 && v.includes("REDACTED");
}
var QUOTED_VALUE_SOURCES = [
  String.raw`(?<open>["'])(?<value>(?:\\[^\r\n]?|(?!\k<open>)[^\\\r\n])*)(?<close>\k<open>?)`,
  String.raw`(?<open>\\")(?<value>(?:\\{4}|\\{3}"|\\(?!")|[^"\\\r\n])*)(?<close>(?:\\")?)`
];
function quotedValuePatterns(prefixSource, typeFor) {
  return QUOTED_VALUE_SOURCES.map((valueSource) => ({
    pattern: new RegExp(`(?<prefix>${prefixSource})${valueSource}`, "gi"),
    replacement: (full, ...args) => {
      const { prefix, key, separator, open, value, close } = args.at(-1);
      const type = typeFor(key, separator);
      if (type === null || value.trim() === "" || isNonSecretScalarValue(value) || separator !== undefined && isRedactionPlaceholder(value)) {
        return full;
      }
      return `${prefix}${open}<REDACTED:${type}>${close}`;
    }
  }));
}
function quotedCredentialType(key, separator) {
  if (separator === "=")
    return /^(?:.*[_.-])?pwd$/i.test(key) ? null : redactionTypeForKey(key);
  return /^keys?$/i.test(key) ? null : "credential";
}
var BEARER_PROSE = /^(?:[A-Z]?[a-z]{1,14}|[A-Z]{1,14})(?:[-_/.](?:[A-Z]?[a-z]{1,14})?)*$/;
var SECRET_TEXT_PATTERNS = [
  {
    pattern: /\bsk-ant-(?:api03-)?[A-Za-z0-9_-]{32,}/g,
    replacement: "<ANTHROPIC_API_KEY_REDACTED>"
  },
  {
    pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}/g,
    replacement: "<OPENAI_API_KEY_REDACTED>"
  },
  {
    pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
    replacement: "<GITHUB_PAT_REDACTED>"
  },
  {
    pattern: /\b(?:gh[opsu]|ghr)_[A-Za-z0-9_-]{30,}/g,
    replacement: "<GITHUB_TOKEN_REDACTED>"
  },
  {
    pattern: /\bhf_[A-Za-z0-9]{30,}/g,
    replacement: "<HUGGINGFACE_TOKEN_REDACTED>"
  },
  {
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: "<AWS_ACCESS_KEY_ID_REDACTED>"
  },
  {
    pattern: /\bxox[abprsuvc]-[A-Za-z0-9-]{10,}/g,
    replacement: "<SLACK_TOKEN_REDACTED>"
  },
  {
    pattern: /\bAIza[A-Za-z0-9_-]{35}\b/g,
    replacement: "<GOOGLE_API_KEY_REDACTED>"
  },
  {
    pattern: /\b(Authorization\s*:\s*Bearer\s+)([A-Za-z0-9._~+/=-]{8,})/gi,
    replacement: (_full, prefix) => `${prefix}<REDACTED:bearer>`
  },
  {
    pattern: /\b((?:Proxy-)?Authorization\s*:\s*(?:Basic|Digest|Token|Negotiate|NTLM)\s+)([A-Za-z0-9._~+/=-]{4,})/gi,
    replacement: (_full, prefix) => `${prefix}<REDACTED:authorization>`
  },
  {
    pattern: /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]*authorization\s*=\s*)Digest[ \t]+[\w-]+=(?:\\?"[^"\\\r\n]*\\?"|[^\s,"'\\]+)(?:[ \t]*,[ \t]*[\w-]+=(?:\\?"[^"\\\r\n]*\\?"|[^\s,"'\\]+))*/gi,
    replacement: (_full, prefix) => `${prefix}<REDACTED:authorization>`
  },
  {
    pattern: /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]*authorization\s*=\s*)(?:Bearer|Basic|Digest|Token|Negotiate|NTLM)[ \t]+(?![A-Za-z_][\w.-]*=(?:[^\s=.;,)\]}"'<>\\]|["'][^\s.;,)\]}]))([^\s'"`<>\\]+)/gi,
    replacement: (_full, prefix, value) => `${prefix}<REDACTED:authorization>${trailingDelimiters(value)}`
  },
  {
    pattern: /\b((?:[Bb]earer|BEARER)[ \t]+)(?![A-Za-z_]+=\w|[a-z]+(?:_[a-z]+)*="[^"\s,\]}])([A-Za-z0-9._~+/-]{6,}=*)/g,
    replacement: (full, prefix, value) => BEARER_PROSE.test(value) || isNonSecretScalarValue(value) ? full : `${prefix}<REDACTED:bearer>`
  },
  {
    pattern: /\b((?:x-)?(?:api-?key|api-?token|auth-?token|access-?token)\s*:\s*)([^\s'"`,;<>]{6,})/gi,
    replacement: (full, prefix, value) => isNonSecretScalarValue(value) ? full : `${prefix}<REDACTED:api_key>`
  },
  {
    pattern: /\b((?:api[_-]?key|client[_-]?secret|access[_-]?token|token|secret|password|passwd|pwd)\s*:\s*)([^\s'"`,;<>]{6,})/gi,
    replacement: (full, prefix, value) => isNonSecretScalarValue(value) ? full : `${prefix}<REDACTED:credential>`
  },
  {
    pattern: /\b([a-z][a-z0-9+.-]{0,63}:\/\/[^\s/:@]+:)([^\s/@]+)(@)/gi,
    replacement: (_full, prefix, _password, at) => `${prefix}<REDACTED:password>${at}`
  },
  {
    pattern: /(?<![A-Za-z0-9_-])(?=([A-Za-z0-9_-]*?\beyJ))\1[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
    replacement: (_full, head) => `${head.slice(0, -3)}<JWT_REDACTED>`
  },
  {
    pattern: /(["'])(?=[^"']*(?:key|token|secret|password|auth|bearer|credential))([^"']*)\1(\s*:\s*)(["'])(?=[^"'\r\n]*[\r\n])(?=(?:\\[\s\S]|[^"'\\])*\4(?:[\s,;.!?)}\]]|$))((?:\\[\s\S]|[^"'\\])*)\4/gi,
    replacement: (full, quote, key, separator, valueQuote, value) => isNonSecretScalarValue(value) ? full : `${quote}${key}${quote}${separator}${valueQuote}<REDACTED:${redactionTypeForKey(key)}>${valueQuote}`
  },
  ...quotedValuePatterns(String.raw`(?<keyQuote>["'])(?=[^"']*(?:key|token|secret|password|auth|bearer|credential))(?<key>[^"']*)\k<keyQuote>\s*:\s*`, (key) => redactionTypeForKey(key)),
  ...quotedValuePatterns(String.raw`(?=[A-Za-z0-9_])(?<![A-Za-z0-9_][.-]*)(?=[A-Za-z0-9_.-]*(?:key|token|secret|password|passwd|pwd|auth|bearer|credential))(?<key>[A-Za-z0-9_][A-Za-z0-9_.-]*)\s*(?<separator>[:=])\s*`, quotedCredentialType),
  {
    pattern: /(?=[A-Za-z0-9_])(?<![A-Za-z0-9_][.-]*)(?=[A-Za-z0-9_.-]*(?:key|token|secret|password|auth|bearer|credential))([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*=\s*(?!\{\s*["}]|\\")([^\s'"`]+)/gi,
    replacement: (full, key, value) => {
      const delimiters = trailingDelimiters(value);
      const core = value.slice(0, value.length - delimiters.length);
      if (core === "" || isNonSecretScalarValue(core))
        return full;
      return `${key}=<REDACTED:${redactionTypeForKey(key)}>${delimiters}`;
    }
  }
];
var PEM_BLOCK = /-----BEGIN [A-Z0-9 ]{0,40}-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,40}-----|$)/g;
var PASS_PREFIX = String.raw`(?<key>passphrase|passwd|(?<![A-Za-z0-9])pass)(?:\\?["'][ \t]*:|[ \t]*=(?![=>])|[ \t]*:(?!:))(?![ \t]*\\?["']?(?:<REDACTED|(?:defer|priced)(?![^\s"',;<>.)\]}\\])))[ \t]*`;
var PASS_COLON = /^pass[ \t]*:/i;
var NAMED_FIELD = /^[A-Za-z_][\w.]*=(?!=*$)/;
var ONLY_OPENERS = /^[[{]+$/;
var isPassProse = (value) => {
  let end = value.length;
  while (end > 0 && ".:!?".includes(value[end - 1]))
    end -= 1;
  return NAMED_FIELD.test(value) || BEARER_PROSE.test(value.slice(0, end));
};
var EXTRA_PATTERNS = [
  ...quotedValuePatterns(PASS_PREFIX, () => "password"),
  {
    pattern: new RegExp(`(${PASS_PREFIX})([^\\s"'\`,;<>\\\\]+)`, "gi"),
    replacement: (full, prefix, _key, value) => {
      const delimiters = trailingDelimiters(value);
      const core = value.slice(0, value.length - delimiters.length);
      const readable = core === "" || ONLY_OPENERS.test(core) || isNonSecretScalarValue(core) || PASS_COLON.test(prefix) && isPassProse(core);
      return readable ? full : `${prefix}<REDACTED:password>${delimiters}`;
    }
  },
  {
    pattern: /\b((?:set-)?cookie["']?[ \t]*[:=])(?![ \t]*["']?<REDACTED)([ \t]*["']?)[^"'\r\n]+/gi,
    replacement: (_full, prefix, quote) => `${prefix}${quote}<REDACTED:cookie>`
  },
  {
    pattern: /((?:^|\s)(?:-u|--user)(?:[ \t]*=[ \t]*|[ \t]+)?["']?[^\s"':]{1,128}:)(?!<REDACTED)[^\s"']+/g,
    replacement: (_full, prefix) => `${prefix}<REDACTED:password>`
  },
  {
    pattern: /\b([a-z][a-z0-9+.-]{0,63}:\/\/)(?!<REDACTED)[^\s/?#@:<>]+@/gi,
    replacement: (_full, prefix) => `${prefix}<REDACTED_USERINFO>@`
  },
  {
    pattern: /([?&][A-Za-z0-9_.~%[\]-]{1,64}=)[^&#\s"'<>\\`]+/g,
    replacement: (_full, prefix) => `${prefix}<REDACTED:query>`
  },
  {
    pattern: /#(?<=\b[a-z][a-z0-9+.-]{0,63}:\/\/(?:[^\s"'<>#]|<REDACTED:[^<>\s]{0,64}>){0,2048}#)(?!<REDACTED)[^\s"'<>]+/gi,
    replacement: "#<REDACTED:fragment>"
  },
  {
    pattern: /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]*_(?:PASS|PASSWD|PWD|KEY|TOKEN|SECRET)["']?[ \t]*[:=])(?![ \t]*["']?<REDACTED)([ \t]*["']?)([^\s"',;<>]+)/gi,
    replacement: (full, prefix, quote, value) => {
      const delimiters = trailingDelimiters(value);
      const core = value.slice(0, value.length - delimiters.length);
      return core === "" || isNonSecretScalarValue(core) ? full : `${prefix}${quote}<REDACTED:credential>${delimiters}`;
    }
  }
];
var LONG_STRING = /[A-Za-z0-9_+-]{32,}/g;
var KNOWN_ID = /^(?:ses|msg|prt|toolu|call|evt)_/;
var hideLongString = (value) => KNOWN_ID.test(value) || value.split("-").length > 3 || !/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/[0-9]/.test(value) ? value : "<REDACTED:long-string>";
var applyPatterns = (value, patterns) => patterns.reduce((text, { pattern, replacement }) => typeof replacement === "string" ? text.replace(pattern, replacement) : text.replace(pattern, replacement), value);
function redactSecretText(value) {
  const withoutBlocks = value.replace(PEM_BLOCK, "<REDACTED:pem>");
  return applyPatterns(applyPatterns(withoutBlocks, SECRET_TEXT_PATTERNS), EXTRA_PATTERNS).replace(LONG_STRING, hideLongString);
}

// service/dashboard-cache.ts
var LISTED_SESSIONS = 10;
var DROP_TOKENS = 15000;
var readableStores = (openCode) => STORES.map((store) => ({ ...store, sessionColumns: tableColumns(openCode, store.sessions), messageColumns: tableColumns(openCode, store.messages) })).filter((store) => hasColumns(store.sessionColumns, "id", "time_updated") && hasColumns(store.messageColumns, "id", "session_id", "time_created", "data", ...store.harness === "opencode2" ? ["type", "seq"] : []));
var requests = (store) => store.harness === "opencode2" ? "type = 'assistant' AND json_extract(data, '$.tokens') IS NOT NULL" : "json_extract(data, '$.role') = 'assistant' AND COALESCE(CAST(json_extract(data, '$.tokens.total') AS INTEGER), 0) > 0";
var firstRequest = (openCode, store, sessionId) => finiteNumber(openCode.prepare(`SELECT time_created FROM ${store.messages} WHERE session_id = ? AND ${requests(store)} ORDER BY ${store.harness === "opencode2" ? "seq" : "time_created"} LIMIT 1`).get(sessionId)?.time_created);
var ofHarness = (rows, harness) => {
  const exact = rows.filter((row) => row.harness === harness);
  return exact.length ? exact : rows.filter((row) => row.harness === "opencode" || row.harness === "opencode2");
};
var attribution = (magicContext, harness, sessionId) => {
  const columns = tableColumns(magicContext, "transform_decisions");
  const readable = hasColumns(columns, "session_id", "harness", "message_id", "decision", "materialize_reason", "emergency");
  const decisions = new Map;
  if (readable) {
    const rows = magicContext.prepare("SELECT harness, message_id, decision, materialize_reason, emergency FROM transform_decisions WHERE session_id = ?").all(sessionId);
    for (const row of ofHarness(rows, harness)) {
      decisions.set(stringValue(row.message_id) ?? "", {
        decision: stringValue(row.decision) ?? "",
        reason: stringValue(row.materialize_reason),
        emergency: Boolean(finiteNumber(row.emergency))
      });
    }
  }
  const meta = tableColumns(magicContext, "session_meta");
  let limit = 0;
  let failed = false;
  if (hasColumns(meta, "session_id", "harness", "last_usage_context_limit")) {
    const rows = magicContext.prepare("SELECT harness, last_usage_context_limit AS context_limit FROM session_meta WHERE session_id = ? AND last_usage_context_limit > 0").all(sessionId);
    limit = finiteNumber(ofHarness(rows, harness)[0]?.context_limit) ?? 0;
  }
  if (hasColumns(meta, "session_id", "harness", "last_transform_error")) {
    const rows = magicContext.prepare("SELECT harness FROM session_meta WHERE session_id = ? AND TRIM(COALESCE(last_transform_error, '')) != ''").all(sessionId);
    failed = ofHarness(rows, harness).length > 0;
  }
  let ttl = null;
  if (hasColumns(meta, "session_id", "harness", "cache_ttl")) {
    const rows = magicContext.prepare("SELECT harness, cache_ttl FROM session_meta WHERE session_id = ? AND cache_ttl IS NOT NULL").all(sessionId);
    ttl = stringValue(ofHarness(rows, harness)[0]?.cache_ttl);
  }
  return { decisions, limit, failed, ttl, complete: readable };
};
var REBUILD_REASONS = new Set([
  "system_hash",
  "model_change",
  "project_memory_epoch",
  "ttl_idle",
  "explicit_flush",
  "user_flush",
  "fit_retry",
  "pending_materialization",
  "variant_change",
  "recomp",
  "boundary_repair",
  "host_history_change",
  "thinking_hold",
  "mutation_drift",
  "max_mutation_id",
  "first_render",
  "pressure_refold",
  "upgrade_state",
  "cached_m1_missing",
  "project_change",
  "compartment_render_epoch",
  "m1_delta",
  "ttl_expiry",
  "epoch_change",
  "coverage_fold",
  "profile_transition",
  "host_compaction",
  "tag_identity_repair",
  "latest_turn_thinking_removed"
]);
var FROZEN_RELEASE = "lkg_frozen_release:";
var changedPrompt = ({ decision, reason }) => {
  if (decision === "execute")
    return true;
  if (reason === null)
    return false;
  if (reason.startsWith(FROZEN_RELEASE))
    return !reason.slice(FROZEN_RELEASE.length).split(";").includes("first_changed=none");
  return REBUILD_REASONS.has(reason);
};
var decisionCause = (decision) => {
  if (!decision)
    return null;
  if (decision.decision === "error")
    return "transform_failed";
  if (decision.emergency)
    return "pressure_refold";
  if (!changedPrompt(decision))
    return null;
  if (decision.reason !== null)
    return redactSecretText(decision.reason);
  return decision.decision === "execute" ? "execute" : null;
};
var MINUTE = 60000;
var TTL_UNIT = { "": 1, s: 1000, m: MINUTE, h: 60 * MINUTE };
var cacheLifetime = (recorded, provider) => {
  const [, amount, unit = ""] = /^(\d+)(s|m|h)?$/.exec(recorded?.trim() ?? "") ?? [];
  const ms = Number(amount ?? 0) * TTL_UNIT[unit];
  if (ms > 0)
    return { shortest: ms, longest: ms };
  return provider === "anthropic" ? { shortest: 5 * MINUTE, longest: 60 * MINUTE } : null;
};
var providerLoss = (previous, event, lifetime, writesReported) => {
  if (!lifetime)
    return null;
  const gap = event.time - previous.time;
  if (gap > lifetime.longest)
    return { cause: "cache_expired", idle: Math.floor(gap / MINUTE) };
  const floor = prompt(previous) - Math.max(64, previous.input);
  const comparable = event.read + (writesReported ? event.input : 0);
  const missed = gap >= 0 && gap < lifetime.shortest && previous.read > 0 && comparable < floor && prompt(event) >= floor;
  return missed ? { cause: "provider_miss" } : null;
};
var requestColumns = (store) => {
  const v2 = store.harness === "opencode2";
  return `id, time_created AS time,
    CAST(json_extract(data, '$.tokens.input') AS INTEGER) AS input,
    CAST(json_extract(data, '$.tokens.cache.read') AS INTEGER) AS read,
    CAST(json_extract(data, '$.tokens.cache.write') AS INTEGER) AS write,
    ${v2 ? "NULL" : "CAST(json_extract(data, '$.finish') AS TEXT)"} AS finish,
    ${v2 ? "NULL" : "CAST(json_extract(data, '$.parentID') AS TEXT)"} AS parent,
    CAST(COALESCE(json_extract(data, '$.providerID'), json_extract(data, '$.model.providerID')) AS TEXT) AS provider,
    CAST(COALESCE(json_extract(data, '$.modelID'), json_extract(data, '$.model.id')) AS TEXT) AS model`;
};
var toRequest = (row) => ({
  id: stringValue(row.id) ?? "",
  time: finiteNumber(row.time) ?? 0,
  input: finiteNumber(row.input) ?? 0,
  read: finiteNumber(row.read) ?? 0,
  write: finiteNumber(row.write) ?? 0,
  finish: stringValue(row.finish),
  parent: stringValue(row.parent),
  provider: stringValue(row.provider),
  model: stringValue(row.model)
});
var keptRows = new Map;
var WINDOWS_KEPT = 32;
var newestRequests = (openCode, path, store, sessionId, window2) => {
  if (!store.messageColumns.has("time_updated")) {
    return openCode.prepare(`SELECT ${requestColumns(store)} FROM ${store.messages} WHERE session_id = ? AND ${requests(store)} ORDER BY time_created DESC LIMIT ?`).all(sessionId, window2).map(toRequest).reverse();
  }
  const key = JSON.stringify([path, store.harness, sessionId, window2]);
  let kept = keptRows.get(key);
  const newest = openCode.prepare(`SELECT id, time_updated AS updated FROM ${store.messages} WHERE session_id = ?${store.harness === "opencode2" ? " AND type = 'assistant'" : ""} ORDER BY time_created DESC LIMIT ?`);
  const fetch2 = openCode.prepare(`SELECT ${requestColumns(store)} FROM ${store.messages} WHERE id IN (SELECT value FROM json_each(?)) AND ${requests(store)}`);
  for (let asked = window2 + 64;; asked *= 2) {
    const messages = newest.all(sessionId, asked);
    const changed = messages.filter((message) => {
      const before = kept?.get(message.id);
      return !before || before.updated === null || before.updated !== finiteNumber(message.updated);
    }).map((message) => message.id);
    const fetched = new Map(changed.length ? fetch2.all(JSON.stringify(changed)).map((row) => [row.id, toRequest(row)]) : []);
    const reread = new Set(changed);
    kept = new Map(messages.map((message) => [message.id, reread.has(message.id) ? { updated: finiteNumber(message.updated), request: fetched.get(message.id) ?? null } : kept.get(message.id)]));
    const found = [...kept.values()].flatMap(({ request }) => request ? [request] : []);
    if (found.length >= window2 || messages.length < asked) {
      keptRows.delete(key);
      keptRows.set(key, kept);
      if (keptRows.size > WINDOWS_KEPT)
        keptRows.delete(keptRows.keys().next().value);
      return found.slice(0, window2).reverse();
    }
  }
};
var sessionEvents = (magicContext, openCode, path, store, sessionId, window2) => {
  const rows = newestRequests(openCode, path, store, sessionId, window2);
  const { decisions, limit, failed, ttl, complete } = attribution(magicContext, store.harness, sessionId);
  const first = firstRequest(openCode, store, sessionId);
  const events = rows.map(({ finish: _finish, parent: _parent, provider, model, ...counts }) => ({
    ...counts,
    hit: 0,
    severity: "stable",
    cause: null,
    turn: "",
    limit: 0,
    estimated: false,
    drop: false,
    provider,
    model
  }));
  const reportsCache = events.some((event) => event.read > 0);
  const writesReported = events.some((event) => event.write > 0);
  const largest = events.reduce((most, event) => Math.max(most, event.input + event.read + event.write), 0);
  let turn = "";
  let continues = false;
  events.forEach((event, index) => {
    const row = rows[index];
    const previous = events[index - 1];
    const promptTokens = event.input + event.read + event.write;
    turn = row.parent ?? (continues && turn ? turn : event.id);
    continues = ["tool-calls", "toolUse", "tool_use"].includes(row.finish ?? "");
    event.turn = turn;
    event.limit = limit || largest;
    event.estimated = !limit && largest > 0;
    event.hit = promptTokens > 0 ? event.read / promptTokens : 0;
    const decided = decisionCause(decisions.get(event.id));
    let severity = "stable";
    let cause = null;
    if (!reportsCache) {
      severity = "unknown";
    } else if (!previous) {
      if (first !== null && event.time <= first)
        [severity, cause] = ["info", "first_message"];
    } else if (previous.read > 0) {
      const expected = previous.read + (previous.write > 0 ? previous.write : previous.input);
      const retained = event.read === 0 ? 0 : event.read / expected;
      event.hit = retained;
      severity = event.read === 0 ? "full_bust" : retained >= 0.95 ? "stable" : retained >= 0.8 ? "warning" : "bust";
      if (severity === "bust" || severity === "full_bust") {
        const recorded = decided ?? (failed ? "transform_failed" : null);
        const lost = recorded === null ? providerLoss(previous, event, cacheLifetime(ttl, event.provider), writesReported) : null;
        cause = recorded ?? lost?.cause ?? "unattributed";
        if (lost?.idle !== undefined)
          event.idle = lost.idle;
      } else if (severity === "warning")
        cause = decided;
    }
    event.drop = Boolean(previous) && previous.input + previous.read + previous.write - promptTokens >= DROP_TOKENS;
    if (event.drop)
      cause ??= decided;
    event.severity = severity;
    event.cause = cause;
  });
  return { events, complete };
};
var answer = (state, data, now) => ({ schemaVersion: 1, observedAt: now().toISOString(), state, ...data });
var readCacheEvents = async (paths, sessionId, window2, now = () => new Date) => {
  const { state, value } = await readBothKept(paths, (magicContext, openCode) => {
    const stores = readableStores(openCode);
    if (!stores.length)
      return null;
    const store = stores.find((candidate) => openCode.prepare(`SELECT 1 FROM ${candidate.sessions} WHERE id = ?`).get(sessionId));
    return store ? sessionEvents(magicContext, openCode, paths.openCodeDatabase, store, sessionId, window2) : { events: [], complete: true };
  });
  return answer(value && !value.complete ? "partial" : state, { session: sessionId, events: value?.events ?? [] }, now);
};
var ALL_SESSIONS_EVERY = 1e4;
var newestByDatabase = new Map;
var lastRow = (openCode, store) => finiteNumber(openCode.prepare(`SELECT max(rowid) AS last FROM ${store.messages}`).get()?.last) ?? 0;
var newestMessages = (openCode, path, store, now) => {
  const newestOf = (session) => `SELECT m.time_updated FROM ${store.messages} m WHERE m.session_id = ${session} ORDER BY m.seq DESC LIMIT 1`;
  const kept = newestByDatabase.get(path);
  const row = lastRow(openCode, store);
  if (!kept || now < kept.allReadAt || now - kept.allReadAt >= ALL_SESSIONS_EVERY) {
    const rows = openCode.prepare(`SELECT s.id AS id, (${newestOf("s.id")}) AS updated FROM ${store.sessions} s`).all();
    const next = { allReadAt: now, row, listed: kept?.listed ?? [], times: new Map(rows.map((found) => [String(found.id), Number(found.updated ?? 0)])) };
    newestByDatabase.set(path, next);
    return next;
  }
  const added = openCode.prepare(`SELECT session_id FROM ${store.messages} WHERE rowid > ?`).all(kept.row).map((found) => String(found.session_id));
  const one = openCode.prepare(newestOf("?"));
  for (const id of new Set([...kept.listed, ...added]))
    kept.times.set(id, Number(one.get(id)?.time_updated ?? 0));
  kept.row = row;
  return kept;
};
var candidates = (magicContext, openCode, newest) => {
  const stores = readableStores(openCode);
  if (!stores.length)
    return null;
  const meta = tableColumns(magicContext, "session_meta");
  const flagged = new Set(hasColumns(meta, "session_id", "harness", "is_subagent") ? magicContext.prepare("SELECT session_id FROM session_meta WHERE harness IN ('opencode', 'opencode2') AND is_subagent != 0").all().map((row) => stringValue(row.session_id)) : []);
  const owned = new Set;
  const found = [];
  for (const store of stores) {
    const has = (name) => store.sessionColumns.has(name);
    const messageTimes = store.harness === "opencode2" && store.messageColumns.has("time_updated") ? newest(store).times : null;
    const rows = openCode.prepare(`
      SELECT s.id AS id, ${has("title") ? "s.title" : "NULL"} AS title, ${has("parent_id") ? "s.parent_id" : "NULL"} AS parent_id,
        ${has("time_archived") ? "s.time_archived" : "NULL"} AS archived, s.time_updated AS activity
      FROM ${store.sessions} s
    `).all();
    for (const row of rows) {
      const id = stringValue(row.id);
      if (!id || owned.has(id))
        continue;
      owned.add(id);
      if (row.archived !== null)
        continue;
      found.push({
        store,
        id,
        title: stringValue(row.title) ?? "",
        activity: Math.max(finiteNumber(row.activity) ?? 0, messageTimes?.get(id) ?? 0),
        subagent: flagged.has(id) || row.parent_id !== null && row.parent_id !== ""
      });
    }
  }
  return found.sort((a, b) => b.activity - a.activity || b.id.localeCompare(a.id));
};
var cards = new Map;
var CARDS_KEPT = 100;
var cardOf = (magicContext, openCode, paths, candidate, window2) => {
  const key = JSON.stringify([paths.openCodeDatabase, candidate.store.harness, candidate.id, candidate.activity, window2]);
  let card = cards.get(key);
  if (!card) {
    const loaded = sessionEvents(magicContext, openCode, paths.openCodeDatabase, candidate.store, candidate.id, window2);
    card = { ...cardSummary(loaded.events), complete: loaded.complete };
    cards.set(key, card);
    if (cards.size > CARDS_KEPT)
      cards.delete(cards.keys().next().value);
  }
  return card;
};
var readCacheSessions = async (paths, subagents, window2, harness = null, now = () => new Date) => {
  const { state, value } = await readBothKept(paths, (magicContext, openCode) => {
    let newest;
    const found = candidates(magicContext, openCode, (store) => newest = newestMessages(openCode, paths.openCodeDatabase, store, now().getTime()));
    if (!found)
      return null;
    const sessions = [];
    let complete = true;
    for (const candidate of found) {
      if (sessions.length === LISTED_SESSIONS)
        break;
      if (harness && candidate.store.harness !== harness || candidate.subagent && !subagents || firstRequest(openCode, candidate.store, candidate.id) === null)
        continue;
      const { complete: whole, ...summary } = cardOf(magicContext, openCode, paths, candidate, window2);
      complete &&= whole;
      sessions.push({
        id: candidate.id,
        harness: candidate.store.harness,
        title: redactSecretText(candidate.title),
        subagent: candidate.subagent,
        lastActivity: candidate.activity > 0 ? new Date(candidate.activity).toISOString() : null,
        ...summary
      });
    }
    if (newest)
      newest.listed = sessions.map((session) => session.id);
    return { sessions, complete };
  });
  return answer(value && !value.complete ? "partial" : state, { sessions: value?.sessions ?? [] }, now);
};

// service/cache-thread.ts
var CACHE_THREAD = "magic-context-cache-reads";
var directCacheReads = {
  sessions: (paths, subagents, window2, harness) => readCacheSessions(paths, subagents, window2, harness),
  events: (paths, sessionId, window2) => readCacheEvents(paths, sessionId, window2)
};
var serveCacheReads = (port, reads) => {
  port.on("message", ({ id, kind, args }) => {
    asOneRead(() => reads[kind](...args)).then((body) => port.postMessage({ id, body }), () => port.postMessage({ id }));
  });
};
var createThreadedCacheReads = (entry) => {
  const waiting = new Map;
  let thread = null;
  let asked = 0;
  const settle = (worker, { id, body }) => {
    const request = waiting.get(id);
    waiting.delete(id);
    if (!waiting.size)
      worker.unref();
    if (body)
      request?.resolve(body);
    else
      request?.reject(new Error("cache read failed"));
  };
  const start = () => {
    const worker = new Worker(entry, { workerData: CACHE_THREAD });
    const stopped = () => {
      if (thread !== worker)
        return;
      thread = null;
      for (const request of waiting.values())
        request.reject(new Error("cache thread stopped"));
      waiting.clear();
    };
    worker.on("message", (answer) => settle(worker, answer));
    worker.on("error", stopped);
    worker.on("exit", stopped);
    return worker;
  };
  const ask = (kind, args) => new Promise((resolve, reject) => {
    thread ??= start();
    thread.ref();
    asked += 1;
    waiting.set(asked, { resolve, reject });
    thread.postMessage({ id: asked, kind, args });
  });
  return {
    sessions: (...args) => ask("sessions", args),
    events: (...args) => ask("events", args),
    route: (...args) => ask("route", args)
  };
};

// shared.ts
var sourceStateSchema = _enum(["ready", "partial", "missing", "unsupported", "error", "unknown"]);
var freshnessSchema = _enum(["fresh", "stale", "unknown"]);
var sourceIdSchema = _enum(["magic-context-rpc", "magic-context-db", "opencode-db", "magic-context-log"]);
var capabilityIdSchema = _enum([
  "rpc.discovery",
  "rpc.sidebar-snapshot",
  "rpc.sidebar-composition",
  "rpc.sidebar-counts",
  "rpc.status-detail",
  "rpc.activity-status",
  "rpc.transform-status",
  "rpc.cache-status",
  "rpc.bearer-auth",
  "db.session-usage",
  "db.session-counts",
  "db.transform-decisions",
  "db.assistant-usage",
  "log.incremental-tail",
  "log.metadata-parser"
]);
var capabilityStateSchema = _enum(["available", "partial", "unsupported", "unavailable"]);
var providerStatusSchema = object({
  source: sourceIdSchema,
  state: sourceStateSchema,
  observedAt: nullable(string2()),
  freshness: freshnessSchema,
  ageMs: nullable(number2()),
  capabilities: array(object({
    id: capabilityIdSchema,
    state: capabilityStateSchema
  }))
});
var cacheCauseSchema = _enum(["emergency", "threshold", "materialized", "compaction", "cache", "unknown"]);
var cacheEventSchema = object({
  at: nullable(string2()),
  inputTokens: nullable(number2()),
  cacheRead: nullable(number2()),
  cacheWrite: nullable(number2()),
  totalTokens: nullable(number2()),
  hitRatio: nullable(number2()),
  cause: nullable(cacheCauseSchema)
});
var transformPhaseSchema = _enum(["recomp", "migration", "done", "failed", "skipped"]);
var recompProgressSchema = object({
  kind: nullable(_enum(["recomp", "upgrade", "embed", "wrapup"])),
  phase: transformPhaseSchema,
  processedMessages: nullable(number2()),
  totalMessages: nullable(number2()),
  passCount: nullable(number2()),
  compartmentsCreated: nullable(number2())
});
var liveSidebarSchema = object({
  usage: object({
    inputTokens: nullable(number2()),
    contextLimit: nullable(number2()),
    usagePercent: nullable(number2())
  }),
  composition: object({
    systemPromptTokens: nullable(number2()),
    conversationTokens: nullable(number2()),
    toolCallTokens: nullable(number2()),
    toolDefinitionTokens: nullable(number2()),
    compartmentTokens: nullable(number2()),
    factTokens: nullable(number2()),
    memoryTokens: nullable(number2()),
    docsTokens: nullable(number2()),
    profileTokens: nullable(number2())
  }),
  counts: object({
    compartments: nullable(number2()),
    memories: nullable(number2()),
    memoryBlocks: nullable(number2()),
    pendingOperations: nullable(number2()),
    sessionNotes: nullable(number2()),
    readySmartNotes: nullable(number2())
  }),
  activity: object({
    historianRunning: nullable(boolean2()),
    dreamerRunning: nullable(boolean2()),
    lastDreamerRunAt: nullable(number2()),
    historianFailures: nullable(number2())
  }),
  transform: object({
    hasLastError: nullable(boolean2()),
    inProgress: nullable(boolean2()),
    recomp: nullable(recompProgressSchema)
  }),
  cache: object({
    ttlMs: nullable(number2()),
    remainingMs: nullable(number2()),
    expired: nullable(boolean2()),
    thresholdPercent: nullable(number2()),
    compactionEnabled: optional(nullable(boolean2()))
  })
});
var durableCountsSchema = object({
  compartments: nullable(number2()),
  memories: nullable(number2()),
  pendingOps: nullable(number2()),
  sessionNotes: nullable(number2())
});
var durableContextSchema = object({
  inputTokens: nullable(number2()),
  contextLimit: nullable(number2()),
  usagePercent: nullable(number2())
});
var databaseDiagnosticsSchema = object({
  magicContext: object({
    counts: nullable(durableCountsSchema),
    context: nullable(durableContextSchema)
  }),
  openCode: object({
    lastInputTokens: nullable(number2()),
    cacheEvents: array(cacheEventSchema)
  })
});
var savedSidebarSchema = object({
  source: literal("magic-context-db"),
  savedAt: nullable(string2()),
  systemPromptTokens: nullable(number2()),
  conversationTokens: nullable(number2()),
  toolCallTokens: nullable(number2()),
  compartmentInProgress: nullable(boolean2()),
  cacheTtl: nullable(string2()),
  lastDreamerRunAt: nullable(string2())
});
var runStatusSchema = _enum(["success", "noop", "failed", "running"]);
var commandOutcomesSchema = object({
  schemaVersion: literal(1),
  sessionId: string2(),
  database: _enum(["ready", "missing", "unsupported", "error"]),
  recomp: nullable(object({
    latest: nullable(object({
      status: runStatusSchema,
      sections: number2(),
      fromMessage: nullable(number2()),
      toMessage: nullable(number2()),
      at: string2()
    }))
  })),
  history: nullable(object({
    latest: nullable(object({ status: runStatusSchema, sections: number2(), at: string2() }))
  })),
  dream: nullable(object({
    latest: nullable(object({ at: string2(), tasks: array(string2()), succeeded: number2(), failed: number2() }))
  })),
  queuedDrops: nullable(number2()),
  embedding: nullable(object({ embedded: number2(), sections: number2() })),
  requests: nullable(object({ recomp: nullable(string2()), wrapup: nullable(string2()), embed: nullable(string2()) }))
});
var snapshotDtoSchema = object({
  schemaVersion: literal(2),
  observedAt: string2(),
  sessionId: nullable(string2()),
  sources: object({
    liveRpc: providerStatusSchema,
    magicContextDatabase: providerStatusSchema,
    openCodeDatabase: providerStatusSchema,
    logTail: providerStatusSchema
  }),
  liveSidebar: nullable(liveSidebarSchema),
  savedSidebar: nullable(savedSidebarSchema),
  database: databaseDiagnosticsSchema
});
var streamEventSchema = object({
  id: string2(),
  at: nullable(string2()),
  level: _enum(["trace", "debug", "info", "warn", "error"]),
  category: _enum(["cache", "stream", "historian", "dreamer", "transform"]),
  inputTokens: nullable(number2()),
  cacheRead: nullable(number2()),
  cacheWrite: nullable(number2())
});
var eventGapSchema = _enum([
  "initial-tail",
  "rotation",
  "truncation",
  "backpressure",
  "retention",
  "cursor-expired",
  "source-unavailable",
  "format-unsupported"
]);
var eventPageDtoSchema = object({
  schemaVersion: literal(1),
  observedAt: string2(),
  source: providerStatusSchema,
  cursor: nullable(string2()),
  events: array(streamEventSchema),
  gaps: array(eventGapSchema),
  retainedEvents: number2()
});
var REPLY_COMMANDS = ["status", "flush", "embed", "wrapup", "recomp", "dream"];
var commandReplySchema = object({
  id: string2(),
  command: nullable(_enum(REPLY_COMMANDS)),
  kind: _enum(["result", "notice", "usage", "status", "confirm"]),
  failed: boolean2(),
  text: string2(),
  truncated: boolean2(),
  seenAt: string2()
});
var commandRepliesSchema = object({
  schemaVersion: literal(1),
  sessionId: string2(),
  channel: _enum(["ready", "none", "error", "unchecked"]),
  replies: array(commandReplySchema)
});
var sessionCostSchema = object({
  schemaVersion: literal(1),
  sessionId: string2(),
  state: _enum(["ready", "unavailable"]),
  total: nullable(number2()),
  own: nullable(number2()),
  subagents: nullable(number2()),
  subagentCount: number2()
});
var repositoryChangesSchema = object({ files: number2(), additions: nullable(number2()), deletions: nullable(number2()) });
var repositoryOperationSchema = _enum(["rebase", "merge", "cherry-pick", "revert", "bisect"]);
var repositorySchema = object({
  schemaVersion: literal(1),
  sessionId: string2(),
  repository: boolean2(),
  failed: boolean2(),
  project: nullable(string2()),
  branch: nullable(string2()),
  ahead: nullable(number2()),
  behind: nullable(number2()),
  operation: nullable(repositoryOperationSchema),
  changes: nullable(repositoryChangesSchema)
});
var parsed = (schema) => (body) => {
  try {
    const result = schema.safeParse(JSON.parse(body));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
};
var parseSessionCost = parsed(sessionCostSchema);
var parseRepository = parsed(repositorySchema);

// command-view.ts
var supportedLocales = ["en", "es", "fr", "de", "ja", "ko", "pl", "pt-BR", "tr", "uk", "zh-CN", "zh-TW"];
var localeFor = (localeTag) => {
  const normalized = localeTag.replaceAll("_", "-").toLowerCase();
  if (normalized.startsWith("zh-tw") || normalized.startsWith("zh-hant"))
    return "zh-TW";
  if (normalized.startsWith("zh"))
    return "zh-CN";
  if (normalized.startsWith("pt"))
    return "pt-BR";
  const language = normalized.split("-")[0];
  return supportedLocales.find((supported) => supported.toLowerCase() === language) ?? "en";
};
var copy = {
  en: {
    title: "Command results",
    rebuild: "Rebuild",
    history: "History update",
    dreamer: "Dreamer",
    drops: "Queued drops",
    embedded: "Embedded sections",
    running: "Running",
    done: "Done",
    failed: "Failed",
    nothingNew: "Nothing new",
    skipped: "Skipped",
    none: "No run yet",
    unavailable: "Unavailable",
    sections: "sections: {count}",
    messages: "messages {from}–{to}",
    taskCounts: "done: {done}, failed: {failed}",
    note: "These are the results that Magic Context saved.",
    noSession: "Open a session to see its Magic Context details.",
    readFailed: "The command results could not be read.",
    noDatabase: "The Magic Context database is not available.",
    stale: "Update failed. These are the last known values.",
    openDetails: "Open details",
    openFailed: "The panel could not open here.",
    recompRequested: "Rebuild requested",
    wrapupRequested: "Wrapup requested",
    embedRequested: "Embedding requested",
    rebuildDone: "History rebuild finished",
    rebuildFailed: "History rebuild failed",
    dreamDone: "Dreamer run finished",
    dreamFailed: "Dreamer run failed"
  },
  es: {
    title: "Resultados de comandos",
    rebuild: "Reconstrucción",
    history: "Actualización del historial",
    dreamer: "Dreamer",
    drops: "Descartes en cola",
    embedded: "Secciones con embeddings",
    running: "En curso",
    done: "Completado",
    failed: "Fallido",
    nothingNew: "Nada nuevo",
    skipped: "Omitido",
    none: "Sin ejecuciones",
    unavailable: "No disponible",
    sections: "secciones: {count}",
    messages: "mensajes {from}–{to}",
    taskCounts: "completadas: {done}, fallidas: {failed}",
    note: "Estos son los resultados que guardó Magic Context.",
    noSession: "Abre una sesión para ver sus detalles de Magic Context.",
    readFailed: "No se pudieron leer los resultados de los comandos.",
    noDatabase: "La base de datos de Magic Context no está disponible.",
    stale: "Falló la actualización. Se muestran los últimos valores conocidos.",
    openDetails: "Abrir detalles",
    openFailed: "No se pudo abrir el panel aquí.",
    recompRequested: "Reconstrucción solicitada",
    wrapupRequested: "Wrapup solicitado",
    embedRequested: "Embeddings solicitados",
    rebuildDone: "Reconstrucción del historial completada",
    rebuildFailed: "Falló la reconstrucción del historial",
    dreamDone: "Ejecución de Dreamer completada",
    dreamFailed: "Falló la ejecución de Dreamer"
  },
  fr: {
    title: "Résultats des commandes",
    rebuild: "Reconstruction",
    history: "Mise à jour de l’historique",
    dreamer: "Dreamer",
    drops: "Suppressions en attente",
    embedded: "Sections vectorisées",
    running: "En cours",
    done: "Terminé",
    failed: "Échec",
    nothingNew: "Rien de nouveau",
    skipped: "Ignoré",
    none: "Aucune exécution",
    unavailable: "Indisponible",
    sections: "sections : {count}",
    messages: "messages {from}–{to}",
    taskCounts: "réussies : {done}, échouées : {failed}",
    note: "Voici les résultats enregistrés par Magic Context.",
    noSession: "Ouvrez une session pour voir ses détails Magic Context.",
    readFailed: "Impossible de lire les résultats des commandes.",
    noDatabase: "La base de données Magic Context est indisponible.",
    stale: "Échec de l’actualisation. Dernières valeurs connues.",
    openDetails: "Ouvrir les détails",
    openFailed: "Impossible d’ouvrir le panneau ici.",
    recompRequested: "Reconstruction demandée",
    wrapupRequested: "Wrapup demandé",
    embedRequested: "Vectorisation demandée",
    rebuildDone: "Reconstruction de l’historique terminée",
    rebuildFailed: "Échec de la reconstruction de l’historique",
    dreamDone: "Exécution de Dreamer terminée",
    dreamFailed: "Échec de l’exécution de Dreamer"
  },
  de: {
    title: "Befehlsergebnisse",
    rebuild: "Neuaufbau",
    history: "Verlaufsaktualisierung",
    dreamer: "Dreamer",
    drops: "Vorgemerkte Drops",
    embedded: "Eingebettete Abschnitte",
    running: "Läuft",
    done: "Fertig",
    failed: "Fehlgeschlagen",
    nothingNew: "Nichts Neues",
    skipped: "Übersprungen",
    none: "Noch kein Lauf",
    unavailable: "Nicht verfügbar",
    sections: "Abschnitte: {count}",
    messages: "Nachrichten {from}–{to}",
    taskCounts: "fertig: {done}, fehlgeschlagen: {failed}",
    note: "Dies sind die von Magic Context gespeicherten Ergebnisse.",
    noSession: "Öffne eine Sitzung, um ihre Magic-Context-Details zu sehen.",
    readFailed: "Die Befehlsergebnisse konnten nicht gelesen werden.",
    noDatabase: "Die Magic-Context-Datenbank ist nicht verfügbar.",
    stale: "Aktualisierung fehlgeschlagen. Letzte bekannte Werte.",
    openDetails: "Details öffnen",
    openFailed: "Das Panel konnte hier nicht geöffnet werden.",
    recompRequested: "Neuaufbau angefordert",
    wrapupRequested: "Wrapup angefordert",
    embedRequested: "Einbettung angefordert",
    rebuildDone: "Neuaufbau des Verlaufs abgeschlossen",
    rebuildFailed: "Neuaufbau des Verlaufs fehlgeschlagen",
    dreamDone: "Dreamer-Lauf abgeschlossen",
    dreamFailed: "Dreamer-Lauf fehlgeschlagen"
  },
  ja: {
    title: "コマンドの結果",
    rebuild: "再構築",
    history: "履歴の更新",
    dreamer: "Dreamer",
    drops: "待機中の削除",
    embedded: "埋め込み済みセクション",
    running: "実行中",
    done: "完了",
    failed: "失敗",
    nothingNew: "新しい内容なし",
    skipped: "スキップ",
    none: "未実行",
    unavailable: "利用不可",
    sections: "セクション: {count}",
    messages: "メッセージ {from}–{to}",
    taskCounts: "完了: {done}、失敗: {failed}",
    note: "ここには Magic Context が保存した結果が表示されます。",
    noSession: "セッションを開くと Magic Context の詳細が表示されます。",
    readFailed: "コマンドの結果を読み取れませんでした。",
    noDatabase: "Magic Context のデータベースを利用できません。",
    stale: "更新に失敗しました。前回の値を表示しています。",
    openDetails: "詳細を開く",
    openFailed: "ここではパネルを開けませんでした。",
    recompRequested: "再構築の要求",
    wrapupRequested: "wrapup の要求",
    embedRequested: "埋め込みの要求",
    rebuildDone: "履歴の再構築が完了しました",
    rebuildFailed: "履歴の再構築に失敗しました",
    dreamDone: "Dreamer の実行が完了しました",
    dreamFailed: "Dreamer の実行に失敗しました"
  },
  ko: {
    title: "명령 결과",
    rebuild: "재구성",
    history: "기록 업데이트",
    dreamer: "Dreamer",
    drops: "대기 중인 삭제",
    embedded: "임베딩된 섹션",
    running: "실행 중",
    done: "완료",
    failed: "실패",
    nothingNew: "새 항목 없음",
    skipped: "건너뜀",
    none: "실행 기록 없음",
    unavailable: "사용할 수 없음",
    sections: "섹션: {count}",
    messages: "메시지 {from}–{to}",
    taskCounts: "완료: {done}, 실패: {failed}",
    note: "아래는 Magic Context가 저장한 결과입니다.",
    noSession: "세션을 열면 Magic Context 세부 정보가 표시됩니다.",
    readFailed: "명령 결과를 읽지 못했습니다.",
    noDatabase: "Magic Context 데이터베이스를 사용할 수 없습니다.",
    stale: "업데이트에 실패했습니다. 마지막으로 확인한 값입니다.",
    openDetails: "세부 정보 열기",
    openFailed: "여기에서는 패널을 열 수 없습니다.",
    recompRequested: "재구성 요청",
    wrapupRequested: "wrapup 요청",
    embedRequested: "임베딩 요청",
    rebuildDone: "기록 재구성이 완료되었습니다",
    rebuildFailed: "기록 재구성에 실패했습니다",
    dreamDone: "Dreamer 실행이 완료되었습니다",
    dreamFailed: "Dreamer 실행에 실패했습니다"
  },
  pl: {
    title: "Wyniki poleceń",
    rebuild: "Przebudowa",
    history: "Aktualizacja historii",
    dreamer: "Dreamer",
    drops: "Usunięcia w kolejce",
    embedded: "Osadzone sekcje",
    running: "W toku",
    done: "Gotowe",
    failed: "Błąd",
    nothingNew: "Nic nowego",
    skipped: "Pominięto",
    none: "Brak uruchomień",
    unavailable: "Niedostępne",
    sections: "sekcje: {count}",
    messages: "wiadomości {from}–{to}",
    taskCounts: "ukończone: {done}, nieudane: {failed}",
    note: "To wyniki zapisane przez Magic Context.",
    noSession: "Otwórz sesję, aby zobaczyć jej szczegóły Magic Context.",
    readFailed: "Nie udało się odczytać wyników poleceń.",
    noDatabase: "Baza danych Magic Context jest niedostępna.",
    stale: "Aktualizacja nie powiodła się. Ostatnie znane wartości.",
    openDetails: "Otwórz szczegóły",
    openFailed: "Nie udało się tutaj otworzyć panelu.",
    recompRequested: "Zlecono przebudowę",
    wrapupRequested: "Zlecono wrapup",
    embedRequested: "Zlecono osadzanie",
    rebuildDone: "Przebudowa historii zakończona",
    rebuildFailed: "Przebudowa historii nie powiodła się",
    dreamDone: "Przebieg Dreamera zakończony",
    dreamFailed: "Przebieg Dreamera nie powiódł się"
  },
  "pt-BR": {
    title: "Resultados dos comandos",
    rebuild: "Reconstrução",
    history: "Atualização do histórico",
    dreamer: "Dreamer",
    drops: "Descartes na fila",
    embedded: "Seções com embeddings",
    running: "Em andamento",
    done: "Concluído",
    failed: "Falhou",
    nothingNew: "Nada novo",
    skipped: "Ignorado",
    none: "Nenhuma execução",
    unavailable: "Indisponível",
    sections: "seções: {count}",
    messages: "mensagens {from}–{to}",
    taskCounts: "concluídas: {done}, com falha: {failed}",
    note: "Estes são os resultados salvos pelo Magic Context.",
    noSession: "Abra uma sessão para ver os detalhes do Magic Context.",
    readFailed: "Não foi possível ler os resultados dos comandos.",
    noDatabase: "O banco de dados do Magic Context não está disponível.",
    stale: "Falha ao atualizar. Últimos valores conhecidos.",
    openDetails: "Abrir detalhes",
    openFailed: "Não foi possível abrir o painel aqui.",
    recompRequested: "Reconstrução solicitada",
    wrapupRequested: "Wrapup solicitado",
    embedRequested: "Embeddings solicitados",
    rebuildDone: "Reconstrução do histórico concluída",
    rebuildFailed: "Falha na reconstrução do histórico",
    dreamDone: "Execução do Dreamer concluída",
    dreamFailed: "Falha na execução do Dreamer"
  },
  tr: {
    title: "Komut sonuçları",
    rebuild: "Yeniden oluşturma",
    history: "Geçmiş güncellemesi",
    dreamer: "Dreamer",
    drops: "Sıradaki silmeler",
    embedded: "Gömülü bölümler",
    running: "Çalışıyor",
    done: "Tamamlandı",
    failed: "Başarısız",
    nothingNew: "Yeni bir şey yok",
    skipped: "Atlandı",
    none: "Henüz çalışmadı",
    unavailable: "Kullanılamıyor",
    sections: "bölüm: {count}",
    messages: "{from}–{to} iletileri",
    taskCounts: "tamamlanan: {done}, başarısız: {failed}",
    note: "Bunlar Magic Context’in kaydettiği sonuçlardır.",
    noSession: "Magic Context ayrıntılarını görmek için bir oturum açın.",
    readFailed: "Komut sonuçları okunamadı.",
    noDatabase: "Magic Context veritabanı kullanılamıyor.",
    stale: "Güncelleme başarısız. Son bilinen değerler.",
    openDetails: "Ayrıntıları aç",
    openFailed: "Panel burada açılamadı.",
    recompRequested: "Yeniden oluşturma istendi",
    wrapupRequested: "Wrapup istendi",
    embedRequested: "Gömme istendi",
    rebuildDone: "Geçmiş yeniden oluşturuldu",
    rebuildFailed: "Geçmiş yeniden oluşturulamadı",
    dreamDone: "Dreamer çalışması tamamlandı",
    dreamFailed: "Dreamer çalışması başarısız oldu"
  },
  uk: {
    title: "Результати команд",
    rebuild: "Перебудова",
    history: "Оновлення історії",
    dreamer: "Dreamer",
    drops: "Видалення в черзі",
    embedded: "Вбудовані розділи",
    running: "Триває",
    done: "Готово",
    failed: "Помилка",
    nothingNew: "Нічого нового",
    skipped: "Пропущено",
    none: "Ще не запускалося",
    unavailable: "Недоступно",
    sections: "розділів: {count}",
    messages: "повідомлення {from}–{to}",
    taskCounts: "виконано: {done}, з помилкою: {failed}",
    note: "Це результати, які зберіг Magic Context.",
    noSession: "Відкрийте сеанс, щоб побачити його подробиці Magic Context.",
    readFailed: "Не вдалося прочитати результати команд.",
    noDatabase: "База даних Magic Context недоступна.",
    stale: "Не вдалося оновити. Останні відомі значення.",
    openDetails: "Відкрити подробиці",
    openFailed: "Тут не вдалося відкрити панель.",
    recompRequested: "Запитано перебудову",
    wrapupRequested: "Запитано wrapup",
    embedRequested: "Запитано вбудовування",
    rebuildDone: "Перебудову історії завершено",
    rebuildFailed: "Не вдалося перебудувати історію",
    dreamDone: "Запуск Dreamer завершено",
    dreamFailed: "Запуск Dreamer завершився помилкою"
  },
  "zh-CN": {
    title: "命令结果",
    rebuild: "重建",
    history: "历史更新",
    dreamer: "Dreamer",
    drops: "排队中的删除",
    embedded: "已嵌入的分段",
    running: "运行中",
    done: "完成",
    failed: "失败",
    nothingNew: "没有新内容",
    skipped: "已跳过",
    none: "尚未运行",
    unavailable: "不可用",
    sections: "分段：{count}",
    messages: "消息 {from}–{to}",
    taskCounts: "完成：{done}，失败：{failed}",
    note: "以下是 Magic Context 保存的结果。",
    noSession: "打开一个会话即可查看其 Magic Context 详情。",
    readFailed: "无法读取命令结果。",
    noDatabase: "Magic Context 数据库不可用。",
    stale: "更新失败。显示上次获取的值。",
    openDetails: "打开详情",
    openFailed: "无法在此处打开面板。",
    recompRequested: "已请求重建",
    wrapupRequested: "已请求 wrapup",
    embedRequested: "已请求嵌入",
    rebuildDone: "历史重建已完成",
    rebuildFailed: "历史重建失败",
    dreamDone: "Dreamer 运行已完成",
    dreamFailed: "Dreamer 运行失败"
  },
  "zh-TW": {
    title: "指令結果",
    rebuild: "重建",
    history: "歷史更新",
    dreamer: "Dreamer",
    drops: "佇列中的刪除",
    embedded: "已嵌入的區段",
    running: "執行中",
    done: "完成",
    failed: "失敗",
    nothingNew: "沒有新內容",
    skipped: "已略過",
    none: "尚未執行",
    unavailable: "無法取得",
    sections: "區段：{count}",
    messages: "訊息 {from}–{to}",
    taskCounts: "完成：{done}，失敗：{failed}",
    note: "以下是 Magic Context 儲存的結果。",
    noSession: "開啟工作階段即可查看其 Magic Context 詳細資料。",
    readFailed: "無法讀取指令結果。",
    noDatabase: "Magic Context 資料庫無法使用。",
    stale: "更新失敗。顯示上次取得的值。",
    openDetails: "開啟詳細資料",
    openFailed: "無法在此處開啟面板。",
    recompRequested: "已要求重建",
    wrapupRequested: "已要求 wrapup",
    embedRequested: "已要求嵌入",
    rebuildDone: "歷史重建已完成",
    rebuildFailed: "歷史重建失敗",
    dreamDone: "Dreamer 執行已完成",
    dreamFailed: "Dreamer 執行失敗"
  }
};
var commandText = (locale) => copy[locale];
var fill = (template, values) => template.replace(/\{(\w+)\}/g, (match, key) => (key in values) ? String(values[key]) : match);

// service/command-outcomes.ts
var PASS_GAP_MS = 30 * 60000;
var MAX_RUN_ROWS = 100;
var MAX_TASKS = 12;
var MAX_TASKS_JSON = 65536;
var REBUILD_KINDS = ["recomp", "partial-recomp", "upgrade"];
var HARNESS_LIST = OPENCODE_HARNESSES.map(() => "?").join(", ");
var unavailable = () => ({ recomp: null, history: null, dream: null, queuedDrops: null, embedding: null });
var hasColumns2 = (database, table, needed) => {
  const columns = tableColumns(database, table);
  return needed.every((column) => columns.has(column));
};
var historianStatus = (value) => value === "success" || value === "noop" || value === "failed" ? value : null;
var historianRows = (database, sessionId, kinds) => {
  const needed = ["session_id", "run_kind", "status", "chunk_start_ordinal", "chunk_end_ordinal", "compartments_produced", "created_at"];
  if (!hasColumns2(database, "historian_runs", needed))
    return null;
  const harness = tableColumns(database, "historian_runs").has("harness") ? ` AND harness IN (${HARNESS_LIST})` : "";
  return database.prepare(`SELECT status, chunk_start_ordinal, chunk_end_ordinal, compartments_produced, created_at FROM historian_runs
     WHERE session_id = ?${harness} AND run_kind IN (${kinds.map(() => "?").join(", ")})
     ORDER BY created_at DESC LIMIT ${MAX_RUN_ROWS}`).all(sessionId, ...harness ? OPENCODE_HARNESSES : [], ...kinds);
};
var isCompacting = (database, sessionId) => {
  if (!hasColumns2(database, "session_meta", ["session_id", "compartment_in_progress"]))
    return false;
  const row = database.prepare("SELECT compartment_in_progress FROM session_meta WHERE session_id = ? LIMIT 1").get(sessionId);
  return finiteNumber(row?.compartment_in_progress) === 1;
};
var isPublished = (database, sessionId, lastPassAt) => {
  if (!hasColumns2(database, "compartments", ["session_id", "created_at"]))
    return null;
  const row = database.prepare("SELECT MIN(created_at) AS created_at FROM compartments WHERE session_id = ?").get(sessionId);
  const oldest = finiteNumber(row?.created_at);
  return oldest !== null && oldest >= lastPassAt;
};
var rebuildOutcome = (database, sessionId, now) => {
  const rows = historianRows(database, sessionId, REBUILD_KINDS);
  if (!rows)
    return null;
  const [newest] = rows;
  if (!newest)
    return { latest: null };
  const status = historianStatus(newest.status);
  const at = timestamp(newest.created_at);
  if (!status || !at)
    return null;
  let first = newest;
  let sections = finiteNumber(newest.compartments_produced) ?? 0;
  for (const earlier of rows.slice(1)) {
    const start = finiteNumber(earlier.chunk_start_ordinal);
    const end = finiteNumber(earlier.chunk_end_ordinal);
    const nextStart = finiteNumber(first.chunk_start_ordinal);
    const gap = (finiteNumber(first.created_at) ?? 0) - (finiteNumber(earlier.created_at) ?? 0);
    if (start === null || end === null || nextStart === null || start >= nextStart || nextStart > end + 1 || gap > PASS_GAP_MS)
      break;
    first = earlier;
    sections += finiteNumber(earlier.compartments_produced) ?? 0;
  }
  const published = status === "success" ? isPublished(database, sessionId, finiteNumber(newest.created_at) ?? 0) : true;
  if (published === null)
    return null;
  const running = !published && now - (finiteNumber(newest.created_at) ?? 0) <= PASS_GAP_MS && isCompacting(database, sessionId);
  return {
    latest: {
      status: running ? "running" : published ? status : "failed",
      sections,
      fromMessage: finiteNumber(first.chunk_start_ordinal),
      toMessage: finiteNumber(newest.chunk_end_ordinal),
      at
    }
  };
};
var historyOutcome = (database, sessionId) => {
  const rows = historianRows(database, sessionId, ["incremental"]);
  if (!rows)
    return null;
  const [newest] = rows;
  if (!newest)
    return { latest: null };
  const status = historianStatus(newest.status);
  const at = timestamp(newest.created_at);
  return status && at ? { latest: { status, sections: finiteNumber(newest.compartments_produced) ?? 0, at } } : null;
};
var taskNames = (value) => {
  let decoded;
  try {
    decoded = JSON.parse(stringValue(value) ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(decoded))
    return [];
  return decoded.slice(0, MAX_TASKS).flatMap((task) => {
    const name = typeof task === "object" && task !== null && "name" in task ? task.name : null;
    return typeof name === "string" && /^[a-z][a-z-]{0,39}$/.test(name) ? [name] : [];
  });
};
var dreamOutcome = (database, sessionId) => {
  const needed = ["project_path", "finished_at", "tasks_json", "tasks_succeeded", "tasks_failed"];
  if (!hasColumns2(database, "dream_runs", needed))
    return null;
  const project = projectIdentity(database, sessionId);
  if (!project)
    return null;
  const row = database.prepare(`SELECT finished_at, tasks_succeeded, tasks_failed,
       CASE WHEN length(tasks_json) <= ${MAX_TASKS_JSON} THEN tasks_json END AS tasks_json
     FROM dream_runs WHERE project_path = ? ORDER BY finished_at DESC LIMIT 1`).get(project);
  if (!row)
    return { latest: null };
  const at = timestamp(row.finished_at);
  return at ? { latest: { at, tasks: taskNames(row.tasks_json), succeeded: finiteNumber(row.tasks_succeeded) ?? 0, failed: finiteNumber(row.tasks_failed) ?? 0 } } : null;
};
var queuedDrops = (database, sessionId) => {
  if (!hasColumns2(database, "pending_ops", ["session_id", "operation"]))
    return null;
  return finiteNumber(database.prepare("SELECT COUNT(*) AS count FROM pending_ops WHERE session_id = ? AND operation = 'drop'").get(sessionId)?.count);
};
var embeddingCoverage = (database, sessionId) => {
  if (!hasColumns2(database, "compartments", ["id", "session_id"]) || !hasColumns2(database, "compartment_chunk_embeddings", ["compartment_id", "session_id"]))
    return null;
  const row = database.prepare(`SELECT COUNT(*) AS sections,
       (SELECT COUNT(DISTINCT compartment_id) FROM compartment_chunk_embeddings WHERE session_id = ?) AS embedded
     FROM compartments WHERE session_id = ?`).get(sessionId, sessionId);
  const sections = finiteNumber(row?.sections);
  const embedded = finiteNumber(row?.embedded);
  return sections === null || embedded === null ? null : { embedded: Math.min(embedded, sections), sections };
};
var readCommandOutcomes = async ({
  sessionId,
  databasePath,
  configurationValid = true,
  requests = null,
  now = Date.now()
}) => {
  const result = (database, outcomes = unavailable()) => ({ schemaVersion: 1, sessionId, database, ...outcomes, requests });
  if (!configurationValid)
    return result("error");
  const sqlite = await loadSqlite();
  if (!sqlite)
    return result("unsupported");
  const state = await fileState(databasePath);
  if (state !== "ready")
    return result(state === "missing" ? "missing" : "error");
  let database = null;
  try {
    database = openDatabase(sqlite, databasePath);
    return result("ready", {
      recomp: rebuildOutcome(database, sessionId, now),
      history: historyOutcome(database, sessionId),
      dream: dreamOutcome(database, sessionId),
      queuedDrops: queuedDrops(database, sessionId),
      embedding: embeddingCoverage(database, sessionId)
    });
  } catch {
    return result("error");
  } finally {
    database?.close();
  }
};

// service/run-notifier.ts
var NOTIFY_POLL_MS = 15000;
var COOLDOWN_MS = 60000;
var BUSY_TIMEOUT_MS = 250;
var MAX_ROWS = 200;
var MAX_PENDING = 50;
var MAX_ATTEMPTS = 3;
var createRunNotifier = ({
  databasePath,
  startedAt,
  send,
  readLocale
}) => {
  const pending = { rebuild: [], dream: [] };
  const lastSent = { rebuild: Number.NEGATIVE_INFINITY, dream: Number.NEGATIVE_INFINITY };
  const attempts = { rebuild: 0, dream: 0 };
  const reportedRebuilds = new Map;
  let lastDreamId = 0;
  let busy = false;
  const scanRebuilds = (database, now) => {
    if (!hasColumns2(database, "historian_runs", ["id", "session_id", "run_kind", "created_at"]))
      return;
    const harness = tableColumns(database, "historian_runs").has("harness") ? ` AND harness IN (${OPENCODE_HARNESSES.map(() => "?").join(", ")})` : "";
    const rows = database.prepare(`SELECT session_id, MAX(id) AS id FROM historian_runs
       WHERE run_kind = 'recomp' AND created_at >= ?${harness} GROUP BY session_id ORDER BY id LIMIT ${MAX_ROWS}`).all(startedAt, ...harness ? OPENCODE_HARNESSES : []);
    for (const row of rows) {
      const session = stringValue(row.session_id);
      const id = finiteNumber(row.id);
      if (!session || id === null || id <= (reportedRebuilds.get(session) ?? 0))
        continue;
      const latest = rebuildOutcome(database, session, now)?.latest;
      if (!latest || latest.status === "running")
        continue;
      reportedRebuilds.set(session, id);
      pending.rebuild.push({ failed: latest.status === "failed", detail: { sections: latest.sections } });
    }
  };
  const scanDreams = (database) => {
    if (!hasColumns2(database, "dream_runs", ["id", "finished_at", "tasks_json", "tasks_succeeded", "tasks_failed"]))
      return;
    const rows = database.prepare(`SELECT id, tasks_succeeded, tasks_failed, CASE WHEN length(tasks_json) <= 65536 THEN tasks_json END AS tasks_json
       FROM dream_runs WHERE id > ? AND finished_at >= ? ORDER BY id LIMIT ${MAX_ROWS}`).all(lastDreamId, startedAt);
    for (const row of rows) {
      lastDreamId = finiteNumber(row.id) ?? lastDreamId;
      const failed = (finiteNumber(row.tasks_failed) ?? 0) > 0;
      if (!failed && (finiteNumber(row.tasks_succeeded) ?? 0) === 0)
        continue;
      pending.dream.push({ failed, detail: { tasks: taskNames(row.tasks_json) } });
    }
  };
  const scan = async (now) => {
    const sqlite = await loadSqlite();
    if (!sqlite || await fileState(databasePath) !== "ready")
      return;
    let database = null;
    try {
      database = new sqlite.DatabaseSync(databasePath, { readOnly: true });
      database.exec(`PRAGMA query_only = ON; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
      scanRebuilds(database, now);
      scanDreams(database);
    } catch {} finally {
      database?.close();
    }
  };
  const compose = async (kind, runs) => {
    const text = commandText(localeFor(await readLocale().catch(() => "en")));
    const failed = runs.filter((run) => run.failed).length;
    const title = kind === "rebuild" ? failed ? text.rebuildFailed : text.rebuildDone : failed ? text.dreamFailed : text.dreamDone;
    const [only] = runs;
    const body = runs.length > 1 ? fill(text.taskCounts, { done: runs.length - failed, failed }) : ("sections" in only.detail) ? fill(text.sections, { count: only.detail.sections }) : only.detail.tasks.join(", ");
    return { title, body };
  };
  const deliver = async (kind, now) => {
    const queue = pending[kind];
    if (!queue.length || now - lastSent[kind] < COOLDOWN_MS)
      return;
    queue.splice(0, queue.length - MAX_PENDING);
    const count = queue.length;
    try {
      const { delivered } = await send(await compose(kind, queue.slice(0, count)));
      if (delivered)
        lastSent[kind] = now;
    } catch {
      attempts[kind] += 1;
      if (attempts[kind] < MAX_ATTEMPTS)
        return;
    }
    attempts[kind] = 0;
    queue.splice(0, count);
  };
  return {
    tick: async (now = Date.now()) => {
      if (busy)
        return;
      busy = true;
      try {
        await scan(now);
        await deliver("rebuild", now);
        await deliver("dream", now);
      } finally {
        busy = false;
      }
    }
  };
};

// service/dashboard-routes-cache.ts
var CACHE_WINDOWS = ["200", "400", "600", "800", "1000"];
var cacheRoutes = {
  "/dashboard/cache/sessions": {
    params: {
      subagents: (value) => value === "1",
      limit: (value) => CACHE_WINDOWS.includes(value),
      harness: (value) => value === "opencode" || value === "opencode2"
    },
    read: (config, query, cache) => cache.sessions(config.paths, query.subagents === "1", Number(query.limit ?? CACHE_WINDOWS[0]), query.harness ?? null)
  },
  "/dashboard/cache/events": {
    params: {
      session: (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value),
      limit: (value) => CACHE_WINDOWS.includes(value)
    },
    required: ["session"],
    read: (config, query, cache) => cache.events(config.paths, query.session, Number(query.limit ?? CACHE_WINDOWS[0]))
  }
};

// service/dashboard-config.ts
import { createHash as createHash3 } from "node:crypto";
import { constants } from "node:fs";
import fs3 from "node:fs/promises";
import path4 from "node:path";

// service/config-settings.ts
var CONFIG_SETTINGS = {
  enabled: { fallback: true, about: "Enable magic context (default: true)" },
  allow_home_project: { fallback: false, about: "Allow Magic Context sessions launched from the exact canonical home directory. A non-git home uses its deterministic dir: identity; a home repository uses its git: identity. USER-LEVEL ONLY: project config is ignored. The home identity is excluded from registry seed exports, never resolves descendants by containment, and cannot join a workspace." },
  "mural.enabled": { fallback: false },
  "mural.model": { about: "Deprecated: ignored. compress-cues now uses the dreamer model for each harness, like every other dreamer task; override it with dreamer.opencode.tasks.compress-cues.model (or the pi/omp equivalent). Remove this key; it no longer does anything." },
  transform_mode: { fallback: "ts", about: 'Experimental: routes the entire Magic Context runtime for the project through the ck-mc Rust module over subc (requires user-level `subc` config); "ts" is the current TypeScript pipeline.' },
  auto_update: { about: "Enable automatic npm self-update checks for the OpenCode plugin. Security: USER-only in config loader, so hostile project configs cannot suppress updates." },
  language: { about: `Output language for Magic Context's generated content and guidance, as a 2-letter ISO 639-1 code (e.g. "tr", "es", "de", "ja", "pt"). When set, the historian, dreamer, and the agent-guidance block instruct the model to write its PROSE in this language while keeping all structural tokens (XML tags, the five memory category names, code identifiers, file paths) in English. USER-LEVEL ONLY (ignored in project config for security). Unset = today's behavior (model mirrors the conversation; English scaffolding). Changing it triggers one cache re-materialization; existing compartments/memories keep their original language until naturally rewritten.` },
  profile: { about: "Select a named user-owned model profile. A valid project name overrides this user default; an empty string, null, or other non-string project value is ignored with a warning so the user selection still applies. Unknown names warn and use the base configuration." },
  profiles: { open: true, about: "User-level named model profiles. A profile may contain only historian/dreamer model, fallback_models, OpenCode variant, and Pi/OMP thinking_level fields; task execution policy (including timeout_minutes) is excluded. Project configs may select a name but cannot define profiles." },
  "historian.temperature": { about: "Sampling temperature (0-2)" },
  "historian.top_p": { about: "Nucleus sampling top_p (0-1)" },
  "historian.prompt": { about: "Additional system prompt text" },
  "historian.tools": { open: true, about: "Tool enable/disable overrides" },
  "historian.disable": { about: "Disable this agent" },
  "historian.description": { about: "Agent description" },
  "historian.mode": { about: "Agent mode (subagent, primary, or all)" },
  "historian.color": { about: "Hex color for the agent (e.g. '#a1b2c3')" },
  "historian.maxSteps": { about: "Maximum tool-call steps per invocation" },
  "historian.permission.edit": {},
  "historian.permission.bash": { open: true },
  "historian.permission.webfetch": {},
  "historian.permission.doom_loop": {},
  "historian.permission.external_directory": {},
  "historian.maxTokens": { about: "Maximum output tokens" },
  "historian.expand_tools": { open: true, about: 'Readable historian tool expansions, keyed by exact host tool name. Templates override built-in defaults; false disables an expansion. Supports ${input.path}, ${output.path}, bare ${output}, array [N], [*].field, .each("${field}"), .join("separator"), .count and final .truncate(N). Missing fields are empty. Historian text and lists have no implicit caps; explicit .truncate(N) keeps complete sentences and marks omitted characters, or emits only the marker if no sentence fits. When the ctx_expand history-recovery tool is called in verbose mode, its tool-call previews retain their original built-in templates and limits (300 characters per placeholder, 10 list elements, 1000 characters per expansion). Valid in user and project config; never changes the wire or default ctx_expand transcript.' },
  "historian.opencode.model": { open: true, about: "Primary historian OpenCode model entry. When set, only this model and fallback_models are used; exhaustion reports failure, never the session model. When absent, OpenCode inherits the session model." },
  "historian.opencode.fallback_models": { about: "Ordered historian fallback OpenCode entries. A configured primary never adds the session model after this list. Requires an array; legacy singleton values migrate to a one-element array." },
  "historian.opencode.variant": { about: "OpenCode reasoning variant for the primary entry when it declares none. Fallback entries declare variants per-entry." },
  "historian.pi.model": { open: true, about: "Primary historian Pi model entry. When set, only this model and fallback_models are used; exhaustion reports failure, never the session model. When absent, Pi does not run the historian." },
  "historian.pi.fallback_models": { about: "Ordered historian fallback Pi entries. The session model is never appended. Requires an array; legacy singleton values migrate to a one-element array." },
  "historian.pi.thinking_level": { about: "Pi thinking level for the primary entry when it declares none. Fallback entries declare thinking levels per-entry." },
  "historian.omp.model": { open: true, about: "Primary historian OMP model entry. When set, only this model and fallback_models are used; exhaustion reports failure, never the session model. An absent OMP block inherits the Pi block; a selected block without a model does not run the historian." },
  "historian.omp.fallback_models": { about: "Ordered historian fallback OMP entries. The session model is never appended." },
  "historian.omp.thinking_level": { about: "OMP thinking level for the primary entry when it declares none. Fallback entries declare thinking levels per-entry." },
  "historian.runner": { about: 'Which side runs the historian completion in Rust transform mode: "host" queues it for this process to run on the configured historian model, "broca" routes it to the Broca module. When unset the harness decides: OpenCode 1 and OpenCode 2 use "host", Claude Code (through the Thalamus gateway, which has no host to run a completion) uses "broca". User-level config only — it decides whose provider account pays for the call.' },
  "historian.host_runner.enabled": { about: "Whether this process answers historian runs queued for a claimant (default true). Setting it to false stops the pull loop without changing historian.runner, so an operator can take one machine out of the lane and leave the queued runs for another claimant or for the runner setting to be changed deliberately." },
  "historian.two_pass": { fallback: false, about: "Run a second editor pass over historian output to clean low-signal U: lines and cross-compartment duplicates. Adds ~1 extra API call and ~1.3x cost per historian run. Useful for models without extended thinking support. (default: false)" },
  "historian.disallowed_tools": { fallback: [], about: "Legacy compatibility setting. Historians, recomp and editor passes always run with zero tools and locked permissions; this list no longer changes their tool surface. (default: [])" },
  "dreamer.temperature": { about: "Sampling temperature (0-2)" },
  "dreamer.top_p": { about: "Nucleus sampling top_p (0-1)" },
  "dreamer.disable": { about: "Disable the dreamer: no scheduled or manual dream task runs. Also turns off smart notes (ctx_note drops surface_condition even with smart_notes.enabled true) and the historian's collection of user observations for review-user-memories. dreamer.inject_docs still applies." },
  "dreamer.description": { about: "Agent description" },
  "dreamer.mode": { about: "Agent mode (subagent, primary, or all)" },
  "dreamer.color": { about: "Hex color for the agent (e.g. '#a1b2c3')" },
  "dreamer.maxSteps": { about: "Maximum tool-call steps per invocation" },
  "dreamer.maxTokens": { about: "Maximum output tokens" },
  "dreamer.runner": { about: `Which side runs the dreamer completions the Rust module routes (classify-memories) in Rust transform mode: "host" runs them on this process's carrier, "broca" routes them to the Broca module. When unset, historian.runner applies, and when that is unset too the harness decides the same way it does for the historian. User-level config only.` },
  "dreamer.opencode.model": { open: true, about: "Primary OpenCode model entry." },
  "dreamer.opencode.fallback_models": { about: "Ordered fallback OpenCode entries. New-shape configuration requires an array; legacy singleton values migrate to a one-element array." },
  "dreamer.opencode.variant": { about: "OpenCode reasoning variant for the primary entry when it declares none. Fallback entries declare variants per-entry." },
  "dreamer.opencode.tasks": { open: true, about: "OpenCode task execution overrides. Each named task accepts only model, fallback_models, variant, and timeout_minutes." },
  "dreamer.pi.model": { open: true, about: "Primary Pi model entry." },
  "dreamer.pi.fallback_models": { about: "Ordered fallback Pi entries. New-shape configuration requires an array; legacy singleton values migrate to a one-element array." },
  "dreamer.pi.thinking_level": { about: "Pi thinking level for the primary entry when it declares none. Fallback entries declare thinking levels per-entry." },
  "dreamer.pi.tasks": { open: true, about: "Pi task execution overrides. Each named task accepts only model, fallback_models, thinking_level, and timeout_minutes." },
  "dreamer.omp.model": { open: true, about: "Primary OMP model entry." },
  "dreamer.omp.fallback_models": { about: "Ordered fallback OMP entries." },
  "dreamer.omp.thinking_level": { about: "OMP thinking level for the primary entry when it declares none. Fallback entries declare thinking levels per-entry." },
  "dreamer.omp.tasks": { open: true, about: "OMP task execution overrides. Each named task accepts only model, fallback_models, thinking_level, and timeout_minutes." },
  "dreamer.tasks.map-memories.schedule": { fallback: "0 2 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.map-memories.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.verify.schedule": { fallback: "0 3 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.verify.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.verify-broad.schedule": { fallback: "0 4 * * 0", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.verify-broad.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.curate.schedule": { fallback: "0 4 * * 0", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.curate.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.compress-cues.schedule": { fallback: "0 4 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.compress-cues.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.classify-memories.schedule": { fallback: "0 6 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.classify-memories.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.retrospective.schedule": { fallback: "0 5 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.retrospective.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.retrospective.recency_days": { fallback: 30, about: "retrospective: collect source messages from only the most recent N days" },
  "dreamer.tasks.maintain-docs.schedule": { fallback: "", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.maintain-docs.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.maintain-docs.max_tokens": { fallback: 12000, about: "Maximum combined token count of proposed ARCHITECTURE.md and STRUCTURE.md" },
  "dreamer.tasks.evaluate-smart-notes.schedule": { fallback: "0 3 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.evaluate-smart-notes.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.review-user-memories.schedule": { fallback: "0 3 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.review-user-memories.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.review-user-memories.promotion_threshold": { fallback: 3, about: "review-user-memories: min candidate observations before promotion is considered (default: 3)" },
  "dreamer.tasks.promote-primers.schedule": { fallback: "0 3 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.promote-primers.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.tasks.promote-primers.promotion_threshold": { fallback: 2, about: "promote-primers: min recurring source days before promotion is considered (default: 2)" },
  "dreamer.tasks.refresh-primers.schedule": { fallback: "0 3 * * *", about: '5-field cron schedule (e.g. "0 3 * * *"), or "" to disable this task.' },
  "dreamer.tasks.refresh-primers.token_budget": { about: "Cumulative prompt-token investigation budget (input + cache read + cache write) for one tool-loop child. Defaults: 2,500,000 for map-memories and verify; 3,000,000 for verify-broad; other tool-loop tasks vary. Completed answers are retained even if their usage crosses the budget." },
  "dreamer.inject_docs": { fallback: true, about: "Inject ARCHITECTURE.md and STRUCTURE.md into the m[0] `<project-docs>` block (default true). Not a dreamer setting despite its place under dreamer: it applies on every host, also with dreamer.disable true." },
  "smart_notes.enabled": { fallback: true, about: "Enable smart-note authoring and condition evaluation. Needs a runnable dreamer, which evaluates the conditions: with dreamer.disable true (or no dreamer block) ctx_note offers no surface_condition whatever this says. User-level only: tool definitions are process-wide. Changes require a host restart and rebuild each session's cached prompt once. Pending notes remain stored and unchecked; already-ready notes still surface." },
  "smart_notes.retina_handoff": { fallback: false, about: "When true, dreamer skips smart notes whose surface conditions compiled to retina provider configs at authoring time. Default false keeps both paths active until the retina consumer is deployed." },
  cache_ttl: { open: true, fallback: "5m", about: `How long Magic Context assumes the provider's cached prefix stays valid. It does not change the provider's actual cache lifetime, and it triggers no rebuild or fold: after an expiry the next request replays the same bytes. Magic Context uses it for diagnostics and, on OpenCode 2, to time an idle checkpoint in the host's session store (the experimental Rust transform still rebuilds on it). String (e.g. "5m", "1h", "30s") or per-model object ({ default: "5m", "provider/model": "1h", "provider/*": "never" }); keys resolve most-specific first (exact provider/model, bare model ID, shorter dash-prefixes, then the provider/* wildcard, then default). User and project settings, including an explicit "5m" or object default, apply on the next pass. Only built-in defaults are frozen per session, including across restarts: when unset, GPT-5.6 and later (including gpt-6*, through any provider prefix) use 30m, other models use 5m. /ctx-status shows the effective TTL and whether it comes from your config or a frozen built-in default. Editing the TTL never rewrites prompt bytes. OpenAI documents at least 30 minutes since the latest write or reuse: https://developers.openai.com/api/docs/guides/prompt-caching (Cache lifetime and Summary of model differences). Set to "never" to mean MC never assumes expiry (for a provider cache that an external cache-keep tool keeps warm). Provider-side extended TTL is a separate request-level concern (cache_control: { ttl } in the request body).` },
  "prompt_surface.default": { fallback: "full", about: 'Fallback prompt-surface preset ("full" or "light").' },
  "prompt_surface.models": { open: true, about: "Literal per-model routing. Keys are bare model IDs, provider/model, or provider/*; matching is case-sensitive and preserves additional slashes in model IDs." },
  "prompt_surface.guidance_override_path": { about: "USER-LEVEL ONLY path to a complete primary guidance section. Relative paths resolve from the user config file." },
  "prompt_surface.tool_descriptions": { open: true, about: "USER-LEVEL ONLY top-level description overrides keyed by ctx_* tool ID; parameter schemas and descriptions are unchanged." },
  output_reserve: { open: true, about: 'User-only output-token reservation override. Number or per-model object ({ default: 16384, "provider/model": 8192 }); 0 disables reservation. Takes precedence over every derived source: an explicit value here always wins against catalog output limits, provider window-geometry facts, and the 25%-of-context fallback (usable window = context window minus this reserve). When unset, Magic Context reserves the catalog output limit (capped at 25% of context) for shared-window providers and keeps proven separate-quota Google/Gemini windows unchanged.' },
  "models.window_overlay_path": { about: "Deprecated: ignored. Fusiform no longer publishes window-overlay data, so this setting no longer changes model window geometry. Remove this key." },
  toast_duration_ms: { fallback: 5000, about: "TUI toast lifetime in milliseconds for Magic Context notifications. Set to 0 to disable Magic Context toasts entirely (min: 0, max: 60000, default: 5000)" },
  execute_threshold_percentage: { open: true, fallback: 65, about: 'Context usage above which a pass counts as an execute pass. Queued drops and cleanup then apply on the next rewrite of the cached prompt (a new summary, a fold, /ctx-flush, or high pressure); the threshold does not start a rewrite for every queued drop. Number or per-model object ({ default: 65, "provider/model": 45 }). Values above 90 are rejected because the runtime caps at 90% of the output-reserved safe window (MAX_EXECUTE_THRESHOLD). Default: DEFAULT_EXECUTE_THRESHOLD_PERCENTAGE' },
  execute_threshold_tokens: { open: true, about: "Absolute token thresholds per model. When matched, overrides execute_threshold_percentage for that model. Accepts `default` for all models or per-model keys. Values above 90% × context_limit are clamped with a warning log. Min 5_000, max 2_000_000." },
  "execute_threshold_tokens.default": {},
  protected_tokens: { about: "Positive integer token floor to protect from automatic reclaim (min: 4_000, max: 1_000_000). When omitted, the derived default is clamp(round(0.05 × usableSoft), min(16_000, round(0.08 × usableSoft)), 64_000)." },
  protected_tags: { about: "Deprecated: number of recent tags to protect. Ignored for behaviour; use protected_tokens instead." },
  clear_reasoning_age: { about: "Deprecated and ignored. Use keep_reasoning_tokens instead." },
  keep_reasoning_tokens: { open: true, about: "Reasoning tokens to keep on rebuilding passes. Number or per-model object; exact, shorter model keys, provider/*, then default. Omitted: fixed 10,000. 0 removes all eligible historical reasoning; newest and exempt steps always stay." },
  history_budget_percentage: { fallback: 0.15, about: "Fraction of usable context (context_limit × execute_threshold) reserved for the session history block (default: 0.15)" },
  historian_timeout_ms: { fallback: 600000, about: "Timeout for each historian prompt call in both TypeScript and Rust transform modes, in milliseconds (default: 600000). A historian setting kept at the top level for compatibility; no effect while historian.disable is true or compaction.enabled is false." },
  "commit_cluster_trigger.enabled": { fallback: true, about: "Enable commit-cluster based historian triggering (default: true)" },
  "commit_cluster_trigger.min_clusters": { fallback: 3, about: "Minimum commit clusters required to trigger historian (min: 1, default: 3)" },
  "system_prompt_injection.enabled": { fallback: true, about: "When false, Magic Context adds nothing to any agent's system prompt. It still manages the messages: tags, history blocks and reminders stay. (default: true)" },
  "system_prompt_injection.skip_signatures": { fallback: ["<!-- magic-context: skip -->"], about: `Substring opt-out list. If the agent's system prompt contains any of these strings, Magic Context adds nothing to the system prompt of that call. It still manages the messages: tags, history blocks and reminders stay. Default "<!-- magic-context: skip -->" is meant to be added inside a custom agent's own prompt.` },
  "sqlite.cache_size_mb": { fallback: 64, about: "Page-cache size in MiB per connection (PRAGMA cache_size). Larger keeps more hot pages resident, cutting re-reads on repeated full-table scans. (min 2, max 2048, default 64)" },
  "sqlite.mmap_size_mb": { fallback: 0, about: "Memory-mapped I/O size in MiB (PRAGMA mmap_size). 0 disables mmap (SQLite default). Raising it can cut read overhead on large DBs at the cost of address space. (min 0, max 8192, default 0)" },
  "storage.enforce_private_permissions": { fallback: true, about: "When true (default), Magic Context creates and re-tightens its TypeScript-mode storage directories to owner-only 0700 and storage files to owner-only 0600. Set false only for a deliberate trusted-group deployment whose operator manages those files externally; in TypeScript mode Magic Context then skips its own creation modes and recursive tightening. In Rust transform mode, ck-mc's store library always keeps the shared data directory owner-only 0700, regardless of this setting. USER-LEVEL ONLY — ignored in project config for security. On Windows, POSIX chmod modes are already meaningless, so this setting is a no-op." },
  "rerank.provider": { fallback: "synapse", about: "Explicit ctx_search reranker: local Synapse by default, remote for hosted scoring, or off. Projects may only select off." },
  "rerank.endpoint": { about: "User-level rerank API base URL; prefix with tei+ for Hugging Face TEI." },
  "rerank.model": { about: "Hosted reranker model name." },
  "rerank.api_key": { about: "Bearer API key; supports {env:NAME} in user config, like embedding.api_key." },
  "rerank.timeout_ms": { about: "Hosted request timeout in milliseconds, clamped to 50–15000; also cancelled by ctx_search's abort signal." },
  "rerank.top_n": { fallback: 20, about: "Maximum fused candidates sent to the hosted reranker (1–20). Requests ask for a score for every submitted document; partial replies are rejected." },
  "embedding.provider": { fallback: "local", about: "Embedding provider. 'local' uses Xenova/all-MiniLM-L6-v2, 'openai-compatible' requires endpoint and model, 'synapse' uses the certified local Synapse lane with an explicit fallback provider, and 'off' disables embeddings. Session history is embedded for semantic ctx_search whenever the provider is not 'off', regardless of memory.enabled; memories are embedded only while memory.enabled is true." },
  "embedding.fallback_provider": { about: "Fallback provider for the Synapse lane. Required when provider is 'synapse'; local, openai-compatible, and off are valid." },
  "embedding.model": { about: "Embedding model name. Required for openai-compatible, ignored for local." },
  "embedding.endpoint": { about: "API endpoint URL. Required when provider is openai-compatible." },
  "embedding.api_key": { about: "API key for remote embedding provider (optional)" },
  "embedding.input_type": { about: "Default input_type for stored/indexed (passage) embeddings in the request body. Required by some openai-compatible providers (e.g. NVIDIA NIM). Omitted from the request when unset." },
  "embedding.query_input_type": { about: "Optional input_type for query (search) embeddings on asymmetric models (e.g. NVIDIA NIM 'query'). When unset, query embeddings use embedding.input_type. Passage/stored content always uses embedding.input_type." },
  "embedding.query_instruction": { about: "OpenAI-compatible query prefix override. A string is prepended verbatim to search queries; false disables the built-in model-family instruction. Qwen3-Embedding, gte-Qwen instruct, e5 instruct, and Nomic families have built-in recipes. Query-only changes do not re-embed stored content. User-level only; project values are ignored." },
  "embedding.document_prefix": { about: "OpenAI-compatible stored-document prefix override, prepended verbatim. Defaults to the model-family recipe (empty for Qwen3/gte/e5 instruct; 'search_document: ' for Nomic). Changing it changes stored vectors and triggers re-embedding. User-level only; project values are ignored." },
  "embedding.truncate": { about: "Optional truncate mode sent in the embedding request body (e.g. NVIDIA NIM accepts 'NONE' | 'START' | 'END'). Omitted from the request when unset." },
  "embedding.dimensions": { about: "Optional output width for Matryoshka embedding models (e.g. Qwen3-Embedding-8B accepts 768 | 1024 | 2048 | 4096; OpenAI text-embedding-3-* accept smaller widths than native). Sent as the OpenAI-compatible `dimensions` request field. Omitted from the request when unset, so the endpoint default applies. Changing it changes the produced vectors and folds into the embedding model identity, so switching widths re-embeds rather than mixing vector spaces. Not supported for the local provider, and ignored from project config like the other embedding fields (a repository cannot choose how private text is embedded)." },
  "embedding.max_input_tokens": { about: "Optional maximum input tokens for chunk embeddings. Defaults conservatively to 512 when omitted." },
  "embedding.local_runtime": { fallback: "auto", about: "Local provider only: ONNX runtime selection. 'auto' uses native under Node and uses WASM under Bun versions before 1.4.0, where Bun's NAPI teardown race can panic on quit; native is restored automatically on Bun 1.4.0+. Inference runs in a dedicated worker after disabling POSIX telemetry in the native process environment. Compiled Bun hosts and hosts without a verified in-process opt-out use a subprocess instead. Windows native ONNX emits OS-controlled ETW diagnostics, not direct uploads. On Bun before 1.4.0, even explicit 'native' uses WASM because native worker teardown can crash the process. Set 'wasm' to avoid loading the native addon on newer hosts too." },
  "embedding.local_dtype": { about: "Local provider only: ONNX model dtype passed to the transformers.js feature-extraction pipeline. Accepts the @huggingface/transformers DataType strings (auto, fp32, fp16, q8, int8, uint8, q4, bnb4, q4f16, q2, q2f16, q1, q1f16). Omitted keeps today's behavior (fp32). A non-default value changes the produced vectors and folds into the embedding model identity, so switching dtype re-embeds rather than mixing vector spaces. Useful for selecting a quantized variant (e.g. q8) of a larger multilingual model to cut memory and CPU cost; see issue #259." },
  "subc.connection_file": { about: "Path to the owner-only subc connection file." },
  "shadow_embedding.enabled": { fallback: false, about: "Developer-only Synapse shadow embedding lane switch." },
  temporal_awareness: { fallback: true, about: 'Inject wall-clock gap markers (<!-- +Xm -->) between user messages where > 5 min elapsed since the previous message, and add compact date ranges to compartment headings. Gives the agent a sense of session pacing and "how long ago" across multi-day sessions. Graduated from experimental.temporal_awareness; default: true (set false to opt out).' },
  keep_subagents: { fallback: false, about: "Debug: keep every settled Magic Context child session instead of deleting it after success: historian, all Dreamer tasks, smart-note evaluation and compilation, user-memory review, and memory migration. Kept Dreamer children can contain memory-pool text and user messages from other sessions of the same operator; their full transcript (prompt, tool calls, token usage, output) stays in the host session store. Kept sessions accumulate until manually cleared; leave false for normal use. Requires a restart to take effect. On OpenCode 2, one hidden session holds many runs; it is kept once any of its runs settled, and only a Dreamer session none of whose runs settled is still deleted." },
  debug_rpc: { fallback: false, about: "Developer-only: enable authenticated loopback RPCs for memory counters and heap snapshots. Disabled by default. USER-LEVEL ONLY and requires a restart." },
  fail_closed_blocking: { fallback: true, about: "When Magic Context cannot operate (schema fence mismatch, storage open/migration failure), block the primary-session prompt with a loud recovery error instead of silently degrading to native compaction. Default true. Set false only to restore the old degrade-silently behavior (not recommended). USER-LEVEL ONLY — ignored in project config for security. Requires a restart." },
  "compaction.enabled": { fallback: true, about: "When false, Magic Context stops managing the context window and keeps its knowledge layer: memory and docs/user-profile/key-files injection through additive m[0]/m[1], raw-message FTS indexing, dreamer, notes, ctx_search, ctx_expand, ctx_memory, and /ctx-embed remain available. MC's historian/compartment preparation, tagging, markers, pruning, folding, drops, strips, splicing, synthetic context-management todos, temporal markers, nudges, and fail-closed blocking stop; ctx_expand remains a knowledge-surface tool. fail_closed_blocking is inert: a transform failure passes the input messages through without blocking or cancelling. This setting does not enable native compaction: OpenCode's compaction.auto / compaction.prune or Pi's equivalent owns the window, or nothing does. MC's compaction.enabled in magic-context.jsonc is distinct from OpenCode's compaction.auto / compaction.prune in opencode.jsonc; they are different files and different owners. On the first turn after disabling, a long session may trigger one native compaction cycle; MC removes only its own marker boundary, leaves native boundaries and stored compartments intact, and does no pre-trimming mitigation. Marker cleanup is lazy per session, so an unresumed session is cleaned when it is next resumed. If compaction is enabled again, run /ctx-wrapup when the historian is runnable to catch up. OpenCode peer verification against v1.18.4 confirms native compaction covers child sessions: subagents receive additive memory/docs injection and no MC reclaim in this mode, so keep subagent tasks small or leave compaction.enabled on for long subagent runs. This is boot-resolved and requires a process restart; project-tier compaction.enabled is stripped so a cloned repository cannot disable the user's setting. The sidebar reports raw usage as Context: <pct>% · native compaction or Context: <pct>% · no active compaction and does not show an MC execute-threshold fill. /ctx-wrapup, /ctx-recomp, and /ctx-flush refuse without context-management side effects; /ctx-embed remains functional. Raw content hidden by a native boundary before Magic Context's first pass is not retroactively indexed." },
  "todowrite.enabled": { fallback: false, about: "Pi only: off by default. Set todowrite.enabled=true to register Magic Context's todowrite task-list tool and /todos command. OpenCode ships its own built-in todowrite; this setting has no effect there." },
  "todowrite.overlay": { fallback: true, about: "Pi only: show the persistent todo overlay above the editor while tasks are active." },
  "pi.subagent_extensions": { about: "User-only allowlist of Pi extensions for Magic Context subagent children. When set, children use --no-extensions and load only these entries (plus Magic Context's scoped child extension where applicable). Relative paths resolve from ~/.pi/agent, matching Pi's settings.json package location. Unset preserves normal Pi extension discovery." },
  smart_drops: { about: "Deprecated: ignored. Content-aware supersession reclaim is always on, only on passes already rebuilding the cache. Remove this key; it no longer does anything." },
  protected_tools: { open: true, about: "Keep each tool's newest N still-active results in every automatic drop lane (issue 621). User and project maps merge over defaults {todowrite: 1, ctx_reduce: 3}; 0 turns protection off. Names are case-insensitive and ignore leading mcp_. Holds even at 95% pressure, with no byte cap: large protected outputs can reach refusal sooner. Queued drops, from the agent or historian publication, are held until newer calls displace the result and a later cache-rebuilding pass applies them. The historian's summary is unaffected; the raw result leaves at the next fold. Frozen strips are unaffected. Changes and rotation never originate a bust; dropped results are never restored." },
  "caveman_text_compression.enabled": { fallback: false, about: "Apply deterministic caveman-style text compression to old conversation text. Active for primary sessions when enabled; never for subagents. Compresses user/assistant text in oldest-first tiers: ultra (oldest 20%), full, lite, untouched (newest 40%)." },
  "caveman_text_compression.min_chars": { fallback: 500, about: "Text parts shorter than this (characters) stay untouched. Min 100, max 10000. Default: 500." },
  "memory.enabled": { fallback: true, about: "Enable cross-session project memory (default: true). Also gates the dreamer's project-memory tasks: while false, map-memories, verify, verify-broad, curate, compress-cues, classify-memories, retrospective, promote-primers and refresh-primers neither run on schedule nor through /ctx-dream; maintain-docs, evaluate-smart-notes and review-user-memories still run. memory.auto_search and memory.git_commit_indexing do not depend on it. Does not affect history embedding or semantic ctx_search over session history; set embedding.provider to 'off' to stop all embedding." },
  "memory.injection_budget_tokens": { fallback: 4000, about: "Token budget for memory injection on session start (min: 500, max: 20000, default: 4000)" },
  "memory.auto_promote": { fallback: true, about: "Automatically promote eligible session facts into memory (default: true). No effect while memory.enabled is false." },
  "memory.retrieval_count_promotion_threshold": { fallback: 3, about: "Currently has no effect: no code reads this value, and memories are not promoted to permanent by retrieval count. Kept so existing configs stay valid (min: 1, default: 3)." },
  "memory.auto_search.enabled": { fallback: true, about: "Automatically append a compact <ctx-search-hint> to eligible user messages when relevant memories, conversation, or commits are found. Graduated from experimental.auto_search; on by default (set false to opt out). Independent of memory.enabled despite its place under memory: with memory off it still searches past conversation and commits, only the memory source is skipped." },
  "memory.auto_search.score_threshold": { fallback: 0.6, about: "Top hit score must exceed this threshold for the hint to fire (min: 0.3, max: 0.95, default: 0.60)" },
  "memory.auto_search.min_prompt_chars": { fallback: 20, about: "Skip hint when user message is shorter than this (min: 5, max: 500, default: 20)" },
  "memory.git_commit_indexing.enabled": { fallback: false, about: "Index HEAD git commits for ctx_search (git_commit source). Graduated from experimental.git_commit_indexing; opt-in, default off. Independent of memory.enabled despite its place under memory." },
  "memory.git_commit_indexing.since_days": { fallback: 365, about: "Days of HEAD history to index (min: 7, max: 3650, default: 365)" },
  "memory.git_commit_indexing.max_commits": { fallback: 2000, about: "Max commits kept per project; oldest evicted (min: 100, max: 20000, default: 2000)" }
};
var CONFIG_GROUPS = new Set(["mural", "historian", "historian.permission", "historian.opencode", "historian.pi", "historian.omp", "historian.host_runner", "dreamer", "dreamer.opencode", "dreamer.pi", "dreamer.omp", "dreamer.tasks", "dreamer.tasks.map-memories", "dreamer.tasks.verify", "dreamer.tasks.verify-broad", "dreamer.tasks.curate", "dreamer.tasks.compress-cues", "dreamer.tasks.classify-memories", "dreamer.tasks.retrospective", "dreamer.tasks.maintain-docs", "dreamer.tasks.evaluate-smart-notes", "dreamer.tasks.review-user-memories", "dreamer.tasks.promote-primers", "dreamer.tasks.refresh-primers", "smart_notes", "prompt_surface", "models", "commit_cluster_trigger", "system_prompt_injection", "sqlite", "storage", "rerank", "embedding", "subc", "shadow_embedding", "compaction", "todowrite", "pi", "caveman_text_compression", "memory", "memory.auto_search", "memory.git_commit_indexing"]);

// service/dashboard-projects.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync, realpathSync as realpathSync2, statSync as statSync2 } from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
var MAX_CARDS = 200;
var identityOfStored = (value) => /^(git|dir):/.test(value) ? value : `dir:${createHash2("md5").update(path3.resolve(value)).digest("hex").slice(0, 12)}`;
var memoryCounts = (magicContext) => {
  if (!hasColumns(tableColumns(magicContext, "memories"), "project_path", "status"))
    return null;
  const counts = new Map;
  const rows = magicContext.prepare("SELECT project_path, COUNT(*) AS count FROM memories WHERE status IN ('active', 'permanent') GROUP BY project_path").all();
  for (const row of rows) {
    const stored = stringValue(row.project_path);
    if (!stored)
      continue;
    const identity = identityOfStored(stored);
    counts.set(identity, (counts.get(identity) ?? 0) + (finiteNumber(row.count) ?? 0));
  }
  return counts;
};
var workspaceNames = (magicContext) => {
  const names = new Map;
  if (!hasColumns(tableColumns(magicContext, "workspaces"), "id", "name") || !hasColumns(tableColumns(magicContext, "workspace_members"), "workspace_id", "project_path"))
    return names;
  const rows = magicContext.prepare("SELECT m.project_path, w.name FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id").all();
  for (const row of rows)
    names.set(stringValue(row.project_path) ?? "", stringValue(row.name) ?? "");
  return names;
};
var isMainCheckout = (directory) => {
  try {
    return statSync2(path3.join(directory, ".git")).isDirectory();
  } catch {
    return false;
  }
};
var representative = (directories) => {
  let best = "";
  let bestIsMain = false;
  for (const directory of directories) {
    const main = isMainCheckout(directory);
    if (!best || main && !bestIsMain || main === bestIsMain && directory.length < best.length) {
      best = directory;
      bestIsMain = main;
    }
  }
  return best;
};
var baseName = (directory) => path3.basename(directory) || directory;
var foldersOf = (sessions) => {
  const folders = new Map;
  for (const { identity, archived, directory } of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (identity && !archived && directory)
      folders.set(identity, (folders.get(identity) ?? new Set).add(directory));
  }
  return folders;
};
var groupsOf = (sessions) => {
  const groups = new Map;
  for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!session.identity)
      continue;
    if (session.archived)
      continue;
    let group = groups.get(session.identity);
    if (!group)
      groups.set(session.identity, group = { sessions: 0, lastActivity: 0, label: "", harnesses: new Set });
    group.harnesses.add(session.harness);
    const label = session.projectName || baseName(session.directory || session.worktree);
    if (!group.label && label !== "/")
      group.label = label;
    if (!session.subagent) {
      group.sessions += 1;
      group.lastActivity = Math.max(group.lastActivity, session.updatedAt);
    } else if (group.lastActivity === 0) {
      group.lastActivity = session.updatedAt;
    }
  }
  return groups;
};
var cardName = (identity, group, directory) => directory ? baseName(directory) : group.label || identity.replace(/^(git|dir):(.{10}).*/, "$1:$2…");
var cardProjects = (sessions) => {
  const folders = foldersOf(sessions);
  return new Map([...groupsOf(sessions)].map(([identity, group]) => {
    const folder = representative(folders.get(identity) ?? new Set);
    return [identity, { name: cardName(identity, group, folder), folder }];
  }));
};
var homeProject = () => {
  const real = (directory) => {
    try {
      return realpathSync2(directory);
    } catch {
      return null;
    }
  };
  const home = real(os2.homedir());
  if (!home)
    return () => false;
  const identity = identityOfStored(home);
  return (project, directory) => project === identity || directory !== "" && real(directory) === home;
};
var cardsFrom = (magicContext, openCode) => {
  const sessions = readSessions(magicContext, openCode);
  if (!sessions)
    return null;
  const memories = memoryCounts(magicContext);
  const workspaces = workspaceNames(magicContext);
  const groups = groupsOf(sessions);
  const directories = foldersOf(sessions);
  const isHome = homeProject();
  const cards = [];
  for (const [identity, group] of [...groups].sort((a, b) => b[1].lastActivity - a[1].lastActivity)) {
    const directory = representative(directories.get(identity) ?? new Set);
    const memoryCount = memories ? memories.get(identity) ?? 0 : null;
    if (!memoryCount && (group.sessions === 0 || directory && !existsSync(directory)))
      continue;
    const name = cardName(identity, group, directory);
    const workspace = workspaces.get(identity);
    cards.push({
      identity,
      name: redactSecretText(name),
      path: redactSecretText(directory),
      harnesses: [...group.harnesses].sort(),
      sessions: group.sessions,
      memories: memoryCount,
      workspace: workspace ? redactSecretText(workspace) : null,
      lastActivity: group.lastActivity > 0 ? new Date(group.lastActivity).toISOString() : null,
      ...isHome(identity, directory) ? { home: true } : {}
    });
  }
  return { cards: cards.slice(0, MAX_CARDS), truncated: cards.length > MAX_CARDS };
};
var readProjects = async (paths, now = () => new Date) => {
  const { state, value } = await readBoth(paths, cardsFrom);
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value?.cards.some((card) => card.memories === null) ? "partial" : state,
    cards: value?.cards ?? [],
    truncated: value?.truncated ?? false
  };
};

// service/dashboard-config.ts
var MAX_FILE_BYTES = 256 * 1024;
var MAX_PROJECTS = 200;
var MAX_ROWS2 = 1000;
var MAX_VALUE = 2000;
var MAX_DEPTH = 12;
var GROUPS = [
  ["schedule", ["dreamer.tasks", "dreamer.disable", "dreamer.inject_docs"]],
  ["general", ["enabled", "allow_home_project", "language", "toast_duration_ms", "profile", "profiles", "transform_mode"]],
  ["context", [
    "cache_ttl",
    "output_reserve",
    "models",
    "execute_threshold_percentage",
    "execute_threshold_tokens",
    "protected_tokens",
    "protected_tags",
    "protected_tools",
    "keep_reasoning_tokens",
    "clear_reasoning_age",
    "smart_drops",
    "compaction"
  ]],
  ["history", ["history_budget_percentage", "historian_timeout_ms", "commit_cluster_trigger", "caveman_text_compression", "temporal_awareness"]],
  ["memory", ["memory", "mural", "embedding", "rerank", "shadow_embedding", "smart_notes"]],
  ["models", ["historian", "dreamer"]],
  ["prompt", ["prompt_surface", "system_prompt_injection"]]
];
var groupOf = (key) => GROUPS.find(([, prefixes]) => prefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}.`)))?.[0] ?? "advanced";
var isPlainObject2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isReference = (value) => typeof value === "string" && /^\{(env|file):[^{}]+\}$/.test(value);
var isAddress = (name) => /(^|_)(endpoint|url)$/i.test(name);
var address = (value) => {
  try {
    const url = new URL(value);
    if (url.origin === "null")
      return "<hidden>";
    return `${url.origin}${/^\/v1\/?$/.test(url.pathname) ? url.pathname : ""}`;
  } catch {
    return "<hidden>";
  }
};
var clean = (value, name, depth) => {
  if (depth > MAX_DEPTH)
    return "…";
  if (isReference(value))
    return value;
  if (isSecretKey(name))
    return "<hidden>";
  if (Array.isArray(value))
    return value.map((item) => clean(item, name, depth + 1));
  if (isPlainObject2(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [redactSecretText(key), clean(item, key, depth + 1)]));
  }
  if (typeof value !== "string")
    return value;
  return isAddress(name) ? address(value) : redactSecretText(value);
};
var format = (value) => {
  const text = typeof value === "string" && value ? value : JSON.stringify(value);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text;
};
var setRow = (names, value) => {
  const key = names.map((name) => redactSecretText(name)).join(".");
  const hidden = !isReference(value) && names.some(isSecretKey);
  return {
    key,
    group: groupOf(key),
    show: hidden ? "set" : "value",
    value: hidden ? null : format(clean(value, names.at(-1), 0)),
    about: null
  };
};
var collect = (node, names, open, found) => {
  for (const [name, value] of Object.entries(node)) {
    if (found.length > MAX_ROWS2)
      return;
    const here = [...names, name];
    if (!names.length && name === "$schema")
      continue;
    const key = !name.includes(".") && here.slice(0, -1).every((part) => !part.includes(".")) ? here.join(".") : null;
    const setting = key && Object.hasOwn(CONFIG_SETTINGS, key) ? CONFIG_SETTINGS[key] : null;
    const nested = isPlainObject2(value) && here.length < MAX_DEPTH && Object.keys(value).length > 0;
    if (nested && (setting?.open || open)) {
      collect(value, here, setting ? key : open, found);
    } else if (nested && key && CONFIG_GROUPS.has(key)) {
      collect(value, here, open, found);
    } else if (setting || open) {
      found.push({ anchor: setting ? key : open, row: setRow(here, value) });
    } else if (!(key && CONFIG_GROUPS.has(key) && isPlainObject2(value))) {
      const shown = here.map((part) => redactSecretText(part)).join(".");
      found.push({ anchor: null, row: { key: shown, group: groupOf(shown), show: "unknown", value: null, about: null } });
    }
  }
};
var rowsOf = (config, defaults) => {
  const found = [];
  const { dreamer } = config;
  collect(isPlainObject2(dreamer) && dreamer.enabled === false ? { ...config, dreamer: { ...dreamer, disable: true } } : config, [], null, found);
  const rows = [];
  for (const [key, setting] of Object.entries(CONFIG_SETTINGS)) {
    const about = setting.about ?? null;
    const own = found.filter((entry) => entry.anchor === key);
    rows.push(...own.map(({ row }) => ({ ...row, about: row.key === key ? about : null })));
    if (!defaults || own.length || found.some((entry) => entry.anchor?.startsWith(`${key}.`)))
      continue;
    const parent = key.endsWith(".default") ? key.slice(0, -".default".length) : "";
    if (CONFIG_SETTINGS[parent]?.open && rows.some((row) => row.key === parent))
      continue;
    rows.push("fallback" in setting ? { key, group: groupOf(key), show: "default", value: format(setting.fallback), about } : { key, group: groupOf(key), show: "unset", value: null, about });
  }
  rows.push(...found.filter((entry) => entry.anchor === null).map((entry) => entry.row));
  return { rows: rows.slice(0, MAX_ROWS2), truncated: found.length > MAX_ROWS2 || rows.length > MAX_ROWS2 };
};
var strictJson = (text) => {
  const parts = [];
  let comma = -1;
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    const pair = character === "/" ? text[index + 1] : undefined;
    if (character === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"')
        end += text[end] === "\\" ? 2 : 1;
      if (end >= text.length)
        return null;
      parts.push(text.slice(index, end + 1));
      comma = -1;
      index = end + 1;
    } else if (pair === "/") {
      const end = text.indexOf(`
`, index);
      parts.push(" ");
      index = end < 0 ? text.length : end;
    } else if (pair === "*") {
      const end = text.indexOf("*/", index + 2);
      if (end < 0)
        return null;
      parts.push(" ");
      index = end + 2;
    } else {
      if ((character === "}" || character === "]") && comma >= 0)
        parts[comma] = "";
      if (character === ",")
        comma = parts.length;
      else if (!/\s/.test(character))
        comma = -1;
      parts.push(character);
      index += 1;
    }
  }
  return parts.join("");
};
var parseJsonc = (text) => {
  const strict = strictJson(text.replace(/^\uFEFF/, ""));
  if (strict === null)
    return null;
  try {
    const value = JSON.parse(strict);
    return isPlainObject2(value) ? value : null;
  } catch {
    return null;
  }
};
var errorState = (error) => {
  const code = error.code;
  if (code === "ENOENT" || code === "ENOTDIR")
    return "absent";
  return code === "ELOOP" ? "refused" : "unreadable";
};
var loadFile = async (filePath, flags) => {
  let handle = null;
  try {
    handle = await fs3.open(filePath, constants.O_RDONLY | constants.O_NONBLOCK | flags);
    const info = await handle.stat();
    if (!info.isFile())
      return { state: "unreadable", config: null };
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_FILE_BYTES)
      return { state: "too_large", config: null };
    const config = parseJsonc(buffer.subarray(0, bytesRead).toString("utf8"));
    return { state: config ? "ready" : "cannot_parse", config };
  } catch (error) {
    return { state: errorState(error), config: null };
  } finally {
    await handle?.close().catch(() => {
      return;
    });
  }
};
var loadEitherName = async (jsonc, load) => {
  const first = await load(jsonc);
  if (first.state === "absent" && jsonc.endsWith(".jsonc")) {
    const json = jsonc.slice(0, -1);
    const second = await load(json);
    if (second.state !== "absent")
      return { ...second, path: json };
  }
  return { ...first, path: jsonc };
};
var view = ({ state, config, path: filePath }, defaults) => ({ state, path: redactSecretText(filePath), ...config ? rowsOf(config, defaults) : { rows: [], truncated: false } });
var loadProjectFile = (directory) => loadEitherName(path4.join(directory, ".cortexkit", "magic-context.jsonc"), async (file) => {
  try {
    await fs3.lstat(file);
    if (await fs3.realpath(file) !== path4.join(await fs3.realpath(directory), ".cortexkit", path4.basename(file)))
      return { state: "refused", config: null };
  } catch (error) {
    return { state: errorState(error), config: null };
  }
  return loadFile(file, constants.O_NOFOLLOW);
});
var projectDirectories = async (paths) => {
  const { value } = await readBoth(paths, (magicContext, openCode) => {
    const found = new Set;
    if (tableColumns(openCode, "project").has("worktree")) {
      for (const row of openCode.prepare("SELECT worktree FROM project").all())
        found.add(stringValue(row.worktree) ?? "");
    }
    const byIdentity = new Map;
    for (const session of readSessions(magicContext, openCode) ?? []) {
      if (session.identity && session.directory)
        byIdentity.set(session.identity, (byIdentity.get(session.identity) ?? new Set).add(session.directory));
    }
    for (const directories of byIdentity.values())
      found.add(representative(directories));
    return [...found];
  });
  if (!value)
    return null;
  const existing = await Promise.all(value.map(async (directory) => {
    if (!path4.isAbsolute(directory))
      return null;
    return await fs3.lstat(directory).then((info) => info.isDirectory() ? directory : null, () => null);
  }));
  return existing.filter((directory) => directory !== null);
};
var projectId = (directory) => createHash3("sha256").update(directory).digest("hex").slice(0, 16);
var envelope = (state, now) => ({ schemaVersion: 1, observedAt: now().toISOString(), state });
var readUserConfig = async (paths, now = () => new Date) => {
  const user = view(await loadEitherName(paths.magicContextUserConfig ?? "", (file) => loadFile(file, 0)), true);
  const directories = await projectDirectories(paths);
  const projects = [];
  for (const directory of directories ?? []) {
    const { state } = await loadProjectFile(directory);
    if (state === "absent")
      continue;
    projects.push({ id: projectId(directory), name: redactSecretText(path4.basename(directory) || directory), path: redactSecretText(directory), state });
  }
  projects.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  return {
    ...envelope(directories ? "ready" : "partial", now),
    user,
    projects: projects.slice(0, MAX_PROJECTS),
    projectCount: directories?.length ?? null,
    truncated: projects.length > MAX_PROJECTS
  };
};
var readProjectConfig = async (paths, id, now = () => new Date) => {
  const directories = await projectDirectories(paths);
  const directory = directories?.find((candidate) => projectId(candidate) === id);
  let file = { state: "absent", path: "", rows: [], truncated: false };
  if (directory) {
    file = view(await loadProjectFile(directory), false);
  }
  return { ...envelope(directories ? "ready" : "partial", now), project: id, file };
};

// service/dashboard-routes-config.ts
var configRoutes = {
  "/dashboard/config": { params: {}, read: (config) => readUserConfig(config.paths) },
  "/dashboard/config/project": {
    params: { id: (value) => /^[a-f0-9]{16}$/.test(value) },
    required: ["id"],
    read: (config, query) => readProjectConfig(config.paths, query.id)
  }
};

// service/dashboard-directives.ts
import { stat as stat3 } from "node:fs/promises";

// service/write-version.ts
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
var serviceToken = process.env.OPENCHAMBER_SERVICE_TOKEN;
var key = serviceToken ? createHmac("sha256", serviceToken).update("magic-context-version").digest() : randomBytes(32);
var entryVersion = (kind, columns) => {
  const of = (row) => createHmac("sha256", key).update(JSON.stringify([kind, ...columns.map((column) => row[column] ?? null)])).digest("base64url");
  return {
    of,
    matches: (row, sent) => {
      const expected = Buffer.from(of(row));
      const given = Buffer.from(sent);
      return given.length === expected.length && timingSafeEqual(given, expected);
    }
  };
};

// service/dashboard-directives.ts
var directiveVersion = entryVersion("directive", ["id", "content", "status"]);
var candidateVersion = entryVersion("candidate", ["id", "content", "session_id", "source_compartment_start", "source_compartment_end"]);
var MAX_ITEMS = 500;
var MAX_ENTRY_BYTES = 7500000;
var counted = (database, table) => tableColumns(database, table).size ? finiteNumber(database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count) : null;
var idList = (value) => {
  if (typeof value !== "string")
    return [];
  try {
    const decoded = JSON.parse(value);
    return Array.isArray(decoded) ? decoded.filter((id) => Number.isSafeInteger(id)).slice(0, 100) : [];
  } catch {
    return [];
  }
};
var newestRows = (database, table, columns, wanted) => {
  const fields = wanted.map((column) => columns.has(column) ? column : `NULL AS ${column}`).join(", ");
  return database.prepare(`SELECT ${fields} FROM ${table} ORDER BY created_at DESC LIMIT ${MAX_ITEMS}`).all();
};
var readDirectives = async (databasePath, now = () => new Date) => {
  let bytes = 0;
  let truncated = false;
  const fits = (entry) => {
    bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (bytes <= MAX_ENTRY_BYTES)
      return true;
    truncated = true;
    return false;
  };
  const { state, value } = await readFrom(databasePath, (database) => {
    const memoryColumns = tableColumns(database, "user_memories");
    if (!["id", "content", "status", "created_at"].every((column) => memoryColumns.has(column)))
      return null;
    const counts = new Map(database.prepare("SELECT status, COUNT(*) AS count FROM user_memories GROUP BY status").all().map((row) => [stringValue(row.status), finiteNumber(row.count) ?? 0]));
    const memories = newestRows(database, "user_memories", memoryColumns, ["id", "content", "status", "promoted_at", "source_candidate_ids", "created_at", "updated_at"]).map((row) => ({
      id: finiteNumber(row.id) ?? 0,
      content: redactSecretText(stringValue(row.content) ?? ""),
      status: stringValue(row.status) ?? "",
      promotedAt: timestamp(row.promoted_at),
      sourceCandidateIds: idList(row.source_candidate_ids),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      version: directiveVersion.of(row),
      editable: redactSecretText(stringValue(row.content) ?? "") === (stringValue(row.content) ?? "")
    })).filter(fits);
    const candidateColumns = tableColumns(database, "user_memory_candidates");
    let candidates = null;
    let candidateTotal = null;
    if (["id", "content", "created_at"].every((column) => candidateColumns.has(column))) {
      candidateTotal = counted(database, "user_memory_candidates");
      candidates = newestRows(database, "user_memory_candidates", candidateColumns, ["id", "content", "session_id", "source_compartment_start", "source_compartment_end", "created_at"]).map((row) => ({
        id: finiteNumber(row.id) ?? 0,
        content: redactSecretText(stringValue(row.content) ?? ""),
        sessionId: stringValue(row.session_id),
        compartmentStart: finiteNumber(row.source_compartment_start),
        compartmentEnd: finiteNumber(row.source_compartment_end),
        createdAt: timestamp(row.created_at),
        version: candidateVersion.of(row)
      })).filter(fits);
    }
    const active = counts.get("active") ?? 0;
    const dismissed = counts.get("dismissed") ?? 0;
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    truncated ||= total > MAX_ITEMS || (candidateTotal ?? 0) > MAX_ITEMS;
    return { active, dismissed, candidateTotal, memories, candidates };
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && value.candidates === null ? "partial" : state,
    ...value ?? { active: null, dismissed: null, candidateTotal: null, memories: [], candidates: null },
    truncated
  };
};
var fileSize = (filePath) => stat3(filePath).then((info) => info.size, () => null);
var readDashboardStatus = async (databasePath, now = () => new Date) => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const counts = {
      memories: counted(database, "memories"),
      compartments: counted(database, "compartments"),
      facts: counted(database, "session_facts"),
      notes: counted(database, "notes")
    };
    return Object.values(counts).every((count) => count === null) ? null : counts;
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && Object.values(value).includes(null) ? "partial" : state,
    databaseBytes: await fileSize(databasePath),
    counts: value ?? { memories: null, compartments: null, facts: null, notes: null }
  };
};

// service/dashboard-routes-directives.ts
var directivesRoutes = {
  "/dashboard/directives": { params: {}, read: (config) => readDirectives(config.paths.magicContextDatabase) }
};

// service/dashboard-dreamer.ts
import { constants as constants2 } from "node:fs";
import fs4 from "node:fs/promises";
import path6 from "node:path";

// service/dreamer-schedules.ts
var TASK_DEFAULTS = {
  "map-memories": "0 2 * * *",
  verify: "0 3 * * *",
  "verify-broad": "0 4 * * 0",
  curate: "0 4 * * 0",
  "compress-cues": "0 4 * * *",
  "classify-memories": "0 6 * * *",
  retrospective: "0 5 * * *",
  "maintain-docs": "",
  "evaluate-smart-notes": "0 3 * * *",
  "review-user-memories": "0 3 * * *",
  "promote-primers": "0 3 * * *",
  "refresh-primers": "0 3 * * *"
};
var DEFAULT_VERIFY_BROAD = TASK_DEFAULTS["verify-broad"];
var BROAD_PATH = ["dreamer", "tasks", "verify-broad", "schedule"];
var record = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
var schedule = (entry) => {
  const value = record(entry)?.schedule;
  return typeof value === "string" ? value : "";
};
var verifyBroadSchedule = (tasks) => {
  const all = record(tasks);
  if (!all)
    return DEFAULT_VERIFY_BROAD;
  if (Object.hasOwn(all, "verify-broad"))
    return schedule(all["verify-broad"]);
  return schedule(all.verify).trim() === "" ? "" : DEFAULT_VERIFY_BROAD;
};
var changesTask = (tasks, { path, ...change }) => {
  if (path[0] !== "dreamer" || path[1] !== "tasks")
    return false;
  return "value" in change || Object.hasOwn(record(record(tasks)?.[path[2]]) ?? {}, path[3]);
};
var withVerifyBroad = (tasks, changes) => {
  const ofTask = changes.filter((change) => changesTask(tasks, change));
  if (!ofTask.length || Object.hasOwn(record(tasks) ?? {}, "verify-broad") || ofTask.some((change) => change.path.join(".") === BROAD_PATH.join(".")))
    return changes;
  return [...changes, { path: BROAD_PATH, value: verifyBroadSchedule(tasks) }];
};
var effectiveSchedule = (tasks, task) => {
  if (task === "verify-broad")
    return verifyBroadSchedule(tasks);
  const all = record(tasks);
  return all && Object.hasOwn(all, task) ? schedule(all[task]) : TASK_DEFAULTS[task] ?? "";
};
var withSchedulePairs = (tasks, changes) => {
  const added = new Map;
  for (const change of changes) {
    const [, , task, field] = change.path;
    if (!task || field === "schedule" || !changesTask(tasks, change))
      continue;
    if (typeof record(record(tasks)?.[task])?.schedule === "string" || changes.some((other) => other.path.join(".") === `dreamer.tasks.${task}.schedule`))
      continue;
    added.set(task, { path: ["dreamer", "tasks", task, "schedule"], value: effectiveSchedule(tasks, task) });
  }
  return [...changes, ...added.values()];
};
var OLD_KEYS = ["schedule", "user_memories", "pin_key_files", "task_timeout_minutes", "max_runtime_minutes"];
var OLD_TASKS = ["maintain-memory", "consolidate", "archive-stale", "improve"];
var oldDreamerKeys = (config) => {
  const dreamer = record(record(config)?.dreamer);
  const experimental = record(record(config)?.experimental);
  if (experimental && ["user_memories", "pin_key_files"].some((key) => Object.hasOwn(experimental, key)))
    return true;
  if (!dreamer)
    return false;
  if (OLD_KEYS.some((key) => Object.hasOwn(dreamer, key)) || Array.isArray(dreamer.tasks))
    return true;
  return OLD_TASKS.some((task) => Object.hasOwn(record(dreamer.tasks) ?? {}, task));
};
var oldKeysChangedByUserTasks = (config) => oldDreamerKeys(config) && !Object.hasOwn(record(record(config)?.dreamer) ?? {}, "tasks");
var combinedConfig = (base, over) => {
  const [below, above] = [record(base), record(over)];
  if (over === undefined)
    return base;
  if (!below || !above)
    return over;
  const own = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;
  return Object.fromEntries([...new Set([...Object.keys(below), ...Object.keys(above)])].map((key) => [key, combinedConfig(own(below, key), own(above, key))]));
};

// service/dashboard-memories.ts
import { createHash as createHash4 } from "node:crypto";
import path5 from "node:path";
var memoryVersion = entryVersion("memory", ["id", "project_path", "category", "content", "status", "expires_at"]);
var memoryTextVersion = entryVersion("memory-text", ["id", "project_path", "content"]);
var PAGE_SIZE = 200;
var MAX_PROJECTS2 = 500;
var MAX_ENTRY_BYTES2 = 7500000;
var MAX_MURAL_BYTES = 4 * 1024 * 1024;
var PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
var safeText = (value) => {
  const text = stringValue(value);
  return text === null ? null : redactSecretText(text);
};
var identityOf = (stored) => /^(git|dir):/.test(stored) ? stored : `dir:${createHash4("md5").update(path5.resolve(stored)).digest("hex").slice(0, 12)}`;
var compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var placeholders = (values) => values.map(() => "?").join(", ");
var answerBudget = () => {
  let bytes = 0;
  const budget = {
    truncated: false,
    fits: (entry) => {
      bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (bytes <= MAX_ENTRY_BYTES2)
        return true;
      budget.truncated = true;
      return false;
    }
  };
  return budget;
};
var isProjectId = (value) => /^(?:git:[0-9a-f]{7,64}|dir:[0-9a-f]{12})$/.test(value);
var isRowId = (value) => /^[1-9]\d{0,14}$/.test(value);
var storedPaths = (database, table, identity) => database.prepare(`SELECT DISTINCT project_path FROM ${table}`).all().map((row) => stringValue(row.project_path)).filter((stored) => stored !== null && identityOf(stored) === identity);
var workspacesReady = (database) => {
  if (!hasColumns(tableColumns(database, "schema_migrations"), "version") || !hasColumns(tableColumns(database, "workspaces"), "id", "name", "created_at", "updated_at", "share_categories") || !hasColumns(tableColumns(database, "workspace_members"), "workspace_id", "project_path", "display_name", "display_path", "added_at"))
    return false;
  const row = database.prepare("SELECT MAX(version) AS version FROM schema_migrations WHERE version < 10000").get();
  return (finiteNumber(row?.version) ?? 0) >= 35;
};
var readProjectIndex = (magicContext, openCode, sessions = readSessions(magicContext, openCode)) => {
  if (!sessions)
    return null;
  const identityByDirectory = new Map;
  const found = new Map;
  for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!session.identity || !session.directory)
      continue;
    if (!identityByDirectory.has(session.directory))
      identityByDirectory.set(session.directory, session.identity);
    found.set(session.identity, (found.get(session.identity) ?? new Set).add(session.directory));
  }
  const named = new Map;
  if (hasColumns(tableColumns(openCode, "project"), "id", "name", "worktree")) {
    for (const row of openCode.prepare("SELECT name, worktree FROM project ORDER BY id").all()) {
      const worktree = stringValue(row.worktree) ?? "";
      const identity = identityByDirectory.get(worktree);
      if (identity)
        named.set(identity, { name: stringValue(row.name) || named.get(identity)?.name || "", path: worktree });
    }
  }
  for (const project of named.values())
    project.name ||= path5.basename(project.path) || project.path;
  return { projects: named, directories: new Map([...found].map(([identity, directories]) => [identity, representative(directories)])) };
};
var shortIdentity = (identity) => identity.replace(/^(git|dir):(.{0,10}).*/, "$1:$2…");
var statusCondition = (status = "live") => {
  if (status === "any")
    return null;
  return status === "live" ? { sql: "status != 'archived'", values: [] } : { sql: "status = ?", values: [status] };
};
var exactSearchId = (search) => {
  const digits = /^#?(\d{1,15})$/.exec(search)?.[1];
  return digits === undefined ? null : Number(digits);
};
var pageOf = (rows, offset) => ({ rows: rows.slice(offset, offset + PAGE_SIZE), hasMore: rows.length > offset + PAGE_SIZE });
var where = ({ clauses }) => clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
var scopeCondition = (database, { project, workspace }) => {
  let paths = null;
  if (workspace !== undefined) {
    if (!workspacesReady(database))
      return null;
    paths = database.prepare("SELECT project_path FROM workspace_members WHERE workspace_id = ?").all(workspace).flatMap((row) => storedPaths(database, "memories", identityOf(stringValue(row.project_path) ?? "")));
  } else if (project !== undefined) {
    paths = storedPaths(database, "memories", project);
  }
  if (paths === null)
    return { clauses: [], values: [] };
  return paths.length ? { clauses: [`project_path IN (${placeholders(paths)})`], values: paths } : { clauses: ["0 = 1"], values: [] };
};
var filtered = (database, scope, status) => {
  const condition = scopeCondition(database, scope);
  const wanted = statusCondition(status);
  if (condition && wanted) {
    condition.clauses.push(wanted.sql);
    condition.values.push(...wanted.values);
  }
  return condition;
};
var REQUIRED = ["id", "project_path", "category", "content", "status", "updated_at"];
var OPTIONAL = [
  "source_type",
  "seen_count",
  "retrieval_count",
  "first_seen_at",
  "created_at",
  "last_seen_at",
  "merged_from",
  "importance",
  "scope",
  "shareable"
];
var asciiLower = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
var SEARCH_BATCH = 50;
var searchTexts = async (database) => {
  const rows = database.prepare("SELECT id, content, category FROM memories").all();
  const texts = [];
  for (const [index, row] of rows.entries()) {
    if (index % SEARCH_BATCH === 0)
      await eventLoopTurn();
    texts.push({ id: finiteNumber(row.id) ?? 0, content: safeText(row.content) ?? "", category: safeText(row.category) ?? "" });
  }
  return texts;
};
var rankedIds = async (database, texts, search) => {
  const sqlite = await loadSqlite();
  if (!sqlite)
    return [];
  const sql = stringValue(database.prepare("SELECT sql FROM sqlite_master WHERE name = 'memories_fts'").get()?.sql);
  if (!sql)
    return [];
  const tokenizer = /tokenize\s*=\s*'([A-Za-z0-9_ ]+)'/.exec(sql)?.[1] ?? "unicode61";
  const index = new sqlite.DatabaseSync(":memory:");
  try {
    index.exec(`CREATE VIRTUAL TABLE search USING fts5(content, category, tokenize='${tokenizer}')`);
    const insert = index.prepare("INSERT INTO search (rowid, content, category) VALUES (?, ?, ?)");
    index.exec("BEGIN");
    for (const [position, text] of texts.entries()) {
      if (position % SEARCH_BATCH === 0)
        await eventLoopTurn();
      insert.run(text.id, text.content, text.category);
    }
    index.exec("COMMIT");
    await eventLoopTurn();
    const words = search.split(/\s+/).filter(Boolean).map((word) => `"${word.replaceAll('"', '""')}"`).join(" ");
    return index.prepare("SELECT rowid AS id FROM search WHERE search MATCH ? ORDER BY rank").all(words).map((row) => finiteNumber(row.id) ?? 0);
  } catch {
    return [];
  } finally {
    index.close();
  }
};
var LIST_ORDER = "ORDER BY updated_at DESC";
var textIds = async (database, condition, search) => {
  const ordered = database.prepare(`SELECT id FROM memories ${where(condition)} ${LIST_ORDER}`).all(...condition.values).map((row) => finiteNumber(row.id) ?? 0);
  const texts = await searchTexts(database);
  if (Buffer.byteLength(search) >= 3) {
    const allowed = new Set(ordered);
    const ranked = (await rankedIds(database, texts, search)).filter((id) => allowed.has(id));
    if (ranked.length)
      return ranked;
  }
  const needle = asciiLower(search);
  const matching = new Set(texts.filter((text) => [text.content, text.category].some((field) => asciiLower(field).includes(needle))).map((text) => text.id));
  return ordered.filter((id) => matching.has(id));
};
var searchIds = async (database, condition, search) => {
  const matched = await textIds(database, condition, search);
  const exact = exactSearchId(search);
  if (exact === null)
    return matched;
  const allowed = database.prepare(`SELECT 1 FROM memories ${where({ ...condition, clauses: [...condition.clauses, "id = ?"] })}`).get(...condition.values, exact);
  return allowed ? [exact, ...matched.filter((id) => id !== exact)] : matched;
};
var idList2 = (value) => {
  if (typeof value !== "string")
    return [];
  try {
    const decoded = JSON.parse(value);
    return Array.isArray(decoded) ? decoded.filter((id) => Number.isSafeInteger(id)).slice(0, 100) : [];
  } catch {
    return [];
  }
};
var memoryPage = async (database, query) => {
  const columns = tableColumns(database, "memories");
  if (!hasColumns(columns, ...REQUIRED))
    return null;
  const condition = filtered(database, query, query.status);
  if (!condition)
    return null;
  if (query.category) {
    condition.clauses.push("category = ?");
    condition.values.push(query.category);
  }
  const embeddings = hasColumns(tableColumns(database, "memory_embeddings"), "memory_id");
  const fields = [
    ...REQUIRED,
    ...[...OPTIONAL, "expires_at", "superseded_by_memory_id"].map((column) => columns.has(column) ? column : `NULL AS ${column}`),
    `${embeddings ? "EXISTS (SELECT 1 FROM memory_embeddings e WHERE e.memory_id = memories.id)" : "NULL"} AS has_embedding`
  ].join(", ");
  const offset = query.offset ?? 0;
  const search = query.search?.trim() ?? "";
  let rows;
  let hasMore;
  if (search) {
    const page = pageOf(await searchIds(database, condition, search), offset);
    hasMore = page.hasMore;
    const byId = new Map(page.rows.length ? database.prepare(`SELECT ${fields} FROM memories WHERE id IN (${placeholders(page.rows)})`).all(...page.rows).map((row) => [finiteNumber(row.id) ?? 0, row]) : []);
    rows = page.rows.map((id) => byId.get(id)).filter((row) => row !== undefined);
  } else {
    const found = database.prepare(`SELECT ${fields} FROM memories ${where(condition)} ${LIST_ORDER} LIMIT ? OFFSET ?`).all(...condition.values, PAGE_SIZE + 1, offset);
    hasMore = found.length > PAGE_SIZE;
    rows = found.slice(0, PAGE_SIZE);
  }
  const members = query.workspace === undefined ? new Map : new Map(database.prepare("SELECT project_path, display_name FROM workspace_members WHERE workspace_id = ?").all(query.workspace).map((row) => [identityOf(stringValue(row.project_path) ?? ""), safeText(row.display_name) ?? ""]));
  const budget = answerBudget();
  const memories = rows.map((row) => {
    const project = identityOf(stringValue(row.project_path) ?? "");
    const shareable = finiteNumber(row.shareable);
    const embedded = finiteNumber(row.has_embedding);
    return {
      id: finiteNumber(row.id) ?? 0,
      project: redactSecretText(project),
      category: safeText(row.category) ?? "",
      content: safeText(row.content) ?? "",
      status: safeText(row.status) ?? "",
      sourceType: safeText(row.source_type),
      seenCount: finiteNumber(row.seen_count),
      retrievalCount: finiteNumber(row.retrieval_count),
      firstSeenAt: timestamp(row.first_seen_at),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      lastSeenAt: timestamp(row.last_seen_at),
      mergedFrom: idList2(row.merged_from),
      importance: finiteNumber(row.importance),
      scope: safeText(row.scope),
      shareable: shareable === null ? null : shareable !== 0,
      hasEmbedding: embedded === null ? null : embedded !== 0,
      sourceName: members.get(project) ?? null,
      version: memoryVersion.of(row),
      textVersion: memoryTextVersion.of(row),
      supersededBy: finiteNumber(row.superseded_by_memory_id),
      textHidden: redactSecretText(stringValue(row.content) ?? "") !== (stringValue(row.content) ?? "")
    };
  }).filter(budget.fits);
  return { memories, hasMore, truncated: budget.truncated, complete: embeddings && OPTIONAL.every((column) => columns.has(column)) };
};
var readAsync = async (databasePath, read) => {
  const opened = await openReadOnly(databasePath);
  if (opened.state !== "ready")
    return { state: opened.state, value: null };
  try {
    const value = await read(opened.database);
    return { state: value === null ? "unsupported" : "ready", value };
  } catch {
    return { state: "error", value: null };
  } finally {
    opened.database.close();
  }
};
var envelope2 = (state, now) => ({ schemaVersion: 1, observedAt: now().toISOString(), state });
var readMemories = async (databasePath, query = {}, now = () => new Date) => {
  const { state, value } = await readAsync(databasePath, (database) => memoryPage(database, query));
  return {
    ...envelope2(value && !value.complete ? "partial" : state, now),
    memories: value?.memories ?? null,
    offset: query.offset ?? 0,
    hasMore: value?.hasMore ?? false,
    truncated: value?.truncated ?? false
  };
};
var categoryCounts = async (database, scope) => {
  const condition = filtered(database, scope, scope.status);
  const search = scope.search?.trim() ?? "";
  const matched = search ? await searchIds(database, condition, search) : null;
  const rows = matched === null ? database.prepare(`SELECT category, COUNT(*) AS count FROM memories ${where(condition)} GROUP BY category`).all(...condition.values) : matched.length ? database.prepare(`SELECT category, COUNT(*) AS count FROM memories WHERE id IN (${placeholders(matched)}) GROUP BY category`).all(...matched) : [];
  return rows.map((row) => ({ category: safeText(row.category) ?? "", count: finiteNumber(row.count) ?? 0 })).sort((a, b) => b.count - a.count || compareText(a.category, b.category));
};
var readMemoryStats = async (databasePath, scope = {}, now = () => new Date) => {
  const { state, value } = await readAsync(databasePath, async (database) => {
    if (!hasColumns(tableColumns(database, "memories"), "id", "project_path", "category", "content", "status", "updated_at"))
      return null;
    const condition = scopeCondition(database, scope);
    if (!condition)
      return null;
    const statuses = new Map(database.prepare(`SELECT status, COUNT(*) AS count FROM memories ${where(condition)} GROUP BY status`).all(...condition.values).map((row) => [stringValue(row.status), finiteNumber(row.count) ?? 0]));
    const withEmbeddings = hasColumns(tableColumns(database, "memory_embeddings"), "memory_id") ? finiteNumber(database.prepare(`SELECT COUNT(DISTINCT memory_id) AS count FROM memory_embeddings
          ${condition.clauses.length ? `WHERE memory_id IN (SELECT id FROM memories ${where(condition)})` : ""}`).get(...condition.values)?.count) : null;
    return {
      total: [...statuses.values()].reduce((sum, count) => sum + count, 0),
      active: statuses.get("active") ?? 0,
      permanent: statuses.get("permanent") ?? 0,
      archived: statuses.get("archived") ?? 0,
      withEmbeddings,
      categories: await categoryCounts(database, scope)
    };
  });
  return { ...envelope2(value && value.withEmbeddings === null ? "partial" : state, now), stats: value };
};
var readMemoryProjects = async (paths, now = () => new Date) => {
  const { state, value } = await readBoth(paths, (magicContext, openCode) => {
    if (!hasColumns(tableColumns(magicContext, "memories"), "project_path", "status"))
      return null;
    const index = readProjectIndex(magicContext, openCode);
    if (!index)
      return null;
    const picker = new Set(magicContext.prepare("SELECT DISTINCT project_path FROM memories WHERE status = 'active'").all().map((row) => identityOf(stringValue(row.project_path) ?? "")));
    const members = workspacesReady(magicContext) ? magicContext.prepare("SELECT project_path, display_name, display_path FROM workspace_members").all() : [];
    const projects = new Map([...index.projects].map(([identity, project]) => [identity, { identity, ...project }]));
    for (const row of members) {
      const identity = stringValue(row.project_path) ?? "";
      picker.add(identity);
      const directory = stringValue(row.display_path) ?? "";
      if (!projects.has(identity))
        projects.set(identity, { identity, name: stringValue(row.display_name) || path5.basename(directory) || directory, path: directory });
    }
    const listed = [...picker].map((identity) => projects.get(identity) ?? { identity, name: shortIdentity(identity), path: "" }).sort((a, b) => compareText(a.name, b.name) || compareText(a.identity, b.identity)).map((project) => ({ identity: redactSecretText(project.identity), name: redactSecretText(project.name), path: redactSecretText(project.path) }));
    const budget = answerBudget();
    const shown = listed.slice(0, MAX_PROJECTS2).filter(budget.fits);
    return { projects: shown, truncated: budget.truncated || listed.length > MAX_PROJECTS2 };
  });
  return { ...envelope2(state, now), projects: value?.projects ?? null, truncated: value?.truncated ?? false };
};
var withheld = (database, image, memoryIds, renderedAt) => {
  if (!PNG_SIGNATURE.equals(image.subarray(0, PNG_SIGNATURE.length)))
    return "not_png";
  let ids;
  try {
    ids = JSON.parse(String(memoryIds));
  } catch {
    return "unchecked";
  }
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isSafeInteger(id)))
    return "unchecked";
  if (renderedAt === null || !hasColumns(tableColumns(database, "memories"), "id", "content", "mural_cue", "mural_cue_hash", "mural_cue_at"))
    return "unchecked";
  const read = database.prepare("SELECT content, mural_cue, mural_cue_hash, mural_cue_at FROM memories WHERE id = ?");
  for (const id of new Set(ids)) {
    const row = read.get(id);
    const content = stringValue(row?.content);
    const cue = stringValue(row?.mural_cue);
    if (content === null)
      return "unchecked";
    if (redactSecretText(content) !== content || cue !== null && redactSecretText(cue) !== cue)
      return "hidden_secret";
    const cuedAt = finiteNumber(row?.mural_cue_at);
    if (!cue || cuedAt === null || cuedAt > renderedAt || stringValue(row?.mural_cue_hash) !== createHash4("sha256").update(content).digest("hex"))
      return "unchecked";
  }
  return null;
};
var readMural = async (databasePath, project, now = () => new Date) => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const columns = tableColumns(database, "mural_manifest");
    if (!hasColumns(columns, "project_path", "image", "rendered_at", "width", "height"))
      return null;
    const optional = (name) => columns.has(name) ? name : `NULL AS ${name}`;
    const row = database.prepare(`SELECT rendered_at, width, height, ${optional("token_estimate")}, ${optional("memory_ids_json")},
        typeof(image) AS kind, length(image) AS bytes FROM mural_manifest WHERE project_path = ?`).get(project);
    if (!row)
      return { mural: null };
    const byteLength = finiteNumber(row.bytes) ?? 0;
    let reason = stringValue(row.kind) !== "blob" ? "not_png" : byteLength > MAX_MURAL_BYTES ? "too_large" : null;
    let png = null;
    if (!reason) {
      const image = database.prepare("SELECT image FROM mural_manifest WHERE project_path = ?").get(project)?.image;
      reason = withheld(database, image, row.memory_ids_json, finiteNumber(row.rendered_at));
      if (!reason)
        png = Buffer.from(image).toString("base64");
    }
    return {
      mural: {
        renderedAt: timestamp(row.rendered_at),
        tokenEstimate: finiteNumber(row.token_estimate) ?? 1521,
        width: finiteNumber(row.width),
        height: finiteNumber(row.height),
        byteLength,
        png,
        withheld: reason
      }
    };
  });
  return { ...envelope2(state, now), mural: value?.mural ?? null };
};
var scopeParams = { project: isProjectId, workspace: isRowId };
var listParams = {
  status: (value) => ["live", "any", "active", "permanent", "archived"].includes(value),
  search: (value) => value.length <= 200
};
var scopeOf = (query) => ({
  project: query.project,
  workspace: query.workspace === undefined ? undefined : Number(query.workspace)
});
var memoryRoutes = {
  "/dashboard/memories": {
    params: {
      ...scopeParams,
      status: listParams.status,
      category: (value) => /^[A-Z][A-Z0-9_]{0,63}$/.test(value),
      search: listParams.search,
      offset: (value) => /^\d{1,7}$/.test(value)
    },
    read: (config, query) => readMemories(config.paths.magicContextDatabase, {
      ...scopeOf(query),
      status: query.status,
      category: query.category,
      search: query.search,
      offset: Number(query.offset ?? 0)
    })
  },
  "/dashboard/memories/stats": {
    params: { ...scopeParams, ...listParams },
    read: (config, query) => readMemoryStats(config.paths.magicContextDatabase, { ...scopeOf(query), status: query.status, search: query.search })
  },
  "/dashboard/memories/projects": {
    params: {},
    read: (config) => readMemoryProjects(config.paths)
  },
  "/dashboard/memories/mural": {
    params: { project: isProjectId },
    required: ["project"],
    read: (config, query) => readMural(config.paths.magicContextDatabase, query.project)
  }
};

// service/dashboard-dreamer.ts
var MAX_RUNS = 50;
var MAX_PROJECTS3 = 200;
var MAX_TASKS_PER_RUN = 100;
var MAX_CHANGES = 500;
var CHANGE_ROWS = MAX_CHANGES * 3;
var MAX_TEXT = 4000;
var MAX_CONFIG_BYTES2 = 256 * 1024;
var visibleTasks = (userConfig) => {
  const off = isObject2(userConfig.smart_notes) && userConfig.smart_notes.enabled === false;
  return Object.keys(TASK_DEFAULTS).filter((task) => !off || task !== "evaluate-smart-notes");
};
var envelope3 = (state, now) => ({ schemaVersion: 1, observedAt: now().toISOString(), state });
var isObject2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var failed = (error) => {
  const code = error.code;
  return { state: code === "ENOENT" || code === "ENOTDIR" ? "absent" : code === "ELOOP" ? "refused" : "unreadable", config: {} };
};
var loadOne = async (filePath, flags = 0) => {
  let handle = null;
  try {
    handle = await fs4.open(filePath, constants2.O_RDONLY | constants2.O_NONBLOCK | flags);
    if (!(await handle.stat()).isFile())
      return { state: "unreadable", config: {} };
    const buffer = Buffer.alloc(MAX_CONFIG_BYTES2 + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_CONFIG_BYTES2)
      return { state: "too_large", config: {} };
    const config = parseJsonc(buffer.subarray(0, bytesRead).toString("utf8"));
    return config ? { state: "ready", config } : { state: "cannot_parse", config: {} };
  } catch (error) {
    return failed(error);
  } finally {
    await handle?.close().catch(() => {
      return;
    });
  }
};
var loadEitherName2 = async (jsonc, load) => {
  const first = await load(jsonc);
  return first.state === "absent" && jsonc.endsWith(".jsonc") ? load(jsonc.slice(0, -1)) : first;
};
var loadProjectFile2 = (directory) => loadEitherName2(path6.join(directory, ".cortexkit", "magic-context.jsonc"), async (file) => {
  try {
    await fs4.lstat(file);
    if (await fs4.realpath(file) !== path6.join(await fs4.realpath(directory), ".cortexkit", path6.basename(file)))
      return { state: "refused", config: {} };
  } catch (error) {
    return failed(error);
  }
  return loadOne(file, constants2.O_NOFOLLOW);
});
var known = ({ state }) => state === "ready" || state === "absent";
var dreamerBlock = (config) => isObject2(config.dreamer) ? config.dreamer : {};
var schedules = (config) => {
  const tasks = dreamerBlock(config).tasks;
  return new Map(Object.entries(isObject2(tasks) ? tasks : {}).flatMap(([name, value]) => isObject2(value) && typeof value.schedule === "string" ? [[name, value.schedule]] : []));
};
var projectIndex = async (paths) => (await readBoth(paths, readProjectIndex)).value;
var directoryName = (directory) => path6.basename(directory) || directory;
var readLease = (database) => {
  if (!hasColumns(tableColumns(database, "dream_state"), "key", "value"))
    return null;
  const values = new Map(database.prepare("SELECT key, value FROM dream_state WHERE key IN ('dreaming_lease_holder', 'last_dream_at')").all().map((row) => [stringValue(row.key), stringValue(row.value)]));
  const holder = values.get("dreaming_lease_holder");
  const lastRun = Number(values.get("last_dream_at"));
  return { holder: holder ? redactSecretText(holder) : null, lastRunAt: lastRun > 1000000000000 ? timestamp(lastRun) : null };
};
var readTaskStates = (database) => {
  if (!hasColumns(tableColumns(database, "task_schedule_state"), "project_path", "task", "schedule", "last_run_at", "next_due_at", "last_status", "last_error", "retry_count"))
    return null;
  const states = new Map;
  const rows = database.prepare(`SELECT project_path, task, schedule, last_run_at, next_due_at, last_status, last_error, retry_count
    FROM task_schedule_state`).all();
  for (const row of rows) {
    const stored = stringValue(row.project_path);
    if (!stored)
      continue;
    const identity = identityOf(stored);
    states.set(identity, (states.get(identity) ?? new Map).set(stringValue(row.task) ?? "", row));
  }
  return states;
};
var readDreamer = async (paths, query = {}, now = () => new Date) => {
  const { state, value } = await readFrom(paths.magicContextDatabase, (database) => {
    const lease = readLease(database);
    const states = readTaskStates(database);
    return lease || states ? { lease, states } : null;
  });
  const user = paths.magicContextUserConfig ? await loadEitherName2(paths.magicContextUserConfig, (file) => loadOne(file)) : { state: "absent", config: {} };
  if (!value?.states) {
    return { ...envelope3(value ? "partial" : state, now), lease: value?.lease ?? null, userConfig: user.state, projects: null, truncated: false };
  }
  const index = await projectIndex(paths);
  let complete = value.lease !== null && index !== null && known(user);
  const wanted = [...value.states].filter(([identity]) => !query.project || identity === query.project);
  const projects = [];
  for (const [identity, states] of wanted.slice(0, MAX_PROJECTS3)) {
    const named = index?.projects.get(identity);
    const candidate = named?.path || index?.directories.get(identity);
    const directory = candidate && await fs4.stat(candidate).then((info) => info.isDirectory(), () => false) ? candidate : null;
    const project = !index ? { state: "unreadable", config: {} } : directory ? await loadProjectFile2(directory) : { state: "absent", config: {} };
    complete &&= known(project);
    const own = schedules(project.config);
    const both = dreamerBlock(combinedConfig(user.config, project.config)).tasks;
    const tasks = visibleTasks(user.config).map((task) => {
      const row = states.get(task);
      const schedule = !known(project) ? null : known(user) ? effectiveSchedule(both, task) : own.get(task) ?? null;
      return {
        task,
        schedule: schedule === null ? null : redactSecretText(schedule),
        lastRunAt: timestamp(row?.last_run_at),
        nextDueAt: row && schedule !== null && stringValue(row.schedule) === schedule ? timestamp(row.next_due_at) : null,
        lastStatus: safeText(row?.last_status),
        lastError: safeText(row?.last_error)?.slice(0, MAX_TEXT) ?? null,
        retryCount: finiteNumber(row?.retry_count) ?? 0
      };
    });
    projects.push({
      identity: redactSecretText(identity),
      name: redactSecretText(named?.name ?? (directory ? directoryName(directory) : identity.startsWith("git:") ? shortIdentity(identity) : identity)),
      configState: project.state,
      hasProjectConfig: Object.keys(dreamerBlock(project.config)).length > 0,
      tasks
    });
  }
  projects.sort((a, b) => a.name.localeCompare(b.name));
  const budget = answerBudget();
  const shown = projects.filter(budget.fits);
  return {
    ...envelope3(complete ? "ready" : "partial", now),
    lease: value.lease,
    userConfig: user.state,
    projects: shown,
    truncated: budget.truncated || wanted.length > MAX_PROJECTS3
  };
};
var RUN_COLUMNS = [
  "id",
  "project_path",
  "started_at",
  "finished_at",
  "holder_id",
  "tasks_json",
  "tasks_succeeded",
  "tasks_failed",
  "smart_notes_surfaced",
  "smart_notes_pending"
];
var decoded = (value) => {
  const text = stringValue(value);
  if (text === null)
    return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
var amount = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
var note = (value) => typeof value === "string" && value ? redactSecretText(value).slice(0, MAX_TEXT) : null;
var taskOf = (value) => {
  const failure = isObject2(value.failure) ? value.failure : null;
  const backlog = isObject2(value.backlog) ? value.backlog : null;
  return {
    name: note(value.name) ?? "",
    durationMs: amount(value.durationMs),
    resultChars: amount(value.resultChars),
    status: note(value.status),
    skipReason: note(value.skipReason),
    error: note(value.error),
    progress: note(value.progress),
    failure: failure && {
      failureClass: note(failure.failure_class),
      modelAttempted: note(failure.model_attempted),
      providerError: note(failure.provider_error),
      timeoutMs: amount(failure.timeout_ms),
      refusalReason: note(failure.refusal_reason)
    },
    backlog: backlog && {
      pendingAtStart: amount(backlog.pendingAtStart),
      totalAtStart: amount(backlog.totalAtStart),
      pendingAtEnd: amount(backlog.pendingAtEnd),
      totalAtEnd: amount(backlog.totalAtEnd),
      processed: amount(backlog.processed)
    },
    tokens: null
  };
};
var tokenReader = (database) => {
  if (!hasColumns(tableColumns(database, "subagent_invocations"), "session_id", "subagent", "task", "started_at", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"))
    return null;
  const sql = (session) => `SELECT task, COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(output_tokens), 0) AS output,
      COALESCE(SUM(cache_read_tokens), 0) AS read, COALESCE(SUM(cache_write_tokens), 0) AS write,
      COALESCE(SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens), 0) AS total
    FROM subagent_invocations WHERE subagent = 'dreamer' ${session} AND started_at >= ? AND started_at <= ? GROUP BY task`;
  const bySession = database.prepare(sql("AND session_id = ?"));
  const byTime = database.prepare(sql(""));
  return (session, from, to) => new Map((session === null ? byTime.all(from, to) : bySession.all(session, from, to)).map((row) => [safeText(row.task) ?? "", {
    total: finiteNumber(row.total) ?? 0,
    input: finiteNumber(row.input) ?? 0,
    output: finiteNumber(row.output) ?? 0,
    cacheRead: finiteNumber(row.read) ?? 0,
    cacheWrite: finiteNumber(row.write) ?? 0
  }]));
};
var readDreamRuns = async (paths, query = {}, now = () => new Date) => {
  const index = await projectIndex(paths);
  const { state, value } = await readFrom(paths.magicContextDatabase, (database) => {
    const columns = tableColumns(database, "dream_runs");
    if (!hasColumns(columns, ...RUN_COLUMNS))
      return null;
    const stored = query.project ? storedPaths(database, "dream_runs", query.project) : null;
    const optional = ["memory_changes_json", "parent_session_id"].map((name) => columns.has(name) ? name : `NULL AS ${name}`);
    const rows = stored?.length === 0 ? [] : database.prepare(`SELECT ${[...RUN_COLUMNS, ...optional].join(", ")} FROM dream_runs
      ${stored ? `WHERE project_path IN (${placeholders(stored)})` : ""} ORDER BY finished_at DESC, id DESC LIMIT ${MAX_RUNS}`).all(...stored ?? []);
    const tokens = tokenReader(database);
    const budget = answerBudget();
    let complete = tokens !== null && index !== null;
    const runs = rows.map((row) => {
      const identity = identityOf(stringValue(row.project_path) ?? "");
      const started = finiteNumber(row.started_at);
      const finished = finiteNumber(row.finished_at);
      const list = decoded(row.tasks_json);
      const tasks = Array.isArray(list) && list.every(isObject2) ? list.slice(0, MAX_TASKS_PER_RUN).map(taskOf) : null;
      complete &&= tasks !== null;
      if (tasks && tokens && started !== null && finished !== null) {
        const spent = tokens(stringValue(row.parent_session_id), started, finished);
        for (const task of tasks)
          task.tokens = spent.get(task.name) ?? null;
      }
      const changes = decoded(row.memory_changes_json);
      return {
        id: finiteNumber(row.id) ?? 0,
        identity: redactSecretText(identity),
        projectName: redactSecretText(index?.projects.get(identity)?.name ?? (identity.startsWith("git:") ? `${identity.slice(0, 14)}…` : identity)),
        startedAt: timestamp(row.started_at),
        finishedAt: timestamp(row.finished_at),
        durationMs: started !== null && finished !== null ? finished - started : null,
        holderId: safeText(row.holder_id),
        tasksSucceeded: finiteNumber(row.tasks_succeeded),
        tasksFailed: finiteNumber(row.tasks_failed),
        smartNotesSurfaced: finiteNumber(row.smart_notes_surfaced),
        smartNotesPending: finiteNumber(row.smart_notes_pending),
        memoryChanges: isObject2(changes) ? {
          written: amount(changes.written),
          deleted: amount(changes.deleted),
          archived: amount(changes.archived),
          merged: amount(changes.merged)
        } : null,
        tasks
      };
    }).filter(budget.fits);
    return { runs, truncated: budget.truncated, complete };
  });
  return {
    ...envelope3(value && !value.complete ? "partial" : state, now),
    runs: value?.runs ?? null,
    truncated: value?.truncated ?? false
  };
};
var changeOf = (row) => ({
  id: finiteNumber(row.id) ?? 0,
  category: safeText(row.category) ?? "",
  content: safeText(row.content) ?? "",
  status: safeText(row.status) ?? ""
});
var recorded = (database, changes) => {
  const read = database.prepare("SELECT id, category, content, status FROM memories WHERE id = ?");
  let cut = false;
  const list = (key) => {
    const ids = (Array.isArray(changes[key]) ? changes[key] : []).filter((id) => Number.isSafeInteger(id));
    cut ||= ids.length > MAX_CHANGES;
    return ids.slice(0, MAX_CHANGES).flatMap((id) => {
      const row = read.get(id);
      return row ? [changeOf(row)] : [];
    });
  };
  return { changes: { written: list("writtenIds"), archived: list("archivedIds"), merged: list("mergedIds") }, cut };
};
var byTime = (database, project, from, to) => {
  const changes = { written: [], archived: [], merged: [] };
  const stored = storedPaths(database, "memories", identityOf(project));
  if (!stored.length)
    return { changes, cut: false };
  const rows = database.prepare(`SELECT id, category, content, status, created_at, updated_at, superseded_by_memory_id FROM memories
      WHERE project_path IN (${placeholders(stored)}) AND ((created_at >= ? AND created_at <= ?) OR (updated_at >= ? AND updated_at <= ?))
      ORDER BY id LIMIT ${CHANGE_ROWS + 1}`).all(...stored, from, to, from, to);
  const within = (value) => {
    const at = finiteNumber(value);
    return at !== null && at >= from && at <= to;
  };
  for (const row of rows.slice(0, CHANGE_ROWS)) {
    if (row.superseded_by_memory_id !== null && within(row.updated_at))
      changes.merged.push(changeOf(row));
    else if (row.status === "archived" && within(row.updated_at))
      changes.archived.push(changeOf(row));
    else if (within(row.created_at))
      changes.written.push(changeOf(row));
  }
  return { changes, cut: rows.length > CHANGE_ROWS };
};
var readDreamRunChanges = async (databasePath, run, now = () => new Date) => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const columns = tableColumns(database, "dream_runs");
    if (!hasColumns(columns, "id", "project_path", "started_at", "finished_at") || !hasColumns(tableColumns(database, "memories"), "id", "project_path", "category", "content", "status", "created_at", "updated_at", "superseded_by_memory_id"))
      return null;
    const row = database.prepare(`SELECT project_path, started_at, finished_at,
        ${columns.has("memory_changes_json") ? "memory_changes_json" : "NULL AS memory_changes_json"} FROM dream_runs WHERE id = ?`).get(run);
    if (!row)
      return { changes: null, approximate: false, truncated: false };
    const stored = decoded(row.memory_changes_json);
    const exact = isObject2(stored) && ["writtenIds", "archivedIds", "mergedIds"].some((key) => (key in stored));
    const found = exact ? recorded(database, stored) : byTime(database, stringValue(row.project_path) ?? "", finiteNumber(row.started_at) ?? 0, finiteNumber(row.finished_at) ?? 0);
    const budget = answerBudget();
    const bounded = (list) => list.slice(0, MAX_CHANGES).filter(budget.fits);
    const { written, archived, merged } = found.changes;
    const changes = { written: bounded(written), archived: bounded(archived), merged: bounded(merged) };
    return {
      changes,
      approximate: !exact,
      truncated: found.cut || budget.truncated || [written, archived, merged].some((list) => list.length > MAX_CHANGES)
    };
  });
  return {
    ...envelope3(state, now),
    changes: value?.changes ?? null,
    approximate: value?.approximate ?? false,
    truncated: value?.truncated ?? false
  };
};
var dreamerRoutes = {
  "/dashboard/dreamer": {
    params: { project: isProjectId },
    read: (config, query) => readDreamer(config.paths, { project: query.project })
  },
  "/dashboard/dreamer/runs": {
    params: { project: isProjectId },
    read: (config, query) => readDreamRuns(config.paths, { project: query.project })
  },
  "/dashboard/dreamer/changes": {
    params: { run: isRowId },
    required: ["run"],
    read: (config, query) => readDreamRunChanges(config.paths.magicContextDatabase, Number(query.run))
  }
};

// service/dashboard-route-thread.ts
var onReadThread = (routes) => Object.fromEntries(Object.entries(routes).map(([pathname, route]) => [pathname, { ...route, threaded: true }]));

// service/dashboard-routes-dreamer.ts
var dreamerRoutes2 = onReadThread(dreamerRoutes);

// service/dashboard-logs.ts
import fs5 from "node:fs/promises";
var MAX_READ_BYTES = 512 * 1024;
var MAX_ENTRY_CHARS = 64 * 1024;
var FIRST_ENTRIES = 200;
var MAX_ENTRIES = 500;
var BRACKET = /^\[(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?)\] ?(.*)$/;
var PLAIN = /^(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?) +(TRACE|DEBUG|INFO|WARN|ERROR) +(.*)$/;
var LOGGER = /^magic-context(?:\.[a-z][a-z0-9-]*)*:(?: +|$)/;
var MODULE = /^magic-context +/;
var TAGS = /^(?:tag=[^ "]+(?: +|$))+/;
var FIELD = / *([A-Za-z_][A-Za-z0-9_.-]*)=("[^"\\]*(?:\\.[^"\\]*)*"|[^ "]+)(?= |$)/y;
var boundFields = (rest) => {
  if (!rest.startsWith("["))
    return null;
  let quoted = false;
  let end = -1;
  for (let index = 1;index < rest.length && end < 0; index += 1) {
    if (quoted && rest[index] === "\\")
      index += 1;
    else if (rest[index] === '"')
      quoted = !quoted;
    else if (!quoted && rest[index] === "]")
      end = index;
  }
  const inner = rest.slice(1, Math.max(end, 1)).trimEnd();
  if (!inner)
    return null;
  let session = "";
  FIELD.lastIndex = 0;
  while (FIELD.lastIndex < inner.length) {
    const field = FIELD.exec(inner);
    if (!field)
      return null;
    if (field[1] === "session")
      session = field[2].replace(/^"|"$/g, "");
  }
  return { session, after: rest.slice(end + 1).trimStart() };
};
var SESSION_ID = /^[A-Za-z0-9_.-]{1,128}$/;
var sessionOf = (bound) => {
  const value = bound.slice(bound.indexOf(":") + 1);
  if (!value || value === "global")
    return { session: null, keep: false };
  return SESSION_ID.test(value) ? { session: value, keep: false } : { session: null, keep: true };
};
var header = (line) => {
  const plain = PLAIN.exec(line);
  if (plain) {
    const level = plain[2].toLowerCase();
    const logger = LOGGER.exec(plain[3]);
    if (logger) {
      const rest = plain[3].slice(logger[0].length);
      const fields = boundFields(rest);
      const { session, keep } = sessionOf(fields?.session ?? "");
      return { at: plain[1], level, session, message: fields && !keep ? fields.after : rest, logger: true };
    }
    const named = MODULE.exec(plain[3]);
    const rest = plain[3].slice(named?.[0].length ?? 0);
    const bound = /^session=(\S*)(?: +(.*))?$/.exec(rest);
    const { session, keep } = sessionOf(bound?.[1] ?? "");
    const after = bound ? bound[2] ?? "" : rest;
    return { at: plain[1], level, session, message: keep ? rest : named ? after.replace(TAGS, "") : after };
  }
  const bracket = BRACKET.exec(line);
  if (!bracket)
    return null;
  const bound = /^\[magic-context\](?:\[([^\]]*)\])? ?(.*)$/.exec(bracket[2]);
  const { session, keep } = sessionOf(bound?.[1]?.trim() ?? "");
  const message = !bound ? bracket[2] : keep ? bracket[2].slice("[magic-context]".length) : bound[2];
  return { at: bracket[1], level: null, session, message };
};
var WHOLE_FIELD = /^[A-Za-z_][A-Za-z0-9_.-]*=(?:[^"]+|"(?:[^\\]|\\(?:[n"\\]|u[0-9a-fA-F]{4}))*")$/;
var withoutFields = (message, mayBeEmpty) => {
  let end = message.trimEnd().length;
  let cut = false;
  while (end > 0) {
    let start = end;
    let quoted = false;
    for (;start > 0 && (quoted || message[start - 1] !== " "); start -= 1) {
      if (message[start - 1] !== '"')
        continue;
      let slashes = 0;
      while (message[start - 2 - slashes] === "\\")
        slashes += 1;
      if (slashes % 2 === 0)
        quoted = !quoted;
      start -= slashes;
    }
    if (quoted || !WHOLE_FIELD.test(message.slice(start, end)) || start === 0 && !mayBeEmpty)
      break;
    cut = true;
    end = start;
    while (end > 0 && message[end - 1] === " ")
      end -= 1;
  }
  return cut ? message.slice(0, end) : message;
};
var component = (message) => {
  if (message.startsWith("event "))
    return "event";
  if (message.startsWith("transform"))
    return "transform";
  if (message.includes("dreamer"))
    return "dreamer";
  if (message.includes("historian") || message.includes("compartment"))
    return "historian";
  if (message.includes("note-nudge") || message.includes("note nudge"))
    return "note-nudge";
  return message.includes("nudge") ? "nudge" : "general";
};
var group = (buffer, start, cut) => {
  const entries = [];
  let position = 0;
  if (cut)
    position = buffer.indexOf(10) + 1 || buffer.length;
  let skipping = start > 0;
  for (let newline = buffer.indexOf(10, position);newline >= 0; newline = buffer.indexOf(10, position)) {
    const above = entries.at(-1);
    if (above) {
      let lines = 0;
      let next = position;
      for (;; lines += 1) {
        const width = buffer[next] === 10 ? 1 : buffer[next] === 13 && buffer[next + 1] === 10 ? 2 : 0;
        if (!width)
          break;
        next += width;
      }
      if (lines) {
        above.lines.push(`
`.repeat(lines - 1));
        above.bytes += next - position;
        position = next;
        continue;
      }
    }
    const line = buffer.toString("utf8", position, newline).replace(/\r$/, "");
    const offset = start + position;
    const length = newline + 1 - position;
    position = newline + 1;
    const found = header(line);
    if (skipping && !found)
      continue;
    skipping = false;
    const last = entries.at(-1);
    if (found || !last) {
      entries.push({ offset, bytes: length, header: found, lines: [found ? found.message : line] });
    } else {
      last.bytes += length;
      last.lines.push(line);
    }
  }
  return { entries, end: start + position };
};
var withoutLineEnds = (text) => {
  let end = text.length;
  while (end > 0 && text[end - 1] === `
`)
    end -= 1;
  return text.slice(0, end);
};
var finish = ({ raw, key }) => {
  const text = redactSecretText(withoutLineEnds(raw.lines.join(`
`)));
  const id = raw.header?.session ?? null;
  return {
    id: raw.offset,
    key,
    at: raw.header?.at ?? null,
    level: raw.header?.level ?? null,
    component: component(withoutFields(raw.header?.message ?? "", Boolean(raw.header?.logger))),
    session: id !== null && redactSecretText(id) === id ? id : null,
    text: text.slice(0, MAX_ENTRY_CHARS),
    truncated: text.length > MAX_ENTRY_CHARS
  };
};
var parseCursor = (cursor) => new Map((cursor ?? "").split(",").flatMap((part) => {
  const match = /^(\d+-\d+)-(\d+)(?:-(\d+))?$/.exec(part);
  return match ? [[match[1], { offset: Number(match[2]), size: Number(match[3] ?? match[2]) }]] : [];
}));
var logFiles = async (paths) => {
  const candidates = paths.magicContextViewLogs ?? [paths.magicContextLog, ...paths.magicContextLogFallbacks ?? []];
  const required = paths.magicContextLogFallbacks ? null : paths.magicContextLog;
  const uid = process.getuid?.();
  const found = new Map;
  let failure = null;
  for (const file of candidates) {
    const shared = candidates.length > 1 && file !== required;
    try {
      const info = await fs5.stat(file);
      if (!info.isFile() || shared && uid !== undefined && info.uid !== uid)
        continue;
      await fs5.access(file, fs5.constants.R_OK);
      const identity = `${info.dev}-${info.ino}`;
      if (!found.has(identity))
        found.set(identity, { file, identity });
    } catch (error) {
      if (error.code === "ENOENT")
        continue;
      if (file === required)
        throw error;
      failure = error;
    }
  }
  if (!found.size && failure)
    throw failure;
  return [...found.values()];
};
var readEntries = async ({ handle, identity, size }, start, cut) => {
  const buffer = Buffer.alloc(size - start);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
  const { entries, end } = group(buffer.subarray(0, bytesRead), start, cut);
  let time = 0;
  const found = entries.map((raw) => {
    time = Date.parse(raw.header?.at ?? "") || time;
    return { raw, identity, key: `${String(time).padStart(15, "0")}.${identity}.${String(raw.offset).padStart(16, "0")}` };
  });
  return { found, end };
};
var readLogs = async (paths, cursorText, now = () => new Date) => {
  const answer = (state, rest = {}) => ({
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state,
    path: "",
    cursor: null,
    reset: true,
    skipped: false,
    entries: [],
    ...rest
  });
  const cursor = parseCursor(cursorText);
  const open = [];
  try {
    for (const log of await logFiles(paths)) {
      const handle = await fs5.open(log.file, "r");
      open.push({ ...log, handle, size: 0 });
      const info = await handle.stat();
      Object.assign(open.at(-1), { identity: `${info.dev}-${info.ino}`, size: info.size });
    }
    if (!open.length)
      return answer("missing");
    const sizes = new Map(open.map((log) => [log.identity, log.size]));
    const flooded = [...cursor].some(([identity, { offset }]) => sizes.has(identity) && sizes.get(identity) - offset > MAX_READ_BYTES);
    const reset = flooded || !cursor.size || [...cursor].some(([identity, { size }]) => !(sizes.get(identity) >= size));
    const reads = [];
    for (const log of open) {
      const offset = reset ? undefined : cursor.get(log.identity)?.offset;
      const start = offset ?? Math.max(0, log.size - MAX_READ_BYTES);
      reads.push({ log, ...await readEntries(log, start, offset === undefined && start > 0) });
    }
    const all = reads.flatMap((read) => read.found).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const kept = all.slice(reset ? -FIRST_ENTRIES : -MAX_ENTRIES);
    const shown = new Set(kept);
    const next = reads.map(({ log, found, end }) => {
      const last = found.at(-1);
      return `${log.identity}-${last && shown.has(last) && last.raw.bytes <= MAX_ENTRY_CHARS ? last.raw.offset : end}-${log.size}`;
    });
    return answer("ready", {
      path: open.map((log) => redactSecretText(log.file)).join(" · "),
      cursor: next.join(","),
      reset,
      skipped: flooded || !reset && all.length > kept.length,
      entries: kept.map(finish)
    });
  } catch (error) {
    return answer(error.code === "ENOENT" ? "missing" : "error");
  } finally {
    for (const { handle } of open)
      await handle.close().catch(() => {
        return;
      });
  }
};

// service/dashboard-routes-logs.ts
var logsRoutes = {
  "/dashboard/logs": {
    params: { cursor: (value) => /^\d{1,20}-\d{1,20}-\d{1,16}(-\d{1,16})?(,\d{1,20}-\d{1,20}-\d{1,16}(-\d{1,16})?){0,15}$/.test(value) },
    read: (config, query) => readLogs(config.paths, query.cursor ?? null)
  }
};

// service/dashboard-routes-memories.ts
var memoriesRoutes = onReadThread(memoryRoutes);

// service/dashboard-primers.ts
var MAX_ITEMS2 = 200;
var rowsOf2 = (database, table, columns, order, project) => {
  if (!hasColumns(tableColumns(database, table), ...columns))
    return null;
  return database.prepare(`SELECT ${columns.join(", ")} FROM ${table} ${project ? "WHERE project_path = ?" : ""}
    ORDER BY ${project ? "" : "project_path ASC, "}${order} LIMIT ${MAX_ITEMS2 + 1}`).all(...project ? [project] : []);
};
var identity2 = (value) => redactSecretText(identityOf(stringValue(value) ?? ""));
var readPrimers = async (databasePath, query = {}, now = () => new Date) => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const primerRows = rowsOf2(database, "primers", [
      "id",
      "project_path",
      "question",
      "answer",
      "status",
      "total_support",
      "last_observed_at",
      "answer_refreshed_at",
      "created_at"
    ], "status ASC, COALESCE(last_observed_at, created_at) DESC, id ASC", query.project);
    const candidateRows = rowsOf2(database, "primer_candidates", [
      "id",
      "project_path",
      "question",
      "session_id",
      "source_compartment_start",
      "source_compartment_end",
      "source_message_time"
    ], "source_message_time DESC, id DESC", query.project);
    if (!primerRows && !candidateRows)
      return null;
    const budget = answerBudget();
    const primers = primerRows?.slice(0, MAX_ITEMS2).map((row) => ({
      id: finiteNumber(row.id) ?? 0,
      identity: identity2(row.project_path),
      question: safeText(row.question) ?? "",
      answer: safeText(row.answer),
      status: safeText(row.status) ?? "",
      totalSupport: finiteNumber(row.total_support),
      lastObservedAt: timestamp(row.last_observed_at),
      answerRefreshedAt: timestamp(row.answer_refreshed_at),
      createdAt: timestamp(row.created_at)
    })).filter(budget.fits) ?? null;
    const candidates = candidateRows?.slice(0, MAX_ITEMS2).map((row) => ({
      id: finiteNumber(row.id) ?? 0,
      identity: identity2(row.project_path),
      question: safeText(row.question) ?? "",
      sessionId: safeText(row.session_id),
      compartmentStart: finiteNumber(row.source_compartment_start),
      compartmentEnd: finiteNumber(row.source_compartment_end),
      sourceMessageTime: timestamp(row.source_message_time)
    })).filter(budget.fits) ?? null;
    const truncated = budget.truncated || [primerRows, candidateRows].some((rows) => (rows?.length ?? 0) > MAX_ITEMS2);
    return { primers, candidates, truncated };
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && (value.primers === null || value.candidates === null) ? "partial" : state,
    ...value ?? { primers: null, candidates: null, truncated: false }
  };
};
var primerRoutes = {
  "/dashboard/primers": {
    params: { project: isProjectId },
    read: (config, query) => readPrimers(config.paths.magicContextDatabase, { project: query.project })
  }
};

// service/dashboard-routes-primers.ts
var primersRoutes = onReadThread(primerRoutes);

// service/dashboard-routes-projects.ts
var projectsRoutes = {
  "/dashboard/projects": { params: {}, read: (config) => readProjects(config.paths) }
};

// service/dashboard-messages.ts
var PAGE_SIZE2 = 50;
var CHARACTERS = 500;
var ROW_BYTES = 64 * 1024;
var WORD_CHARACTERS = 4096;
var CHUNK = 50;
var TEXT_BATCH = 10;
var BOUNDARY_BATCH = 50;
var SCANNED_ROWS = 2000;
var YIELD_MS = 10;
var listText = (field) => `CASE json_type(m.data, '${field}')
  WHEN 'text' THEN json_extract(m.data, '${field}')
  WHEN 'array' THEN (SELECT group_concat(json_extract(j.value, '$.text'), ' ') FROM json_each(m.data, '${field}') j
    WHERE j.type = 'object' AND json_type(j.value, '$.text') = 'text')
  ELSE '' END`;
var DATA_TEXT = `CASE
  WHEN json_type(m.data, '$.content') IS NOT NULL THEN ${listText("$.content")}
  WHEN json_type(m.data, '$.parts') IS NOT NULL THEN ${listText("$.parts")}
  ELSE '' END`;
var rowsQuery = (store, older) => {
  const rows = store.harness === "opencode2" ? `m.session_id = ? AND m.type NOT IN ('idle', 'agent-switched', 'model-switched', 'location-switched') ${older ? "AND m.seq < ?" : ""}
      ORDER BY m.seq DESC` : `m.session_id = ? ${older ? "AND (m.time_created, m.id) < (?, ?)" : ""} ORDER BY m.time_created DESC, m.id DESC`;
  return `SELECT m.id AS id, m.${store.harness === "opencode2" ? "seq" : "time_created"} AS position FROM ${store.messages} m WHERE ${rows} LIMIT ${CHUNK}`;
};
var textQuery = (store) => {
  const v2 = store.harness === "opencode2";
  const text = v2 ? `CASE WHEN m.type = 'user' AND json_type(m.data, '$.content') IS NULL AND json_type(m.data, '$.parts') IS NULL
        THEN json_extract(m.data, '$.text') ELSE ${DATA_TEXT} END` : `COALESCE(NULLIF((SELECT group_concat(json_extract(p.data, '$.text'), ' ') FROM part p
          WHERE p.message_id = m.id AND json_extract(p.data, '$.type') = 'text' AND json_extract(p.data, '$.text') IS NOT NULL), ''), ${DATA_TEXT})`;
  const role = v2 ? "CASE WHEN m.type = 'assistant' THEN 'assistant' ELSE 'user' END" : "COALESCE(CAST(json_extract(m.data, '$.role') AS TEXT), '')";
  return `SELECT id, time, role, substr(raw, 1, ${ROW_BYTES}) AS head, length(raw) > ${ROW_BYTES} AS capped FROM (
    SELECT m.id AS id, m.time_created AS time, ${role} AS role, CAST(COALESCE(${text}, '') AS BLOB) AS raw
    FROM ${store.messages} m WHERE m.id IN (SELECT value FROM json_each(?)) AND +m.session_id = ?)`;
};
var withoutCutWord = (text) => {
  let end = text.length;
  while (end > 0 && text.length - end <= WORD_CHARACTERS && !/\p{White_Space}/u.test(text[end - 1]))
    end -= 1;
  return text.length - end <= WORD_CHARACTERS ? text.slice(0, end) : text;
};
var preview = (head, capped) => {
  let raw = head instanceof Uint8Array ? Buffer.from(head.buffer, head.byteOffset, head.byteLength).toString("utf8") : "";
  if (capped)
    raw = withoutCutWord(raw);
  const joined = redactSecretText(raw).replace(/\p{Cc}/gu, " ").split(/\p{White_Space}+/u).filter(Boolean).join(" ");
  const points = Array.from(redactSecretText(Array.from(joined).slice(0, CHARACTERS + WORD_CHARACTERS).join("")));
  return { text: points.slice(0, CHARACTERS).join(""), cut: capped || points.length > CHARACTERS };
};
var positionColumn = (store) => store.harness === "opencode2" ? "seq" : "time_created";
var positionOf = (openCode, store, sessionId, id) => {
  const row = openCode.prepare(`SELECT ${positionColumn(store)} AS position FROM ${store.messages} WHERE id = ? AND session_id = ?`).get(id, sessionId);
  const position = finiteNumber(row?.position);
  return position === null ? null : [position, id];
};
var compare = (a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
var compartmentRanges = async (paths, openCode, store, sessionId) => {
  const { value } = await readFrom(paths.magicContextDatabase, (magicContext) => hasColumns(tableColumns(magicContext, "compartments"), "session_id", "sequence", "start_message_id", "end_message_id") ? magicContext.prepare("SELECT sequence, start_message_id AS first, end_message_id AS last FROM compartments WHERE session_id = ? ORDER BY sequence").all(sessionId) : null);
  if (!value)
    return null;
  const boundaries = value.flatMap((row) => [stringValue(row.first), stringValue(row.last)]).filter((id) => id !== null);
  const lookup = openCode.prepare(`SELECT id, ${positionColumn(store)} AS position FROM ${store.messages}
      WHERE id IN (SELECT value FROM json_each(?)) AND +session_id = ?`);
  const positions = new Map;
  for (let from = 0;from < boundaries.length; from += BOUNDARY_BATCH) {
    await eventLoopTurn();
    for (const row of lookup.all(JSON.stringify(boundaries.slice(from, from + BOUNDARY_BATCH)), sessionId)) {
      positions.set(stringValue(row.id) ?? "", finiteNumber(row.position));
    }
  }
  const boundary = (value) => {
    const id = stringValue(value) ?? "";
    const position = positions.get(id) ?? null;
    return position === null ? null : [position, id];
  };
  return value.flatMap((row) => {
    const start = boundary(row.first);
    const end = boundary(row.last);
    return start && end ? [{ sequence: finiteNumber(row.sequence) ?? 0, start, end }] : [];
  });
};
var storeOf = (openCode, sessionId) => {
  const readable = STORES.filter((store) => tableColumns(openCode, store.sessions).has("id") && hasColumns(tableColumns(openCode, store.messages), "id", "session_id", "time_created", "data", ...store.harness === "opencode2" ? ["type", "seq"] : []) && (store.harness === "opencode2" || hasColumns(tableColumns(openCode, "part"), "message_id", "data")));
  if (!readable.length)
    return null;
  return readable.find((store) => openCode.prepare(`SELECT 1 FROM ${store.sessions} WHERE id = ?`).get(sessionId));
};
var readPage = async (openCode, store, sessionId, before, ranges) => {
  let from = before === undefined ? null : positionOf(openCode, store, sessionId, before);
  if (before !== undefined && !from)
    return { messages: [], older: null };
  const messages = [];
  let scanned = 0;
  let yielded = performance.now();
  for (;; ) {
    const values = [sessionId];
    if (from)
      values.push(...store.harness === "opencode2" ? [from[0]] : from);
    const rows = openCode.prepare(rowsQuery(store, from !== null)).all(...values);
    let texts = new Map;
    for (const [index, place] of rows.entries()) {
      if (index % TEXT_BATCH === 0) {
        await eventLoopTurn();
        yielded = performance.now();
        const ids = rows.slice(index, index + TEXT_BATCH).map((next) => stringValue(next.id) ?? "");
        texts = new Map(openCode.prepare(textQuery(store)).all(JSON.stringify(ids), sessionId).map((row) => [stringValue(row.id) ?? "", row]));
      }
      const id = stringValue(place.id) ?? "";
      const position = [finiteNumber(place.position) ?? 0, id];
      from = position;
      scanned += 1;
      const row = texts.get(id);
      if (!row)
        continue;
      const role = stringValue(row.role) ?? "";
      const { text, cut } = preview(row.head, Boolean(row.capped));
      if (role.toLowerCase() !== "assistant" || text.trim()) {
        messages.push({
          id,
          time: timestamp(row.time),
          role: redactSecretText(role),
          text,
          cut,
          compartment: ranges?.find((range) => compare(position, range.start) >= 0 && compare(position, range.end) <= 0)?.sequence ?? null
        });
      }
      if (messages.length === PAGE_SIZE2 || scanned === SCANNED_ROWS) {
        const more = index < rows.length - 1 || rows.length === CHUNK;
        return { messages: messages.reverse(), older: more ? id : null };
      }
      if (performance.now() - yielded > YIELD_MS) {
        await eventLoopTurn();
        yielded = performance.now();
      }
    }
    if (rows.length < CHUNK)
      return { messages: messages.reverse(), older: null };
  }
};
var readSessionMessages = async (paths, sessionId, before, now = () => new Date) => {
  const answer = (state, messages, older = null) => ({ schemaVersion: 1, observedAt: now().toISOString(), state, session: sessionId, messages, older });
  const opened = await openReadOnly(paths.openCodeDatabase);
  if (opened.state !== "ready")
    return answer(opened.state, null);
  try {
    const store = storeOf(opened.database, sessionId);
    if (store === null)
      return answer("unsupported", null);
    if (!store)
      return answer("ready", []);
    const ranges = await compartmentRanges(paths, opened.database, store, sessionId);
    const page = await readPage(opened.database, store, sessionId, before, ranges);
    return answer(ranges ? "ready" : "partial", page.messages, page.older);
  } catch {
    return answer("error", null);
  } finally {
    opened.database.close();
  }
};
var isId = (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value);
var messageRoutes = {
  "/dashboard/sessions/messages": {
    params: { session: isId, before: isId },
    required: ["session"],
    read: (config, parameters) => readSessionMessages(config.paths, parameters.session, parameters.before)
  }
};

// service/dashboard-session-detail.ts
import { isUtf8 } from "node:buffer";
import path7 from "node:path";
var SESSION_PAGE = 50;
var RECORD_PAGE = 100;
var RECORD_CHARACTERS = 16000;
var ERROR_CHARACTERS = 2000;
var HISTORIAN_ROWS = 200;
var HEADING_CHARACTERS = 24;
var COUNT_BATCH = 25;
var ENTRY_BATCH = 10;
var SEARCH_BATCH2 = 100;
var answer2 = (state, data, now) => ({ schemaVersion: 1, observedAt: now().toISOString(), state, ...data });
var clipped = (value, limit = RECORD_CHARACTERS) => {
  const raw = stringValue(value);
  if (raw === null)
    return { text: null, cut: false };
  const safe = redactSecretText(raw);
  if (safe.length <= limit)
    return { text: safe, cut: false };
  const points = Array.from(safe);
  return points.length <= limit ? { text: safe, cut: false } : { text: points.slice(0, limit).join(""), cut: true };
};
var safe = (value, limit) => clipped(value, limit).text;
var flag = (value) => {
  const number = finiteNumber(value);
  return number === null ? null : number !== 0;
};
var displayName = (session) => {
  const directory = session.directory || session.worktree;
  return redactSecretText(session.projectName || path7.basename(directory) || directory);
};
var projectChoices = (magicContext, openCode, sessions) => {
  if (!hasColumns(tableColumns(magicContext, "memories"), "project_path"))
    return null;
  const found = new Set;
  for (const table of ["memories", "task_schedule_state", "dream_runs", "workspace_members"]) {
    if (!hasColumns(tableColumns(magicContext, table), "project_path"))
      continue;
    for (const row of magicContext.prepare(`SELECT DISTINCT project_path FROM ${table}`).all()) {
      const stored = stringValue(row.project_path);
      if (stored)
        found.add(identityOf(stored));
    }
  }
  const index = readProjectIndex(magicContext, openCode, sessions);
  return [...found].sort(compareText).map((identity) => {
    const named = index?.projects.get(identity);
    return {
      identity,
      label: redactSecretText(named?.name ?? (identity.startsWith("git:") ? shortIdentity(identity) : identity)),
      path: named ? redactSecretText(named.path) : null
    };
  });
};
var readSessionList = async (paths, query = {}, now = () => new Date) => {
  const offset = query.offset ?? 0;
  const { state, value } = await readBoth(paths, async (magicContext, openCode) => {
    const sessions = readSessions(magicContext, openCode);
    if (!sessions)
      return null;
    await eventLoopTurn();
    const search = query.search?.trim().toLowerCase();
    const shown = (session) => ({ session, title: redactSecretText(session.title), name: displayName(session) });
    let rows = sessions.filter((session) => !session.archived && (!query.harness || session.harness === query.harness) && (query.project === undefined || session.identity === query.project) && (query.subagents || !session.subagent)).sort((a, b) => b.updatedAt - a.updatedAt || compareText(b.id, a.id));
    if (search) {
      const matches = [];
      for (const [index, session] of rows.entries()) {
        if (index % SEARCH_BATCH2 === 0)
          await eventLoopTurn();
        const { title, name } = shown(session);
        if (`${title} ${name} ${session.id}`.toLowerCase().includes(search))
          matches.push(session);
      }
      rows = matches;
    }
    const page = rows.slice(offset, offset + SESSION_PAGE).map(shown);
    await eventLoopTurn();
    const budget = answerBudget();
    const listed = page.map(({ session, title, name }) => ({
      id: session.id,
      harness: session.harness,
      title,
      project: session.identity,
      projectName: name,
      lastActivity: session.updatedAt > 0 ? new Date(session.updatedAt).toISOString() : null,
      subagent: session.subagent
    })).filter(budget.fits);
    const projects = projectChoices(magicContext, openCode, sessions);
    const choices = projects && projects.filter(budget.fits);
    return { total: rows.length, sessions: listed, projects: choices, truncated: budget.truncated };
  });
  return answer2(value && value.projects === null ? "partial" : state, {
    sessions: value?.sessions ?? null,
    total: value?.total ?? null,
    offset,
    hasMore: value ? value.total > offset + SESSION_PAGE : false,
    projects: value?.projects ?? null,
    truncated: value?.truncated ?? false
  }, now);
};
var count = (database, sql, ...values) => finiteNumber(database.prepare(`SELECT COUNT(*) AS count FROM ${sql}`).get(...values)?.count) ?? 0;
var NOTE_COLUMNS = ["id", "type", "status", "content", "session_id", "project_path", "surface_condition", "created_at", "updated_at"];
var noteVersion = entryVersion("note", ["id", "type", "status", "content", "session_id", "project_path", "surface_condition"]);
var notesReadable = (database) => hasColumns(tableColumns(database, "notes"), ...NOTE_COLUMNS);
var META_COLUMNS = {
  counter: "counter",
  contextPercentage: "last_context_percentage",
  inputTokens: "last_input_tokens",
  newWorkTokens: "new_work_tokens",
  totalInputTokens: "total_input_tokens",
  cacheTtl: "cache_ttl",
  nudgeTokens: "last_nudge_tokens",
  nudgeBand: "last_nudge_band",
  lastResponseTime: "last_response_time",
  isSubagent: "is_subagent",
  compartmentInProgress: "compartment_in_progress",
  memoryBlocks: "memory_block_count",
  systemPromptHash: "system_prompt_hash"
};
var readMeta = (database, sessionId) => {
  const columns = tableColumns(database, "session_meta");
  if (!columns.has("session_id"))
    return { readable: false, meta: null };
  const selected = Object.values(META_COLUMNS).filter((column) => columns.has(column));
  const row = database.prepare(`SELECT ${["session_id", ...selected].join(", ")} FROM session_meta WHERE session_id = ?`).get(sessionId);
  if (!row)
    return { readable: true, meta: null };
  return {
    readable: true,
    meta: {
      counter: finiteNumber(row.counter),
      contextPercentage: finiteNumber(row.last_context_percentage),
      inputTokens: finiteNumber(row.last_input_tokens),
      newWorkTokens: finiteNumber(row.new_work_tokens),
      totalInputTokens: finiteNumber(row.total_input_tokens),
      cacheTtl: safe(row.cache_ttl),
      nudgeTokens: finiteNumber(row.last_nudge_tokens),
      nudgeBand: safe(row.last_nudge_band),
      lastResponseTime: timestamp(row.last_response_time),
      isSubagent: flag(row.is_subagent),
      compartmentInProgress: flag(row.compartment_in_progress),
      memoryBlocks: finiteNumber(row.memory_block_count),
      systemPromptHash: safe(row.system_prompt_hash)
    }
  };
};
var blockBytes = (value, tag) => {
  if (!(value instanceof Uint8Array) || !isUtf8(value))
    return null;
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  const start = bytes.indexOf(`<${tag}>`);
  const close = `</${tag}>`;
  const end = start < 0 ? -1 : bytes.indexOf(close, start);
  return end < 0 ? null : end + close.length - start;
};
var estimateTokens = (characters) => Math.floor((characters + 3) / 4);
var readTokens = (database, sessionId) => {
  if (!hasColumns(tableColumns(database, "session_meta"), "session_id", "last_input_tokens", "system_prompt_tokens", "memory_block_cache", "memory_block_count", "cached_m0_bytes", "cached_m1_bytes") || !hasColumns(tableColumns(database, "compartments"), "session_id", "title", "content") || !tableColumns(database, "session_facts").has("session_id"))
    return { readable: false, tokens: null };
  const row = database.prepare(`SELECT last_input_tokens AS input, system_prompt_tokens AS system, memory_block_count AS memories,
      LENGTH(CAST(memory_block_cache AS BLOB)) AS memory_bytes, cached_m0_bytes AS m0, cached_m1_bytes AS m1
    FROM session_meta WHERE session_id = ?`).get(sessionId);
  const totalInput = finiteNumber(row?.input) ?? 0;
  if (!row || totalInput === 0)
    return { readable: true, tokens: null };
  const history = blockBytes(row.m0, "session-history");
  const added = blockBytes(row.m1, "new-compartments");
  const compartments = history === null ? estimateTokens(finiteNumber(database.prepare("SELECT COALESCE(SUM(LENGTH(title) + LENGTH(content) + ?), 0) AS size FROM compartments WHERE session_id = ?").get(HEADING_CHARACTERS, sessionId)?.size) ?? 0) : estimateTokens(history) + (added === null ? 0 : estimateTokens(added));
  const systemPrompt = finiteNumber(row.system) ?? 0;
  const memories = estimateTokens(finiteNumber(row.memory_bytes) ?? 0);
  return {
    readable: true,
    tokens: {
      totalInput,
      systemPrompt,
      compartments,
      facts: 0,
      memories,
      conversation: Math.max(0, totalInput - systemPrompt - compartments - memories),
      compartmentCount: count(database, "compartments WHERE session_id = ?", sessionId),
      factCount: count(database, "session_facts WHERE session_id = ?", sessionId),
      memoryCount: finiteNumber(row.memories) ?? 0
    }
  };
};
var readHistorian = (database, sessionId) => {
  if (!hasColumns(tableColumns(database, "subagent_invocations"), "id", "session_id", "subagent", "task", "provider_id", "model_id", "started_at", "ended_at", "status", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "error", "parent_invocation_id"))
    return null;
  const rows = database.prepare(`SELECT id, subagent, task, provider_id, model_id, started_at, ended_at, status, input_tokens,
      output_tokens, cache_read_tokens, cache_write_tokens, error, parent_invocation_id
    FROM subagent_invocations WHERE session_id = ? AND subagent IN ('historian', 'historian_editor', 'recomp')
    ORDER BY started_at DESC, id LIMIT ?`).all(sessionId, HISTORIAN_ROWS + 1);
  const budget = answerBudget();
  const historian = [];
  for (const row of rows.slice(0, HISTORIAN_ROWS)) {
    const error = safe(row.error, ERROR_CHARACTERS);
    const run = {
      id: finiteNumber(row.id) ?? 0,
      parent: finiteNumber(row.parent_invocation_id),
      subagent: safe(row.subagent) ?? "",
      task: safe(row.task),
      provider: safe(row.provider_id),
      model: safe(row.model_id),
      startedAt: timestamp(row.started_at),
      endedAt: timestamp(row.ended_at),
      status: safe(row.status) ?? "",
      input: finiteNumber(row.input_tokens) ?? 0,
      output: finiteNumber(row.output_tokens) ?? 0,
      cacheRead: finiteNumber(row.cache_read_tokens) ?? 0,
      cacheWrite: finiteNumber(row.cache_write_tokens) ?? 0,
      error
    };
    if (!budget.fits(run))
      break;
    historian.push(run);
  }
  const overhead = database.prepare(`SELECT subagent, COUNT(*) AS invocations, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
      SUM(cache_read_tokens) AS read, SUM(cache_write_tokens) AS write
    FROM subagent_invocations WHERE session_id = ? GROUP BY subagent ORDER BY subagent`).all(sessionId).map((row) => ({
    subagent: safe(row.subagent) ?? "",
    invocations: finiteNumber(row.invocations) ?? 0,
    input: finiteNumber(row.input) ?? 0,
    output: finiteNumber(row.output) ?? 0,
    cacheRead: finiteNumber(row.read) ?? 0,
    cacheWrite: finiteNumber(row.write) ?? 0
  }));
  return { historian, historianTruncated: rows.length > historian.length, overhead };
};
var countRequests = async (openCode, store, sessionId) => {
  const v2 = store.harness === "opencode2";
  const predicate = v2 ? "type = 'assistant' AND json_extract(data, '$.tokens') IS NOT NULL" : "json_extract(data, '$.role') = 'assistant' AND COALESCE(CAST(json_extract(data, '$.tokens.total') AS INTEGER), 0) > 0";
  const ids = openCode.prepare(`SELECT id FROM ${store.messages} WHERE session_id = ?`).all(sessionId).map((row) => stringValue(row.id));
  let total = 0;
  for (let from = 0;from < ids.length; from += COUNT_BATCH) {
    await eventLoopTurn();
    total += count(openCode, `${store.messages} WHERE id IN (SELECT value FROM json_each(?)) AND ${predicate}`, JSON.stringify(ids.slice(from, from + COUNT_BATCH)));
  }
  return total;
};
var detailOf = async (magicContext, openCode, store, session) => {
  const unavailable = [];
  const need = (part, readable, read) => {
    if (readable)
      return read();
    unavailable.push(part);
    return null;
  };
  const columns = (table) => tableColumns(magicContext, table);
  const id = session.id;
  const { readable: metaReadable, meta } = readMeta(magicContext, id);
  if (!metaReadable)
    unavailable.push("meta");
  const historianRuns = need("historianRuns", columns("historian_runs").has("session_id"), () => count(magicContext, "historian_runs WHERE session_id = ?", id));
  const compartmentCount = need("compartments", columns("compartments").has("session_id"), () => count(magicContext, "compartments WHERE session_id = ?", id));
  const factCount = need("facts", columns("session_facts").has("session_id"), () => count(magicContext, "session_facts WHERE session_id = ?", id));
  const notes = need("notes", notesReadable(magicContext), () => ({
    session: count(magicContext, "notes WHERE session_id = ? AND type = 'session' AND status = 'active'", id),
    smart: session.identity ? storedPaths(magicContext, "notes", session.identity).reduce((sum, stored) => sum + count(magicContext, "notes WHERE project_path = ? AND type = 'smart' AND status != 'dismissed'", stored), 0) : 0
  }));
  const invocations = readHistorian(magicContext, id);
  if (!invocations)
    unavailable.push("historian");
  const { readable: tokensReadable, tokens } = readTokens(magicContext, id);
  if (!tokensReadable)
    unavailable.push("tokens");
  const messages = tableColumns(openCode, store.messages);
  const messagesReadable = hasColumns(messages, "session_id", "data", ...store.harness === "opencode2" ? ["type"] : []);
  if (!messagesReadable)
    unavailable.push("messages");
  const cacheEventsCount = messagesReadable ? await countRequests(openCode, store, id) : null;
  const directory = session.directory || session.worktree;
  return {
    id,
    harness: session.harness,
    title: redactSecretText(session.title),
    project: session.identity,
    projectName: displayName(session),
    path: directory ? redactSecretText(directory) : null,
    messagesCount: messagesReadable ? count(openCode, `${store.messages} WHERE session_id = ?`, id) : null,
    cacheEventsCount,
    historianRuns,
    compartmentCount,
    factCount,
    noteCount: notes?.session ?? null,
    smartNoteCount: notes?.smart ?? null,
    meta,
    tokens,
    historian: invocations?.historian ?? null,
    historianTruncated: invocations?.historianTruncated ?? false,
    overhead: invocations?.overhead ?? null,
    unavailable
  };
};
var readSessionDetail = async (paths, sessionId, now = () => new Date) => {
  const { state, value } = await readBoth(paths, async (magicContext, openCode) => {
    const sessions = readSessions(magicContext, openCode);
    if (!sessions)
      return null;
    const session = sessions.find((candidate) => candidate.id === sessionId);
    if (!session)
      return { session: null };
    await eventLoopTurn();
    return { session: await detailOf(magicContext, openCode, STORES.find((store) => store.harness === session.harness), session) };
  });
  return answer2(value?.session?.unavailable.length ? "partial" : state, { session: value?.session ?? null }, now);
};
var pageOf2 = async (rows, entry) => {
  if (!rows)
    return null;
  const budget = answerBudget();
  const items = [];
  for (const [index, row] of rows.slice(0, RECORD_PAGE).entries()) {
    if (index % ENTRY_BATCH === 0)
      await eventLoopTurn();
    const value = entry(row);
    if (!budget.fits(value))
      break;
    items.push(value);
  }
  return { items, hasMore: rows.length > items.length, truncated: budget.truncated };
};
var envelopeOf = (page, offset) => ({ offset, hasMore: page?.hasMore ?? false, truncated: page?.truncated ?? false });
var boundaryTimes = async (openCodeDatabase, sessionId, ids) => {
  const { value } = await readFrom(openCodeDatabase, (openCode) => {
    for (const store of STORES) {
      if (!hasColumns(tableColumns(openCode, store.sessions), "id") || !openCode.prepare(`SELECT 1 FROM ${store.sessions} WHERE id = ?`).get(sessionId))
        continue;
      if (!hasColumns(tableColumns(openCode, store.messages), "id", "time_created"))
        return null;
      return new Map(openCode.prepare(`SELECT id, time_created AS time FROM ${store.messages} WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)).map((row) => [stringValue(row.id) ?? "", finiteNumber(row.time) ?? 0]));
    }
    return null;
  });
  return value ?? new Map;
};
var readCompartments = async (paths, sessionId, offset = 0, now = () => new Date) => {
  const { state, value } = await readFrom(paths.magicContextDatabase, (magicContext) => {
    const columns = tableColumns(magicContext, "compartments");
    if (!hasColumns(columns, "id", "session_id", "sequence", "title", "content"))
      return null;
    const optional = [
      "start_message",
      "end_message",
      "start_message_id",
      "end_message_id",
      "created_at",
      "importance",
      "episode_type",
      "p1",
      "p2",
      "p3",
      "p4",
      "legacy"
    ];
    return magicContext.prepare(`SELECT id, sequence, title, content, ${optional.map((name) => columns.has(name) ? name : `NULL AS ${name}`).join(", ")}
      FROM compartments WHERE session_id = ? ORDER BY sequence DESC, id DESC LIMIT ? OFFSET ?`).all(sessionId, RECORD_PAGE + 1, offset);
  });
  const boundaries = (value ?? []).flatMap((row) => [stringValue(row.start_message_id), stringValue(row.end_message_id)]).filter((id) => id !== null);
  const times = boundaries.length ? await boundaryTimes(paths.openCodeDatabase, sessionId, boundaries) : new Map;
  const page = await pageOf2(value, (row) => {
    const parts = [row.title, row.content, row.p1, row.p2, row.p3, row.p4].map((text) => clipped(text));
    const [title, content, p1, p2, p3, p4] = parts.map((part) => part.text);
    const startMessageId = stringValue(row.start_message_id);
    const endMessageId = stringValue(row.end_message_id);
    return {
      id: finiteNumber(row.id) ?? 0,
      sequence: finiteNumber(row.sequence) ?? 0,
      startMessage: finiteNumber(row.start_message),
      endMessage: finiteNumber(row.end_message),
      startMessageId,
      endMessageId,
      startTime: timestamp(times.get(startMessageId ?? "") ?? null),
      endTime: timestamp(times.get(endMessageId ?? "") ?? null),
      title: title ?? "",
      content: content ?? "",
      p1: p1 ?? null,
      p2: p2 ?? null,
      p3: p3 ?? null,
      p4: p4 ?? null,
      importance: finiteNumber(row.importance) ?? 50,
      episodeType: safe(row.episode_type),
      legacy: (finiteNumber(row.legacy) ?? 0) !== 0,
      createdAt: timestamp(row.created_at),
      cut: parts.some((part) => part.cut)
    };
  });
  return answer2(state, { compartments: page?.items ?? null, ...envelopeOf(page, offset) }, now);
};
var readSessionFacts = async (paths, sessionId, offset = 0, now = () => new Date) => {
  const { state, value } = await readFrom(paths.magicContextDatabase, (magicContext) => hasColumns(tableColumns(magicContext, "session_facts"), "id", "session_id", "category", "content", "created_at", "updated_at") ? magicContext.prepare(`SELECT id, category, content, created_at, updated_at FROM session_facts WHERE session_id = ?
          ORDER BY category, created_at DESC, id LIMIT ? OFFSET ?`).all(sessionId, RECORD_PAGE + 1, offset) : null);
  const page = await pageOf2(value, (row) => {
    const content = clipped(row.content);
    return {
      id: finiteNumber(row.id) ?? 0,
      category: safe(row.category) ?? "",
      content: content.text ?? "",
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      cut: content.cut
    };
  });
  return answer2(state, { facts: page?.items ?? null, ...envelopeOf(page, offset) }, now);
};
var readSessionNotes = async (paths, sessionId, options = {}, now = () => new Date) => {
  const offset = options.offset ?? 0;
  const select = (magicContext, where, values, order) => {
    const columns = tableColumns(magicContext, "notes");
    const late = ["last_checked_at", "ready_at", "ready_reason"].map((name) => columns.has(name) ? name : `NULL AS ${name}`);
    return magicContext.prepare(`SELECT id, type, status, content, session_id, project_path, surface_condition, created_at, updated_at, ${late.join(", ")}
      FROM notes WHERE ${where} ORDER BY created_at ${order}, id LIMIT ? OFFSET ?`).all(...values, RECORD_PAGE + 1, offset);
  };
  const { state, value } = options.smart ? await readBoth(paths, (magicContext, openCode) => {
    const sessions = notesReadable(magicContext) ? readSessions(magicContext, openCode) : null;
    if (!sessions)
      return null;
    const identity = sessions.find((session) => session.id === sessionId)?.identity;
    const stored = identity ? storedPaths(magicContext, "notes", identity) : [];
    return stored.length ? select(magicContext, `project_path IN (${stored.map(() => "?").join(", ")}) AND type = 'smart' AND status != 'dismissed'`, stored, "ASC") : [];
  }) : await readFrom(paths.magicContextDatabase, (magicContext) => notesReadable(magicContext) ? select(magicContext, "session_id = ? AND type = 'session' AND status = 'active'", [sessionId], "DESC") : null);
  const page = await pageOf2(value, (row) => {
    const content = clipped(row.content);
    const surfaceCondition = safe(row.surface_condition);
    const readyReason = safe(row.ready_reason);
    return {
      id: finiteNumber(row.id) ?? 0,
      type: safe(row.type) ?? "",
      status: safe(row.status) ?? "",
      content: content.text ?? "",
      surfaceCondition,
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
      lastCheckedAt: timestamp(row.last_checked_at),
      readyAt: timestamp(row.ready_at),
      readyReason,
      cut: content.cut,
      version: noteVersion.of(row),
      editable: !content.cut && redactSecretText(stringValue(row.content) ?? "") === (stringValue(row.content) ?? "")
    };
  });
  return answer2(state, { notes: page?.items ?? null, ...envelopeOf(page, offset) }, now);
};
var isSessionId = (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value);
var isOffset = (value) => /^\d{1,7}$/.test(value);
var isOn = (value) => value === "1";
var paged = { session: isSessionId, offset: isOffset };
var sessionRoutes = {
  "/dashboard/sessions": {
    params: {
      harness: (value) => STORES.some((store) => store.harness === value),
      project: isProjectId,
      search: (value) => value.length <= 200,
      subagents: isOn,
      offset: isOffset
    },
    read: (config, query) => readSessionList(config.paths, {
      harness: query.harness,
      project: query.project,
      search: query.search,
      subagents: query.subagents === "1",
      offset: Number(query.offset ?? 0)
    })
  },
  "/dashboard/sessions/detail": {
    params: { session: isSessionId },
    required: ["session"],
    read: (config, query) => readSessionDetail(config.paths, query.session)
  },
  "/dashboard/sessions/compartments": {
    params: paged,
    required: ["session"],
    read: (config, query) => readCompartments(config.paths, query.session, Number(query.offset ?? 0))
  },
  "/dashboard/sessions/facts": {
    params: paged,
    required: ["session"],
    read: (config, query) => readSessionFacts(config.paths, query.session, Number(query.offset ?? 0))
  },
  "/dashboard/sessions/notes": {
    params: { ...paged, smart: isOn },
    required: ["session"],
    read: (config, query) => readSessionNotes(config.paths, query.session, { smart: query.smart === "1", offset: Number(query.offset ?? 0) })
  }
};

// service/dashboard-routes-sessions.ts
var sessionsRoutes = onReadThread({ ...messageRoutes, ...sessionRoutes });

// service/dashboard-settings.ts
import fs7 from "node:fs/promises";
import path9 from "node:path";

// service/config-keys.ts
var TASKS = [
  "map-memories",
  "verify",
  "verify-broad",
  "curate",
  "compress-cues",
  "classify-memories",
  "retrospective",
  "maintain-docs",
  "evaluate-smart-notes",
  "review-user-memories",
  "promote-primers",
  "refresh-primers"
];
var THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
var HARNESSES = [
  ["opencode", "variant", { type: "variant" }],
  ["pi", "thinking_level", { type: "choice", values: THINKING }],
  ["omp", "thinking_level", { type: "choice", values: [...THINKING, "inherit", "auto"] }]
];
var BOTH = ["user", "project"];
var USER = ["user"];
var BOOLEAN = { type: "boolean" };
var range = (min, max) => ({ type: "number", min, ...max === undefined ? {} : { max } });
var whole = (min, max) => ({ type: "number", min, max, integer: true });
var general = (scopes, key, value = BOOLEAN, map) => ({ key, scopes, group: "general", value, ...map ? { map } : {} });
var model = (scopes, key, value) => ({ key, scopes, group: "model", value });
var PERMITTED_KEYS = [
  general(BOTH, "enabled"),
  general(BOTH, "toast_duration_ms", range(0, 60000)),
  general(BOTH, "mural.enabled"),
  general(BOTH, "history_budget_percentage", range(0.05, 0.5)),
  general(BOTH, "historian_timeout_ms", range(60000, 2147483647)),
  general(BOTH, "memory.enabled"),
  general(BOTH, "memory.injection_budget_tokens", range(500, 20000)),
  general(BOTH, "memory.auto_promote"),
  general(BOTH, "memory.retrieval_count_promotion_threshold", range(1)),
  general(BOTH, "memory.auto_search.enabled"),
  general(BOTH, "memory.auto_search.score_threshold", range(0.3, 0.95)),
  general(BOTH, "memory.auto_search.min_prompt_chars", range(5, 500)),
  general(BOTH, "memory.git_commit_indexing.enabled"),
  general(BOTH, "memory.git_commit_indexing.since_days", range(7, 3650)),
  general(BOTH, "memory.git_commit_indexing.max_commits", range(100, 20000)),
  general(BOTH, "temporal_awareness"),
  general(BOTH, "caveman_text_compression.enabled"),
  general(BOTH, "caveman_text_compression.min_chars", range(100, 1e4)),
  general(BOTH, "commit_cluster_trigger.enabled"),
  general(BOTH, "commit_cluster_trigger.min_clusters", range(1)),
  general(BOTH, "cache_ttl", { type: "ttl" }, "value_or_map_with_default"),
  general(BOTH, "keep_reasoning_tokens", whole(0, 1e6), "value_or_map"),
  general(BOTH, "execute_threshold_percentage", range(20, 90), "value_or_map_with_default"),
  general(BOTH, "execute_threshold_tokens", range(5000, 2000000), "map"),
  general(BOTH, "keep_subagents"),
  general(BOTH, "system_prompt_injection.enabled"),
  general(BOTH, "dreamer.disable"),
  general(BOTH, "dreamer.inject_docs"),
  ...TASKS.map((task) => general(BOTH, `dreamer.tasks.${task}.schedule`, { type: "schedule" })),
  general(BOTH, "dreamer.tasks.review-user-memories.promotion_threshold", range(2, 20)),
  general(BOTH, "dreamer.tasks.promote-primers.promotion_threshold", range(2, 20)),
  general(BOTH, "dreamer.enabled", { type: "removal" }),
  general(USER, "language", { type: "language" }),
  general(USER, "smart_notes.enabled"),
  general(USER, "protected_tokens", whole(4000, 1e6)),
  general(USER, "output_reserve", range(0), "value_or_map_with_default"),
  general(USER, "compaction.enabled"),
  general(USER, "sqlite.cache_size_mb", range(2, 2048)),
  general(USER, "sqlite.mmap_size_mb", range(0, 8192)),
  ...HARNESSES.flatMap(([harness, qualifier, rule]) => [
    model(USER, `historian.${harness}.model`, { type: "model" }),
    model(USER, `historian.${harness}.fallback_models`, { type: "model_list" }),
    model(USER, `historian.${harness}.${qualifier}`, rule)
  ]),
  ...HARNESSES.flatMap(([harness, qualifier, rule]) => [
    model(BOTH, `dreamer.${harness}.model`, { type: "model" }),
    model(BOTH, `dreamer.${harness}.fallback_models`, { type: "model_list" }),
    model(BOTH, `dreamer.${harness}.${qualifier}`, rule),
    ...TASKS.flatMap((task) => [
      model(BOTH, `dreamer.${harness}.tasks.${task}.model`, { type: "model" }),
      model(BOTH, `dreamer.${harness}.tasks.${task}.${qualifier}`, rule)
    ])
  ])
];
var BY_KEY = new Map(PERMITTED_KEYS.map((item) => [item.key, item]));
var PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
var MAX_NAME = 200;
var MAX_LIST = 20;
var MAX_MAP = 200;
var MAX_SCHEDULE = 100;
var hasToken = (value) => value.includes("{env:") || value.includes("{file:");
var HIDDEN_MARK = /<(?:REDACTED|[A-Z0-9_]+_REDACTED)/;
var plainName = (value) => value.length > 0 && value.length <= MAX_NAME && !/[\s\p{C}]/u.test(value) && !value.includes("://") && !hasToken(value) && !HIDDEN_MARK.test(value);
var modelName = (value) => typeof value === "string" && plainName(value) && !value.startsWith("-") && /^[^/{}]+\/[^{}]*[^/{}]$/.test(value);
var mapKey = (value) => plainName(value) && !PROTOTYPE_KEYS.has(value);
var permittedKey = (scope, path) => {
  const exact = (parts) => {
    const found = BY_KEY.get(parts.join("."));
    return found && found.scopes.includes(scope) && found.key.split(".").length === parts.length ? found : null;
  };
  const key = exact(path);
  if (key)
    return { key, model: null };
  const owner = exact(path.slice(0, -1));
  const name = path.at(-1);
  return owner?.map && name !== undefined && mapKey(name) ? { key: owner, model: name } : null;
};
var CRON_FIELDS = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
var cronField = (token, [low, high]) => token.split(",").every((part) => {
  const found = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
  if (!found)
    return false;
  const [, range_, from, to, step] = found;
  if (step !== undefined && Number(step) < 1)
    return false;
  if (range_ === "*")
    return true;
  const start = Number(from);
  const end = to === undefined ? start : Number(to);
  return start >= low && end <= high && start <= end;
});
var languages = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
var scalar = (rule, value) => {
  switch (rule.type) {
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value) && value >= rule.min && value <= (rule.max ?? Number.MAX_SAFE_INTEGER) && (!rule.integer || Number.isInteger(value));
    case "ttl":
      return typeof value === "string" && /^(never|\d{1,9}[smh]?)$/.test(value);
    case "language":
      return typeof value === "string" && /^[a-z]{2}$/.test(value) && languages.of(value) !== undefined;
    case "schedule": {
      if (typeof value !== "string" || value.length > MAX_SCHEDULE)
        return false;
      const fields = value.trim().split(/\s+/);
      return value === "" || fields.length === CRON_FIELDS.length && fields.every((field, at) => cronField(field, CRON_FIELDS[at]));
    }
    case "model":
      return modelName(value);
    case "model_list":
      return Array.isArray(value) && value.length <= MAX_LIST && value.every(modelName);
    case "variant":
      return typeof value === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(value);
    case "choice":
      return typeof value === "string" && rule.values.includes(value);
    case "removal":
      return false;
  }
};
var validValue = (key, model, value) => {
  if (model !== null || !key.map)
    return scalar(key.value, value);
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const entries = Object.entries(value);
    return entries.length > 0 && entries.length <= MAX_MAP && (key.map !== "value_or_map_with_default" || Object.hasOwn(value, "default")) && entries.every(([name, item]) => mapKey(name) && scalar(key.value, item));
  }
  return key.map !== "map" && scalar(key.value, value);
};

// service/config-patch.ts
import { isDeepStrictEqual } from "node:util";

// node_modules/jsonc-parser/lib/esm/impl/scanner.js
function createScanner(text, ignoreTrivia = false) {
  const len = text.length;
  let pos = 0, value = "", tokenOffset = 0, token = 16, lineNumber = 0, lineStartOffset = 0, tokenLineStartOffset = 0, prevTokenLineStartOffset = 0, scanError = 0;
  function scanHexDigits(count, exact) {
    let digits = 0;
    let value = 0;
    while (digits < count || !exact) {
      let ch = text.charCodeAt(pos);
      if (ch >= 48 && ch <= 57) {
        value = value * 16 + ch - 48;
      } else if (ch >= 65 && ch <= 70) {
        value = value * 16 + ch - 65 + 10;
      } else if (ch >= 97 && ch <= 102) {
        value = value * 16 + ch - 97 + 10;
      } else {
        break;
      }
      pos++;
      digits++;
    }
    if (digits < count) {
      value = -1;
    }
    return value;
  }
  function setPosition(newPosition) {
    pos = newPosition;
    value = "";
    tokenOffset = 0;
    token = 16;
    scanError = 0;
  }
  function scanNumber() {
    let start = pos;
    if (text.charCodeAt(pos) === 48) {
      pos++;
    } else {
      pos++;
      while (pos < text.length && isDigit(text.charCodeAt(pos))) {
        pos++;
      }
    }
    if (pos < text.length && text.charCodeAt(pos) === 46) {
      pos++;
      if (pos < text.length && isDigit(text.charCodeAt(pos))) {
        pos++;
        while (pos < text.length && isDigit(text.charCodeAt(pos))) {
          pos++;
        }
      } else {
        scanError = 3;
        return text.substring(start, pos);
      }
    }
    let end = pos;
    if (pos < text.length && (text.charCodeAt(pos) === 69 || text.charCodeAt(pos) === 101)) {
      pos++;
      if (pos < text.length && text.charCodeAt(pos) === 43 || text.charCodeAt(pos) === 45) {
        pos++;
      }
      if (pos < text.length && isDigit(text.charCodeAt(pos))) {
        pos++;
        while (pos < text.length && isDigit(text.charCodeAt(pos))) {
          pos++;
        }
        end = pos;
      } else {
        scanError = 3;
      }
    }
    return text.substring(start, end);
  }
  function scanString() {
    let result = "", start = pos;
    while (true) {
      if (pos >= len) {
        result += text.substring(start, pos);
        scanError = 2;
        break;
      }
      const ch = text.charCodeAt(pos);
      if (ch === 34) {
        result += text.substring(start, pos);
        pos++;
        break;
      }
      if (ch === 92) {
        result += text.substring(start, pos);
        pos++;
        if (pos >= len) {
          scanError = 2;
          break;
        }
        const ch2 = text.charCodeAt(pos++);
        switch (ch2) {
          case 34:
            result += '"';
            break;
          case 92:
            result += "\\";
            break;
          case 47:
            result += "/";
            break;
          case 98:
            result += "\b";
            break;
          case 102:
            result += "\f";
            break;
          case 110:
            result += `
`;
            break;
          case 114:
            result += "\r";
            break;
          case 116:
            result += "\t";
            break;
          case 117:
            const ch3 = scanHexDigits(4, true);
            if (ch3 >= 0) {
              result += String.fromCharCode(ch3);
            } else {
              scanError = 4;
            }
            break;
          default:
            scanError = 5;
        }
        start = pos;
        continue;
      }
      if (ch >= 0 && ch <= 31) {
        if (isLineBreak(ch)) {
          result += text.substring(start, pos);
          scanError = 2;
          break;
        } else {
          scanError = 6;
        }
      }
      pos++;
    }
    return result;
  }
  function scanNext() {
    value = "";
    scanError = 0;
    tokenOffset = pos;
    lineStartOffset = lineNumber;
    prevTokenLineStartOffset = tokenLineStartOffset;
    if (pos >= len) {
      tokenOffset = len;
      return token = 17;
    }
    let code = text.charCodeAt(pos);
    if (isWhiteSpace(code)) {
      do {
        pos++;
        value += String.fromCharCode(code);
        code = text.charCodeAt(pos);
      } while (isWhiteSpace(code));
      return token = 15;
    }
    if (isLineBreak(code)) {
      pos++;
      value += String.fromCharCode(code);
      if (code === 13 && text.charCodeAt(pos) === 10) {
        pos++;
        value += `
`;
      }
      lineNumber++;
      tokenLineStartOffset = pos;
      return token = 14;
    }
    switch (code) {
      case 123:
        pos++;
        return token = 1;
      case 125:
        pos++;
        return token = 2;
      case 91:
        pos++;
        return token = 3;
      case 93:
        pos++;
        return token = 4;
      case 58:
        pos++;
        return token = 6;
      case 44:
        pos++;
        return token = 5;
      case 34:
        pos++;
        value = scanString();
        return token = 10;
      case 47:
        const start = pos - 1;
        if (text.charCodeAt(pos + 1) === 47) {
          pos += 2;
          while (pos < len) {
            if (isLineBreak(text.charCodeAt(pos))) {
              break;
            }
            pos++;
          }
          value = text.substring(start, pos);
          return token = 12;
        }
        if (text.charCodeAt(pos + 1) === 42) {
          pos += 2;
          const safeLength = len - 1;
          let commentClosed = false;
          while (pos < safeLength) {
            const ch = text.charCodeAt(pos);
            if (ch === 42 && text.charCodeAt(pos + 1) === 47) {
              pos += 2;
              commentClosed = true;
              break;
            }
            pos++;
            if (isLineBreak(ch)) {
              if (ch === 13 && text.charCodeAt(pos) === 10) {
                pos++;
              }
              lineNumber++;
              tokenLineStartOffset = pos;
            }
          }
          if (!commentClosed) {
            pos++;
            scanError = 1;
          }
          value = text.substring(start, pos);
          return token = 13;
        }
        value += String.fromCharCode(code);
        pos++;
        return token = 16;
      case 45:
        value += String.fromCharCode(code);
        pos++;
        if (pos === len || !isDigit(text.charCodeAt(pos))) {
          return token = 16;
        }
      case 48:
      case 49:
      case 50:
      case 51:
      case 52:
      case 53:
      case 54:
      case 55:
      case 56:
      case 57:
        value += scanNumber();
        return token = 11;
      default:
        while (pos < len && isUnknownContentCharacter(code)) {
          pos++;
          code = text.charCodeAt(pos);
        }
        if (tokenOffset !== pos) {
          value = text.substring(tokenOffset, pos);
          switch (value) {
            case "true":
              return token = 8;
            case "false":
              return token = 9;
            case "null":
              return token = 7;
          }
          return token = 16;
        }
        value += String.fromCharCode(code);
        pos++;
        return token = 16;
    }
  }
  function isUnknownContentCharacter(code) {
    if (isWhiteSpace(code) || isLineBreak(code)) {
      return false;
    }
    switch (code) {
      case 125:
      case 93:
      case 123:
      case 91:
      case 34:
      case 58:
      case 44:
      case 47:
        return false;
    }
    return true;
  }
  function scanNextNonTrivia() {
    let result;
    do {
      result = scanNext();
    } while (result >= 12 && result <= 15);
    return result;
  }
  return {
    setPosition,
    getPosition: () => pos,
    scan: ignoreTrivia ? scanNextNonTrivia : scanNext,
    getToken: () => token,
    getTokenValue: () => value,
    getTokenOffset: () => tokenOffset,
    getTokenLength: () => pos - tokenOffset,
    getTokenStartLine: () => lineStartOffset,
    getTokenStartCharacter: () => tokenOffset - prevTokenLineStartOffset,
    getTokenError: () => scanError
  };
}
function isWhiteSpace(ch) {
  return ch === 32 || ch === 9;
}
function isLineBreak(ch) {
  return ch === 10 || ch === 13;
}
function isDigit(ch) {
  return ch >= 48 && ch <= 57;
}
var CharacterCodes;
(function(CharacterCodes) {
  CharacterCodes[CharacterCodes["lineFeed"] = 10] = "lineFeed";
  CharacterCodes[CharacterCodes["carriageReturn"] = 13] = "carriageReturn";
  CharacterCodes[CharacterCodes["space"] = 32] = "space";
  CharacterCodes[CharacterCodes["_0"] = 48] = "_0";
  CharacterCodes[CharacterCodes["_1"] = 49] = "_1";
  CharacterCodes[CharacterCodes["_2"] = 50] = "_2";
  CharacterCodes[CharacterCodes["_3"] = 51] = "_3";
  CharacterCodes[CharacterCodes["_4"] = 52] = "_4";
  CharacterCodes[CharacterCodes["_5"] = 53] = "_5";
  CharacterCodes[CharacterCodes["_6"] = 54] = "_6";
  CharacterCodes[CharacterCodes["_7"] = 55] = "_7";
  CharacterCodes[CharacterCodes["_8"] = 56] = "_8";
  CharacterCodes[CharacterCodes["_9"] = 57] = "_9";
  CharacterCodes[CharacterCodes["a"] = 97] = "a";
  CharacterCodes[CharacterCodes["b"] = 98] = "b";
  CharacterCodes[CharacterCodes["c"] = 99] = "c";
  CharacterCodes[CharacterCodes["d"] = 100] = "d";
  CharacterCodes[CharacterCodes["e"] = 101] = "e";
  CharacterCodes[CharacterCodes["f"] = 102] = "f";
  CharacterCodes[CharacterCodes["g"] = 103] = "g";
  CharacterCodes[CharacterCodes["h"] = 104] = "h";
  CharacterCodes[CharacterCodes["i"] = 105] = "i";
  CharacterCodes[CharacterCodes["j"] = 106] = "j";
  CharacterCodes[CharacterCodes["k"] = 107] = "k";
  CharacterCodes[CharacterCodes["l"] = 108] = "l";
  CharacterCodes[CharacterCodes["m"] = 109] = "m";
  CharacterCodes[CharacterCodes["n"] = 110] = "n";
  CharacterCodes[CharacterCodes["o"] = 111] = "o";
  CharacterCodes[CharacterCodes["p"] = 112] = "p";
  CharacterCodes[CharacterCodes["q"] = 113] = "q";
  CharacterCodes[CharacterCodes["r"] = 114] = "r";
  CharacterCodes[CharacterCodes["s"] = 115] = "s";
  CharacterCodes[CharacterCodes["t"] = 116] = "t";
  CharacterCodes[CharacterCodes["u"] = 117] = "u";
  CharacterCodes[CharacterCodes["v"] = 118] = "v";
  CharacterCodes[CharacterCodes["w"] = 119] = "w";
  CharacterCodes[CharacterCodes["x"] = 120] = "x";
  CharacterCodes[CharacterCodes["y"] = 121] = "y";
  CharacterCodes[CharacterCodes["z"] = 122] = "z";
  CharacterCodes[CharacterCodes["A"] = 65] = "A";
  CharacterCodes[CharacterCodes["B"] = 66] = "B";
  CharacterCodes[CharacterCodes["C"] = 67] = "C";
  CharacterCodes[CharacterCodes["D"] = 68] = "D";
  CharacterCodes[CharacterCodes["E"] = 69] = "E";
  CharacterCodes[CharacterCodes["F"] = 70] = "F";
  CharacterCodes[CharacterCodes["G"] = 71] = "G";
  CharacterCodes[CharacterCodes["H"] = 72] = "H";
  CharacterCodes[CharacterCodes["I"] = 73] = "I";
  CharacterCodes[CharacterCodes["J"] = 74] = "J";
  CharacterCodes[CharacterCodes["K"] = 75] = "K";
  CharacterCodes[CharacterCodes["L"] = 76] = "L";
  CharacterCodes[CharacterCodes["M"] = 77] = "M";
  CharacterCodes[CharacterCodes["N"] = 78] = "N";
  CharacterCodes[CharacterCodes["O"] = 79] = "O";
  CharacterCodes[CharacterCodes["P"] = 80] = "P";
  CharacterCodes[CharacterCodes["Q"] = 81] = "Q";
  CharacterCodes[CharacterCodes["R"] = 82] = "R";
  CharacterCodes[CharacterCodes["S"] = 83] = "S";
  CharacterCodes[CharacterCodes["T"] = 84] = "T";
  CharacterCodes[CharacterCodes["U"] = 85] = "U";
  CharacterCodes[CharacterCodes["V"] = 86] = "V";
  CharacterCodes[CharacterCodes["W"] = 87] = "W";
  CharacterCodes[CharacterCodes["X"] = 88] = "X";
  CharacterCodes[CharacterCodes["Y"] = 89] = "Y";
  CharacterCodes[CharacterCodes["Z"] = 90] = "Z";
  CharacterCodes[CharacterCodes["asterisk"] = 42] = "asterisk";
  CharacterCodes[CharacterCodes["backslash"] = 92] = "backslash";
  CharacterCodes[CharacterCodes["closeBrace"] = 125] = "closeBrace";
  CharacterCodes[CharacterCodes["closeBracket"] = 93] = "closeBracket";
  CharacterCodes[CharacterCodes["colon"] = 58] = "colon";
  CharacterCodes[CharacterCodes["comma"] = 44] = "comma";
  CharacterCodes[CharacterCodes["dot"] = 46] = "dot";
  CharacterCodes[CharacterCodes["doubleQuote"] = 34] = "doubleQuote";
  CharacterCodes[CharacterCodes["minus"] = 45] = "minus";
  CharacterCodes[CharacterCodes["openBrace"] = 123] = "openBrace";
  CharacterCodes[CharacterCodes["openBracket"] = 91] = "openBracket";
  CharacterCodes[CharacterCodes["plus"] = 43] = "plus";
  CharacterCodes[CharacterCodes["slash"] = 47] = "slash";
  CharacterCodes[CharacterCodes["formFeed"] = 12] = "formFeed";
  CharacterCodes[CharacterCodes["tab"] = 9] = "tab";
})(CharacterCodes || (CharacterCodes = {}));

// node_modules/jsonc-parser/lib/esm/impl/string-intern.js
var cachedSpaces = new Array(20).fill(0).map((_, index) => {
  return " ".repeat(index);
});
var maxCachedValues = 200;
var cachedBreakLinesWithSpaces = {
  " ": {
    "\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `
` + " ".repeat(index);
    }),
    "\r": new Array(maxCachedValues).fill(0).map((_, index) => {
      return "\r" + " ".repeat(index);
    }),
    "\r\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `\r
` + " ".repeat(index);
    })
  },
  "\t": {
    "\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `
` + "\t".repeat(index);
    }),
    "\r": new Array(maxCachedValues).fill(0).map((_, index) => {
      return "\r" + "\t".repeat(index);
    }),
    "\r\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `\r
` + "\t".repeat(index);
    })
  }
};

// node_modules/jsonc-parser/lib/esm/impl/parser.js
var ParseOptions;
(function(ParseOptions) {
  ParseOptions.DEFAULT = {
    allowTrailingComma: false
  };
})(ParseOptions || (ParseOptions = {}));
function parseTree(text, errors = [], options = ParseOptions.DEFAULT) {
  let currentParent = { type: "array", offset: -1, length: -1, children: [], parent: undefined };
  function ensurePropertyComplete(endOffset) {
    if (currentParent.type === "property") {
      currentParent.length = endOffset - currentParent.offset;
      currentParent = currentParent.parent;
    }
  }
  function onValue(valueNode) {
    currentParent.children.push(valueNode);
    return valueNode;
  }
  const visitor = {
    onObjectBegin: (offset) => {
      currentParent = onValue({ type: "object", offset, length: -1, parent: currentParent, children: [] });
    },
    onObjectProperty: (name, offset, length) => {
      currentParent = onValue({ type: "property", offset, length: -1, parent: currentParent, children: [] });
      currentParent.children.push({ type: "string", value: name, offset, length, parent: currentParent });
    },
    onObjectEnd: (offset, length) => {
      ensurePropertyComplete(offset + length);
      currentParent.length = offset + length - currentParent.offset;
      currentParent = currentParent.parent;
      ensurePropertyComplete(offset + length);
    },
    onArrayBegin: (offset, length) => {
      currentParent = onValue({ type: "array", offset, length: -1, parent: currentParent, children: [] });
    },
    onArrayEnd: (offset, length) => {
      currentParent.length = offset + length - currentParent.offset;
      currentParent = currentParent.parent;
      ensurePropertyComplete(offset + length);
    },
    onLiteralValue: (value, offset, length) => {
      onValue({ type: getNodeType(value), offset, length, parent: currentParent, value });
      ensurePropertyComplete(offset + length);
    },
    onSeparator: (sep, offset, length) => {
      if (currentParent.type === "property") {
        if (sep === ":") {
          currentParent.colonOffset = offset;
        } else if (sep === ",") {
          ensurePropertyComplete(offset);
        }
      }
    },
    onError: (error, offset, length) => {
      errors.push({ error, offset, length });
    }
  };
  visit(text, visitor, options);
  const result = currentParent.children[0];
  if (result) {
    delete result.parent;
  }
  return result;
}
function visit(text, visitor, options = ParseOptions.DEFAULT) {
  const _scanner = createScanner(text, false);
  const _jsonPath = [];
  let suppressedCallbacks = 0;
  function toNoArgVisit(visitFunction) {
    return visitFunction ? () => suppressedCallbacks === 0 && visitFunction(_scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter()) : () => true;
  }
  function toOneArgVisit(visitFunction) {
    return visitFunction ? (arg) => suppressedCallbacks === 0 && visitFunction(arg, _scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter()) : () => true;
  }
  function toOneArgVisitWithPath(visitFunction) {
    return visitFunction ? (arg) => suppressedCallbacks === 0 && visitFunction(arg, _scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter(), () => _jsonPath.slice()) : () => true;
  }
  function toBeginVisit(visitFunction) {
    return visitFunction ? () => {
      if (suppressedCallbacks > 0) {
        suppressedCallbacks++;
      } else {
        let cbReturn = visitFunction(_scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter(), () => _jsonPath.slice());
        if (cbReturn === false) {
          suppressedCallbacks = 1;
        }
      }
    } : () => true;
  }
  function toEndVisit(visitFunction) {
    return visitFunction ? () => {
      if (suppressedCallbacks > 0) {
        suppressedCallbacks--;
      }
      if (suppressedCallbacks === 0) {
        visitFunction(_scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter());
      }
    } : () => true;
  }
  const onObjectBegin = toBeginVisit(visitor.onObjectBegin), onObjectProperty = toOneArgVisitWithPath(visitor.onObjectProperty), onObjectEnd = toEndVisit(visitor.onObjectEnd), onArrayBegin = toBeginVisit(visitor.onArrayBegin), onArrayEnd = toEndVisit(visitor.onArrayEnd), onLiteralValue = toOneArgVisitWithPath(visitor.onLiteralValue), onSeparator = toOneArgVisit(visitor.onSeparator), onComment = toNoArgVisit(visitor.onComment), onError = toOneArgVisit(visitor.onError);
  const disallowComments = options && options.disallowComments;
  const allowTrailingComma = options && options.allowTrailingComma;
  function scanNext() {
    while (true) {
      const token = _scanner.scan();
      switch (_scanner.getTokenError()) {
        case 4:
          handleError(14);
          break;
        case 5:
          handleError(15);
          break;
        case 3:
          handleError(13);
          break;
        case 1:
          if (!disallowComments) {
            handleError(11);
          }
          break;
        case 2:
          handleError(12);
          break;
        case 6:
          handleError(16);
          break;
      }
      switch (token) {
        case 12:
        case 13:
          if (disallowComments) {
            handleError(10);
          } else {
            onComment();
          }
          break;
        case 16:
          handleError(1);
          break;
        case 15:
        case 14:
          break;
        default:
          return token;
      }
    }
  }
  function handleError(error, skipUntilAfter = [], skipUntil = []) {
    onError(error);
    if (skipUntilAfter.length + skipUntil.length > 0) {
      let token = _scanner.getToken();
      while (token !== 17) {
        if (skipUntilAfter.indexOf(token) !== -1) {
          scanNext();
          break;
        } else if (skipUntil.indexOf(token) !== -1) {
          break;
        }
        token = scanNext();
      }
    }
  }
  function parseString(isValue) {
    const value = _scanner.getTokenValue();
    if (isValue) {
      onLiteralValue(value);
    } else {
      onObjectProperty(value);
      _jsonPath.push(value);
    }
    scanNext();
    return true;
  }
  function parseLiteral() {
    switch (_scanner.getToken()) {
      case 11:
        const tokenValue = _scanner.getTokenValue();
        let value = Number(tokenValue);
        if (isNaN(value)) {
          handleError(2);
          value = 0;
        }
        onLiteralValue(value);
        break;
      case 7:
        onLiteralValue(null);
        break;
      case 8:
        onLiteralValue(true);
        break;
      case 9:
        onLiteralValue(false);
        break;
      default:
        return false;
    }
    scanNext();
    return true;
  }
  function parseProperty() {
    if (_scanner.getToken() !== 10) {
      handleError(3, [], [2, 5]);
      return false;
    }
    parseString(false);
    if (_scanner.getToken() === 6) {
      onSeparator(":");
      scanNext();
      if (!parseValue()) {
        handleError(4, [], [2, 5]);
      }
    } else {
      handleError(5, [], [2, 5]);
    }
    _jsonPath.pop();
    return true;
  }
  function parseObject() {
    onObjectBegin();
    scanNext();
    let needsComma = false;
    while (_scanner.getToken() !== 2 && _scanner.getToken() !== 17) {
      if (_scanner.getToken() === 5) {
        if (!needsComma) {
          handleError(4, [], []);
        }
        onSeparator(",");
        scanNext();
        if (_scanner.getToken() === 2 && allowTrailingComma) {
          break;
        }
      } else if (needsComma) {
        handleError(6, [], []);
      }
      if (!parseProperty()) {
        handleError(4, [], [2, 5]);
      }
      needsComma = true;
    }
    onObjectEnd();
    if (_scanner.getToken() !== 2) {
      handleError(7, [2], []);
    } else {
      scanNext();
    }
    return true;
  }
  function parseArray() {
    onArrayBegin();
    scanNext();
    let isFirstElement = true;
    let needsComma = false;
    while (_scanner.getToken() !== 4 && _scanner.getToken() !== 17) {
      if (_scanner.getToken() === 5) {
        if (!needsComma) {
          handleError(4, [], []);
        }
        onSeparator(",");
        scanNext();
        if (_scanner.getToken() === 4 && allowTrailingComma) {
          break;
        }
      } else if (needsComma) {
        handleError(6, [], []);
      }
      if (isFirstElement) {
        _jsonPath.push(0);
        isFirstElement = false;
      } else {
        _jsonPath[_jsonPath.length - 1]++;
      }
      if (!parseValue()) {
        handleError(4, [], [4, 5]);
      }
      needsComma = true;
    }
    onArrayEnd();
    if (!isFirstElement) {
      _jsonPath.pop();
    }
    if (_scanner.getToken() !== 4) {
      handleError(8, [4], []);
    } else {
      scanNext();
    }
    return true;
  }
  function parseValue() {
    switch (_scanner.getToken()) {
      case 3:
        return parseArray();
      case 1:
        return parseObject();
      case 10:
        return parseString(true);
      default:
        return parseLiteral();
    }
  }
  scanNext();
  if (_scanner.getToken() === 17) {
    if (options.allowEmptyContent) {
      return true;
    }
    handleError(4, [], []);
    return false;
  }
  if (!parseValue()) {
    handleError(4, [], []);
    return false;
  }
  if (_scanner.getToken() !== 17) {
    handleError(9, [], []);
  }
  return true;
}
function getNodeType(value) {
  switch (typeof value) {
    case "boolean":
      return "boolean";
    case "number":
      return "number";
    case "string":
      return "string";
    case "object": {
      if (!value) {
        return "null";
      } else if (Array.isArray(value)) {
        return "array";
      }
      return "object";
    }
    default:
      return "null";
  }
}

// node_modules/jsonc-parser/lib/esm/main.js
var createScanner2 = createScanner;
var ScanError;
(function(ScanError) {
  ScanError[ScanError["None"] = 0] = "None";
  ScanError[ScanError["UnexpectedEndOfComment"] = 1] = "UnexpectedEndOfComment";
  ScanError[ScanError["UnexpectedEndOfString"] = 2] = "UnexpectedEndOfString";
  ScanError[ScanError["UnexpectedEndOfNumber"] = 3] = "UnexpectedEndOfNumber";
  ScanError[ScanError["InvalidUnicode"] = 4] = "InvalidUnicode";
  ScanError[ScanError["InvalidEscapeCharacter"] = 5] = "InvalidEscapeCharacter";
  ScanError[ScanError["InvalidCharacter"] = 6] = "InvalidCharacter";
})(ScanError || (ScanError = {}));
var SyntaxKind;
(function(SyntaxKind) {
  SyntaxKind[SyntaxKind["OpenBraceToken"] = 1] = "OpenBraceToken";
  SyntaxKind[SyntaxKind["CloseBraceToken"] = 2] = "CloseBraceToken";
  SyntaxKind[SyntaxKind["OpenBracketToken"] = 3] = "OpenBracketToken";
  SyntaxKind[SyntaxKind["CloseBracketToken"] = 4] = "CloseBracketToken";
  SyntaxKind[SyntaxKind["CommaToken"] = 5] = "CommaToken";
  SyntaxKind[SyntaxKind["ColonToken"] = 6] = "ColonToken";
  SyntaxKind[SyntaxKind["NullKeyword"] = 7] = "NullKeyword";
  SyntaxKind[SyntaxKind["TrueKeyword"] = 8] = "TrueKeyword";
  SyntaxKind[SyntaxKind["FalseKeyword"] = 9] = "FalseKeyword";
  SyntaxKind[SyntaxKind["StringLiteral"] = 10] = "StringLiteral";
  SyntaxKind[SyntaxKind["NumericLiteral"] = 11] = "NumericLiteral";
  SyntaxKind[SyntaxKind["LineCommentTrivia"] = 12] = "LineCommentTrivia";
  SyntaxKind[SyntaxKind["BlockCommentTrivia"] = 13] = "BlockCommentTrivia";
  SyntaxKind[SyntaxKind["LineBreakTrivia"] = 14] = "LineBreakTrivia";
  SyntaxKind[SyntaxKind["Trivia"] = 15] = "Trivia";
  SyntaxKind[SyntaxKind["Unknown"] = 16] = "Unknown";
  SyntaxKind[SyntaxKind["EOF"] = 17] = "EOF";
})(SyntaxKind || (SyntaxKind = {}));
var parseTree2 = parseTree;
var ParseErrorCode;
(function(ParseErrorCode) {
  ParseErrorCode[ParseErrorCode["InvalidSymbol"] = 1] = "InvalidSymbol";
  ParseErrorCode[ParseErrorCode["InvalidNumberFormat"] = 2] = "InvalidNumberFormat";
  ParseErrorCode[ParseErrorCode["PropertyNameExpected"] = 3] = "PropertyNameExpected";
  ParseErrorCode[ParseErrorCode["ValueExpected"] = 4] = "ValueExpected";
  ParseErrorCode[ParseErrorCode["ColonExpected"] = 5] = "ColonExpected";
  ParseErrorCode[ParseErrorCode["CommaExpected"] = 6] = "CommaExpected";
  ParseErrorCode[ParseErrorCode["CloseBraceExpected"] = 7] = "CloseBraceExpected";
  ParseErrorCode[ParseErrorCode["CloseBracketExpected"] = 8] = "CloseBracketExpected";
  ParseErrorCode[ParseErrorCode["EndOfFileExpected"] = 9] = "EndOfFileExpected";
  ParseErrorCode[ParseErrorCode["InvalidCommentToken"] = 10] = "InvalidCommentToken";
  ParseErrorCode[ParseErrorCode["UnexpectedEndOfComment"] = 11] = "UnexpectedEndOfComment";
  ParseErrorCode[ParseErrorCode["UnexpectedEndOfString"] = 12] = "UnexpectedEndOfString";
  ParseErrorCode[ParseErrorCode["UnexpectedEndOfNumber"] = 13] = "UnexpectedEndOfNumber";
  ParseErrorCode[ParseErrorCode["InvalidUnicode"] = 14] = "InvalidUnicode";
  ParseErrorCode[ParseErrorCode["InvalidEscapeCharacter"] = 15] = "InvalidEscapeCharacter";
  ParseErrorCode[ParseErrorCode["InvalidCharacter"] = 16] = "InvalidCharacter";
})(ParseErrorCode || (ParseErrorCode = {}));

// service/config-patch.ts
var isPlainObject3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var styleOf = (text) => ({ eol: text.includes(`\r
`) ? `\r
` : `
`, unit: /\n([ \t]+)"/.exec(text)?.[1] ?? "  " });
var render = (value, indent, style) => {
  if (indent === null || !isPlainObject3(value) || !Object.keys(value).length)
    return JSON.stringify(value);
  const inner = indent + style.unit;
  const lines = Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${render(item, inner, style)}`);
  return `{${style.eol}${lines.join(`,${style.eol}`)}${style.eol}${indent}}`;
};
var lineStart = (text, offset) => text.lastIndexOf(`
`, offset - 1) + 1;
var ownLine = (text, offset) => {
  const before = text.slice(lineStart(text, offset), offset);
  return /^[ \t]*$/.test(before) ? before : null;
};
var commaAfter = (text, offset) => {
  const scanner = createScanner2(text, true);
  scanner.setPosition(offset);
  scanner.scan();
  return text[scanner.getTokenOffset()] === "," ? scanner.getTokenOffset() : null;
};
var end = (node) => node.offset + node.length;
var commentsIn = (text, from, to) => {
  const scanner = createScanner2(text.slice(from, to), false);
  const found = [];
  for (scanner.scan();scanner.getTokenLength(); scanner.scan()) {
    const token = text.slice(from, to).slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength());
    if (token.startsWith("//") || token.startsWith("/*"))
      found.push(token);
  }
  return found;
};
var splice = (text, from, to, insert) => text.slice(0, from) + insert + text.slice(to);
var addProperty = (text, object, key, value, style) => {
  const open = object.offset;
  const close = end(object) - 1;
  const last = object.children?.at(-1);
  const comma = last ? commaAfter(text, end(last)) : null;
  const closing = ownLine(text, close);
  if (closing !== null && lineStart(text, close) > open) {
    const indent = (last ? ownLine(text, last.offset) : null) ?? closing + style.unit;
    const line = `${indent}${JSON.stringify(key)}: ${render(value, indent, style)}${comma === null ? "" : ","}${style.eol}`;
    const added = splice(text, lineStart(text, close), lineStart(text, close), line);
    return last && comma === null ? splice(added, end(last), end(last), ",") : added;
  }
  const property = `${JSON.stringify(key)}: ${render(value, null, style)}`;
  if (!last)
    return splice(text, close, close, `${/\s$/.test(text.slice(0, close)) ? "" : " "}${property} `);
  return comma === null ? splice(text, end(last), end(last), `, ${property}`) : splice(text, comma + 1, comma + 1, ` ${property},`);
};
var removeProperty = (text, object, property, style) => {
  const properties = object.children;
  const index = properties.indexOf(property);
  let from = property.offset;
  let to = end(property);
  let result = text;
  const comma = commaAfter(text, to);
  const [name, value] = property.children;
  const kept = [...commentsIn(text, end(name), value.offset), ...comma === null ? [] : commentsIn(text, to, comma)];
  if (comma !== null) {
    to = comma + 1;
  } else if (index > 0) {
    const before = commaAfter(text, end(properties[index - 1]));
    result = splice(result, before, before + 1, "");
    from -= 1;
    to -= 1;
  }
  const start = lineStart(result, from);
  if (kept.length) {
    const open = kept.at(-1).startsWith("//") ? `${style.eol}${/^[ \t]*/.exec(result.slice(start))[0]}` : "";
    return splice(result, from, to, `${kept.map((comment) => comment.startsWith("//") ? `${comment}${style.eol}` : comment).join(" ").trimEnd()}${open}`);
  }
  const newline = result.indexOf(`
`, to);
  const rest = result.slice(to, newline < 0 ? result.length : newline);
  if (ownLine(result, from) !== null) {
    return /^\s*$/.test(rest) ? splice(result, start, newline < 0 ? result.length : newline + 1, "") : splice(result, from, to, "");
  }
  if (comma !== null)
    return splice(result, from, to + /^[ \t]*/.exec(rest)[0].length, "");
  let back = from;
  while (result[back - 1] === " " || result[back - 1] === "\t")
    back -= 1;
  return splice(result, back, to, "");
};
var follow = (text, path) => {
  const root = parseTree2(text, [], { allowTrailingComma: true });
  const found = { objects: [], properties: [] };
  let node = root;
  for (const name of path) {
    if (node?.type !== "object")
      return "shape_mismatch";
    found.objects.push(node);
    const matches = (node.children ?? []).filter((property) => property.children?.[0]?.value === name);
    if (matches.length > 1)
      return "duplicate_key";
    if (!matches.length)
      return found;
    found.properties.push(matches[0]);
    node = matches[0].children[1];
  }
  return found;
};
var valueAt = (config, path) => path.reduce((node, name) => isPlainObject3(node) && Object.hasOwn(node, name) ? node[name] : undefined, config);
var bare = (text, object) => !object.children?.length && /^\s*$/.test(text.slice(object.offset + 1, end(object) - 1));
var apply = (text, change, current, style, keep) => {
  const { path } = change;
  const found = follow(text, path);
  if (typeof found === "string")
    return found;
  const depth = found.properties.length;
  if ("remove" in change) {
    if (depth < path.length)
      return text;
    let result = text;
    for (let level = path.length;level > 0; level -= 1) {
      const at = follow(result, path.slice(0, level));
      if (typeof at === "string")
        return at;
      if (level < path.length && (!bare(result, at.properties.at(-1).children[1]) || level === 1 && keep.includes(path[0])))
        break;
      result = removeProperty(result, at.objects.at(-1), at.properties.at(-1), style);
    }
    return result;
  }
  if (depth < path.length) {
    const value = path.slice(depth + 1).reduceRight((inner, name) => ({ [name]: inner }), change.value);
    return addProperty(text, found.objects[depth], path[depth], value, style);
  }
  const before = valueAt(current, path);
  if (isDeepStrictEqual(before, change.value))
    return text;
  if (isPlainObject3(before) && isPlainObject3(change.value))
    return "shape_mismatch";
  const node = found.properties.at(-1).children[1];
  const parent = found.objects.at(-1);
  const multiline = text.slice(parent.offset, end(parent)).includes(`
`);
  const line = text.slice(lineStart(text, node.offset), node.offset);
  return splice(text, node.offset, end(node), render(change.value, multiline ? /^[ \t]*/.exec(line)[0] : null, style));
};
var patchConfig = (text, parse, changes, keep = []) => {
  const style = styleOf(text);
  let result = text;
  for (const change of changes) {
    const next = apply(result, change, parse(result), style, keep);
    if (next === "duplicate_key" || next === "shape_mismatch")
      return { code: next };
    result = next;
  }
  return { text: result };
};
var pruned = (value) => {
  if (!isPlainObject3(value))
    return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, pruned(item)]).filter(([, item]) => !isPlainObject3(item) || Object.keys(item).length > 0));
};
var onlyChanged = (before, after, changes) => {
  const expected = structuredClone(before);
  for (const change of changes) {
    let node = expected;
    for (const name of change.path.slice(0, -1)) {
      if (!Object.hasOwn(node, name))
        node[name] = {};
      node = node[name];
    }
    const name = change.path.at(-1);
    if ("remove" in change)
      delete node[name];
    else
      node[name] = change.value;
  }
  return isDeepStrictEqual(pruned(expected), pruned(after));
};

// service/config-writer.ts
import { createHash as createHash5, createHmac as createHmac2, randomBytes as randomBytes2 } from "node:crypto";
import { constants as constants3 } from "node:fs";
import fs6 from "node:fs/promises";
import os3 from "node:os";
import path8 from "node:path";
var MAX_FILE_BYTES2 = 256 * 1024;
var MAX_CHANGES2 = 100;
var MAX_PATH_PARTS = 8;
var BACKUPS = 5;
var STALE_TEMPORARY_MS = 5 * 60000;
var TEMPORARY_END = /^[0-9a-f]{16}\.openchamber-tmp$/;
var serviceToken2 = process.env.OPENCHAMBER_SERVICE_TOKEN;
var TOKEN_KEY = serviceToken2 ? createHmac2("sha256", serviceToken2).update("magic-context-config").digest() : randomBytes2(32);

class Refusal extends Error {
  code;
  constructor(code) {
    super(code);
    this.code = code;
  }
}
var errno = (error) => error.code;
var entry = async (file) => {
  try {
    return await fs6.lstat(file);
  } catch (error) {
    if (errno(error) === "ENOENT" || errno(error) === "ENOTDIR")
      return null;
    throw new Refusal("unreadable");
  }
};
var legacyFiles = (target) => {
  const folders = target.scope === "project" ? [target.directory, path8.join(target.directory, ".opencode"), path8.join(target.directory, ".pi")] : [path8.join(path8.dirname(path8.dirname(target.path)), "opencode"), path8.join(target.home ?? os3.homedir(), ".pi", "agent")];
  return folders.flatMap((folder) => ["magic-context.jsonc", "magic-context.json"].map((name) => path8.join(folder, name)));
};
var locate = async (target) => {
  let jsonc;
  if (target.scope === "project") {
    if (!path8.isAbsolute(target.directory) || !await fs6.stat(target.directory).then((info) => info.isDirectory(), () => false)) {
      throw new Refusal("invalid_request");
    }
    const folder = path8.join(target.directory, ".cortexkit");
    const info = await entry(folder);
    if (info?.isSymbolicLink())
      throw new Refusal("link_refused");
    if (info && !info.isDirectory())
      throw new Refusal("unreadable");
    jsonc = path8.join(folder, "magic-context.jsonc");
  } else {
    if (!path8.isAbsolute(target.path) || !target.path.endsWith(".jsonc"))
      throw new Refusal("invalid_request");
    jsonc = target.path;
  }
  for (const file of [jsonc, jsonc.slice(0, -1)]) {
    const info = await entry(file);
    if (!info)
      continue;
    if (target.scope === "project" && info.isSymbolicLink())
      throw new Refusal("link_refused");
    try {
      return { file, real: await fs6.realpath(file), exists: true };
    } catch {
      throw new Refusal("link_refused");
    }
  }
  for (const file of legacyFiles(target)) {
    if (await fs6.stat(file).then(() => true, () => false))
      throw new Refusal("legacy_config");
  }
  return { file: jsonc, real: jsonc, exists: false };
};
var load = async (target) => {
  const located = await locate(target);
  let bytes = null;
  let mode = 384;
  if (located.exists) {
    let handle = null;
    try {
      handle = await fs6.open(located.real, constants3.O_RDONLY | constants3.O_NONBLOCK | constants3.O_NOFOLLOW);
      const info = await handle.stat();
      if (!info.isFile())
        throw new Refusal("unreadable");
      const buffer = Buffer.alloc(MAX_FILE_BYTES2 + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
        if (!bytesRead)
          break;
        length += bytesRead;
      }
      if (length > MAX_FILE_BYTES2)
        throw new Refusal("too_large");
      bytes = buffer.subarray(0, length);
      mode = info.mode & 511;
    } catch (error) {
      throw error instanceof Refusal ? error : new Refusal("unreadable");
    } finally {
      await handle?.close().catch(() => {
        return;
      });
    }
  }
  const token = createHmac2("sha256", TOKEN_KEY).update(JSON.stringify([located.file, located.real, bytes !== null])).update(bytes ?? "").digest("base64url");
  return { ...located, bytes, mode, token };
};
var isRecord3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var validForm = (change) => isRecord3(change) && Array.isArray(change.path) && change.path.length > 0 && change.path.length <= MAX_PATH_PARTS && change.path.every((part) => typeof part === "string") && (Object.hasOwn(change, "value") ? !Object.hasOwn(change, "remove") : change.remove === true);
var check = ({ target, token, changes, backupDir }) => {
  if (typeof token !== "string" || typeof backupDir !== "string" || !path8.isAbsolute(backupDir) || !(target?.scope === "user" ? typeof target.path === "string" : target?.scope === "project" && typeof target.directory === "string") || !Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES2 || !changes.every(validForm)) {
    throw new Refusal("invalid_request");
  }
  const names = changes.map((change) => JSON.stringify(change.path).slice(0, -1));
  if (names.some((name, at) => names.some((other, index) => index !== at && (other === name || other.startsWith(`${name},`))))) {
    throw new Refusal("invalid_request");
  }
  const found = changes.map((change) => ({ change, permitted: permittedKey(target.scope, change.path) }));
  if (found.some(({ permitted }) => !permitted))
    throw new Refusal("key_refused");
  const keys = found.map(({ permitted }) => permitted.key.key);
  if (keys.includes("dreamer.enabled") && !keys.includes("dreamer.disable"))
    throw new Refusal("key_refused");
  for (const { change, permitted } of found) {
    if (!("remove" in change) && !validValue(permitted.key, permitted.model, change.value))
      throw new Refusal("value_refused");
  }
};
var decode2 = (bytes) => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Refusal("unparsable");
  }
};
var patched = (source, target, changes, keep) => {
  const original = source.bytes ? decode2(source.bytes) : `{
}
`;
  const mark = original.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = original.slice(mark.length);
  const before = parseJsonc(text);
  if (!before)
    throw new Refusal("unparsable");
  const result = patchConfig(text, parseJsonc, changes, target.scope === "user" ? ["dreamer"] : keep);
  if ("code" in result)
    throw new Refusal(result.code);
  if (result.text === text)
    return null;
  const after = parseJsonc(result.text);
  if (!after || !onlyChanged(before, after, changes))
    throw new Refusal("write_failed");
  for (const change of changes) {
    const { key, model } = permittedKey(target.scope, change.path);
    if (key.map !== "value_or_map_with_default")
      continue;
    const map = (model === null ? change.path : change.path.slice(0, -1)).reduce((node, name) => isRecord3(node) ? node[name] : undefined, after);
    if (isRecord3(map) && !Object.hasOwn(map, "default"))
      throw new Refusal("value_refused");
  }
  if (Buffer.byteLength(mark + result.text) > MAX_FILE_BYTES2)
    throw new Refusal("too_large");
  return mark + result.text;
};
var create = async (file, content, mode) => {
  const handle = await fs6.open(file, "wx", 384);
  try {
    await handle.writeFile(content);
    await handle.chmod(mode);
    await handle.sync();
  } catch (error) {
    await fs6.rm(file, { force: true });
    throw error;
  } finally {
    await handle.close();
  }
};
var sequence = 0;
var backupPrefix = (file) => `${createHash5("sha256").update(file).digest("hex").slice(0, 16)}-`;
var within = (directory, folder) => {
  const relative = path8.relative(directory, folder);
  return relative !== ".." && !relative.startsWith(`..${path8.sep}`) && !path8.isAbsolute(relative);
};
var backUp = async (source, target, folder) => {
  try {
    const made = await fs6.mkdir(folder, { recursive: true, mode: 448 });
    if (!(await fs6.lstat(folder)).isDirectory())
      throw new Error("not a folder");
    if (target.scope === "project" && within(await fs6.realpath(target.directory), await fs6.realpath(folder))) {
      for (let at = path8.resolve(folder);made && at.length >= made.length; at = path8.dirname(at))
        await fs6.rmdir(at);
      throw new Error("inside the project");
    }
    await fs6.chmod(folder, 448);
    sequence += 1;
    const name = `${backupPrefix(source.file)}${String(Date.now()).padStart(15, "0")}-${String(sequence).padStart(9, "0")}-${randomBytes2(4).toString("hex")}.bak`;
    await create(path8.join(folder, name), source.bytes, 384);
    return path8.join(folder, name);
  } catch {
    throw new Refusal("backup_failed");
  }
};
var prune = async (file, made) => {
  const folder = path8.dirname(made);
  const others = (await fs6.readdir(folder)).filter((name) => name.startsWith(backupPrefix(file)) && name !== path8.basename(made)).sort();
  await Promise.all(others.slice(0, Math.max(0, others.length - (BACKUPS - 1))).map((name) => fs6.rm(path8.join(folder, name), { force: true })));
};
var removeStale = async (file) => {
  const prefix = `.${path8.basename(file)}.`;
  for (const name of await fs6.readdir(path8.dirname(file))) {
    if (!name.startsWith(prefix) || !TEMPORARY_END.test(name.slice(prefix.length)))
      continue;
    const found = path8.join(path8.dirname(file), name);
    const info = await fs6.lstat(found);
    if (info.isFile() && Date.now() - info.mtimeMs > STALE_TEMPORARY_MS)
      await fs6.rm(found, { force: true });
  }
};
var replace = async (request, hooks) => {
  const { target, token, changes, backupDir, keep = [] } = request;
  const source = await load(target);
  if (source.token !== token)
    return "changed";
  if (!source.exists && changes.every((change) => ("remove" in change)))
    return "unchanged";
  const text = patched(source, target, changes, keep);
  if (text === null)
    return "unchanged";
  const backup = source.exists ? await backUp(source, target, backupDir) : null;
  const folder = path8.dirname(source.real);
  await removeStale(source.real).catch(() => {
    return;
  });
  const temporary = path8.join(folder, `.${path8.basename(source.real)}.${randomBytes2(8).toString("hex")}.openchamber-tmp`);
  let written = false;
  try {
    if (!source.exists)
      await fs6.mkdir(folder, { recursive: true, ...target.scope === "user" ? { mode: 448 } : {} });
    await create(temporary, text, target.scope === "user" ? 384 : source.mode);
    await hooks.beforeRename?.();
    const now = await load(target).catch(() => null);
    if (now?.token !== token)
      return "changed";
    if (source.exists) {
      await fs6.rename(temporary, source.real);
    } else {
      try {
        await fs6.link(temporary, source.real);
      } catch (error) {
        if (errno(error) === "EEXIST")
          return "changed";
        throw error;
      }
    }
    written = true;
  } finally {
    await fs6.rm(temporary, { force: true }).catch(() => {
      return;
    });
    if (!written && backup)
      await fs6.rm(backup, { force: true }).catch(() => {
        return;
      });
  }
  if (backup)
    await prune(source.file, backup).catch(() => {
      return;
    });
  return "written";
};
var refusal = (error, otherwise) => error instanceof Refusal ? error.code : otherwise;
var configToken = async (target) => {
  try {
    return { code: "ok", token: (await load(target)).token };
  } catch (error) {
    return { code: refusal(error, "unreadable") };
  }
};
var queue = Promise.resolve();
var writeConfig = async (request, hooks = {}) => {
  try {
    check(request);
  } catch (error) {
    return { code: refusal(error, "invalid_request") };
  }
  const result = queue.then(() => replace(request, hooks)).catch((error) => refusal(error, error instanceof RangeError ? "unparsable" : "write_failed"));
  queue = result;
  return { code: await result };
};

// service/dashboard-write.ts
var TESTED_SCHEMAS = [95];
var FORK_VERSIONS = 1e4;
var OLDEST_SQLITE = [3, 51, 3];
var BUSY_WAIT_MS2 = 200;
var SQLITE_BUSY2 = 5;
var SQLITE_LOCKED = 6;

class WriteRefused extends Error {
  code;
  constructor(code) {
    super(code);
    this.code = code;
  }
}
var checkText = ({ stored, next, limit }) => {
  const partial = stored !== null && (redactSecretText(stored) !== stored || [...stored].length > limit);
  if (partial || /<(?:REDACTED|[A-Z0-9_]+_REDACTED)/.test(next))
    throw new WriteRefused("text-not-editable");
};
var sqliteSupported = (version) => {
  const parts = version.split(".").map(Number);
  for (const [at, least] of OLDEST_SQLITE.entries()) {
    if (parts[at] !== least)
      return (parts[at] ?? 0) > least;
  }
  return true;
};
var FORBIDDEN = /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|;)*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE|ATTACH|DETACH|PRAGMA|VACUUM)\b/i;
var statementsOf = (database) => {
  let failed = null;
  const check = () => {
    if (failed)
      throw isDuplicate(failed.error) ? new WriteRefused("write-failed") : failed.error;
  };
  const run = (sql, use) => {
    check();
    try {
      if (FORBIDDEN.test(sql))
        throw new Error("A write cannot control its transaction");
      return use(database.prepare(sql));
    } catch (error) {
      failed = { error };
      throw error;
    }
  };
  return {
    check,
    statements: {
      get: (sql, ...values) => run(sql, (statement) => statement.get(...values)),
      all: (sql, ...values) => run(sql, (statement) => statement.all(...values)),
      run: (sql, ...values) => {
        run(sql, (statement) => statement.run(...values));
      }
    }
  };
};
var checkSchema = (database, tables) => {
  const columnsOf = (table) => new Set(database.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((row) => row.name));
  const needed = {
    ...tables,
    schema_migrations: ["version"],
    authority_managed: ["project_path"],
    authority_repair_pending: ["project_path"],
    session_projects: ["session_id", "project_path"]
  };
  for (const [table, columns] of Object.entries(needed)) {
    const found = columnsOf(table);
    if (!columns.every((column) => found.has(column)))
      throw new WriteRefused("schema-unsupported");
  }
  const { version } = database.prepare("SELECT MAX(version) AS version FROM schema_migrations WHERE version < ?").get(FORK_VERSIONS);
  if (!TESTED_SCHEMAS.includes(Number(version)))
    throw new WriteRefused("schema-unsupported");
};
var checkManaged = (database, { projects, sessions = [] }) => {
  const ofSession = database.prepare("SELECT project_path FROM session_projects WHERE session_id = ?");
  const managed = database.prepare("SELECT 1 FROM authority_managed WHERE project_path = ? UNION ALL SELECT 1 FROM authority_repair_pending WHERE project_path = ?");
  const stored = [...projects, ...sessions.flatMap((session) => ofSession.all(session).map((row) => String(row.project_path ?? "")))];
  for (const project of stored.flatMap((path) => path ? [path, identityOf(path)] : [])) {
    if (managed.get(project, project))
      throw new WriteRefused("managed-project");
  }
};
var isDuplicate = (error) => [2067, 1555].includes(error.errcode ?? 0);
var refusalOf = (error) => {
  if (error instanceof WriteRefused)
    return error;
  const { errcode, message } = error;
  if (isDuplicate(error))
    return new WriteRefused("duplicate");
  const primary = (errcode ?? 0) & 255;
  if (primary === SQLITE_BUSY2 || primary === SQLITE_LOCKED)
    return new WriteRefused("busy");
  if (message?.includes("managed by the Rust module"))
    return new WriteRefused("managed-project");
  return new WriteRefused("write-failed");
};
var synchronous = (value) => {
  if (typeof value?.then === "function") {
    value.catch(() => {
      return;
    });
    throw new Error("A write cannot wait");
  }
  return value;
};
var openForWrite = async (filePath) => {
  const sqlite = await loadSqlite();
  if (!sqlite)
    throw new WriteRefused("sqlite-unsupported");
  const state = await fileState(filePath);
  if (state !== "ready")
    throw new WriteRefused(state === "missing" ? "database-missing" : "unavailable");
  return new sqlite.DatabaseSync(filePath);
};
var runDataWrite = async ({ name, write, input, paths, recovery }) => {
  const now = Date.now();
  let context;
  let database;
  try {
    context = { now, prepared: await write.prepare?.(input, { paths, now }) };
    database = await openForWrite(paths.magicContextDatabase);
  } catch (error) {
    throw refusalOf(error);
  }
  let copy = null;
  try {
    database.exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_WAIT_MS2}`);
    database.exec("BEGIN IMMEDIATE");
    checkSchema(database, write.tables);
    const { statements, check } = statementsOf(database);
    const entries = synchronous(write.entries(statements, input, context));
    if (entries.some(({ row }) => row === undefined))
      throw new WriteRefused("changed");
    checkManaged(database, synchronous(write.touches(statements, input, context)));
    if (!entries.every(({ row, version, sent }) => version.matches(row, sent)))
      throw new WriteRefused("changed");
    synchronous(write.text(statements, input, context)).forEach(checkText);
    const kept = synchronous(write.recovery(statements, input, context)).filter((part) => part.rows.length);
    if (kept.length) {
      try {
        if (!recovery)
          throw new WriteRefused("copy-failed");
        copy = recovery.save(name, kept);
      } catch {
        throw new WriteRefused("copy-failed");
      }
    }
    synchronous(write.apply(statements, input, context));
    check();
    database.exec("COMMIT");
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {}
    copy?.discard();
    throw refusalOf(error);
  } finally {
    try {
      database.close();
    } catch {}
  }
  copy?.done();
};

// service/dashboard-settings.ts
var MAX_ENTRIES2 = 1000;
var MAX_PATH_PARTS2 = 5;
var record2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
var dreamerOf = (config) => record2(record2(config)?.dreamer);
var tasksOf = (config) => dreamerOf(config)?.tasks;
var BLOCKED = { cannot_parse: "unparsable", refused: "link_refused", too_large: "too_large", unreadable: "unreadable" };
var sideOf = ({ state, config, path: file }) => ({ config: config ?? {}, blocked: BLOCKED[state] ?? null, path: file });
var loadUser = (paths) => loadEitherName(paths.magicContextUserConfig, (file) => loadFile(file, 0)).then(sideOf);
var loadProject = (directory) => loadProjectFile(directory).then(sideOf);
var userTarget = (paths) => ({ scope: "user", path: paths.magicContextUserConfig });
var directoryOf = async (paths, at) => {
  if (at.id)
    return (await projectDirectories(paths))?.find((directory) => projectId(directory) === at.id) ?? null;
  if (!at.project)
    return null;
  const { value: index } = await readBoth(paths, readProjectIndex);
  const candidate = index?.projects.get(at.project)?.path || index?.directories.get(at.project);
  if (!candidate || !path9.isAbsolute(candidate))
    return null;
  return await fs7.stat(candidate).then((info) => info.isDirectory(), () => false) ? candidate : null;
};
var oldForm = async (paths, user, project) => {
  if (oldDreamerKeys(user.config))
    return user.path;
  if (project)
    return oldDreamerKeys(project.config) ? project.path : null;
  if (record2(tasksOf(user.config)))
    return null;
  for (const directory of await projectDirectories(paths) ?? []) {
    const other = await loadProject(directory);
    if (oldKeysChangedByUserTasks(other.config))
      return other.path;
  }
  return null;
};
var settingsOf = (scope, config, above = []) => Object.entries(config).flatMap(([name, value]) => {
  const at = [...above, name];
  const found = permittedKey(scope, at);
  const object = record2(value);
  if (object && (!found || found.key.map))
    return at.length < MAX_PATH_PARTS2 ? settingsOf(scope, object, at) : [];
  return found ? [{ path: at, value }] : [];
});
var holdsSecret = (value) => typeof value === "string" ? redactSecretText(value) !== value : typeof value === "object" && value !== null && Object.values(value).some(holdsSecret);
var shown = (scope, config) => settingsOf(scope, config).slice(0, MAX_ENTRIES2).map(({ path: at, value }) => {
  const hidden = at.some(holdsSecret) || holdsSecret(value);
  return { path: at.map(redactSecretText), value: hidden ? null : value, hidden };
});
var only = (value, names) => {
  const object = record2(value);
  return !!object && Object.entries(object).every(([name, part]) => Object.hasOwn(names, name) && names[name](part));
};
var text = (value) => typeof value === "string";
var modelBlock = (qualifier, level) => (value) => {
  const entry = (item) => text(item) || only(item, { model: text, [qualifier]: level }) && text(record2(item).model);
  return only(value, { model: entry, fallback_models: (list) => Array.isArray(list) && list.every(entry), [qualifier]: level });
};
var PI_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
var agentModels = (value) => only(value, {
  opencode: modelBlock("variant", text),
  pi: modelBlock("thinking_level", (level) => PI_LEVELS.includes(level)),
  omp: modelBlock("thinking_level", (level) => [...PI_LEVELS, "inherit", "auto"].includes(level))
});
var profilesOf = (user) => {
  const profiles = record2(user.profiles);
  return profiles && Object.entries(profiles).every(([name, profile]) => name.trim() !== "" && only(profile, { historian: agentModels, dreamer: agentModels })) ? profiles : undefined;
};
var profileOf = (user, project) => {
  const selected = [project.profile, user.profile].map((value) => typeof value === "string" ? value.trim() : "").find(Boolean);
  const profiles = profilesOf(user);
  const config = selected && profiles && Object.hasOwn(profiles, selected) ? record2(profiles[selected]) : undefined;
  return config ? { name: selected, config } : null;
};
var hasBlock = (user, project) => !!dreamerOf(combinedConfig(user, project)) || !!record2(profileOf(user, project)?.config.dreamer);
var hasBlockWithout = (user, project) => hasBlock(user, { ...project, dreamer: undefined });
var schedulesOf = (tasks) => Object.fromEntries(Object.keys(TASK_DEFAULTS).map((task) => [task, redactSecretText(effectiveSchedule(tasks, task))]));
var permittedIn = (scope) => PERMITTED_KEYS.filter((item) => item.scopes.includes(scope) && item.value.type !== "removal").map(({ key, group, value, map }) => ({
  key,
  group,
  type: value.type,
  min: value.type === "number" ? value.min : null,
  max: value.type === "number" ? value.max ?? null : null,
  integer: value.type === "number" && !!value.integer,
  values: value.type === "choice" ? [...value.values] : null,
  map: map ?? null,
  fallback: CONFIG_SETTINGS[key]?.fallback ?? null
}));
var nothing = (state, observedAt) => ({
  schemaVersion: 1,
  observedAt,
  state,
  id: null,
  token: null,
  blocked: null,
  permitted: [],
  values: [],
  inherited: [],
  profile: null,
  dreamer: { block: false, inheritedBlock: false, disabled: false, legacyOff: null, oldKeys: false, oldKeysFile: null, schedules: {}, inheritedSchedules: {}, defaults: {} }
});
var readSettings = async (paths, at, now = () => new Date) => {
  const observedAt = now().toISOString();
  if (!paths.magicContextUserConfig)
    return nothing("error", observedAt);
  const directory = at.scope === "project" ? await directoryOf(paths, at) : null;
  if (at.scope === "project" && !directory)
    return nothing("missing", observedAt);
  const token = await configToken(directory ? { scope: "project", directory } : userTarget(paths));
  const userToken = directory ? await configToken(userTarget(paths)) : token;
  const user = await loadUser(paths);
  const project = directory ? await loadProject(directory) : null;
  const blocked = token.code !== "ok" ? token.code : user.blocked ?? project?.blocked ?? (userToken.code !== "ok" ? userToken.code : null);
  const own = project?.config ?? {};
  const both = combinedConfig(user.config, own);
  const profile = profileOf(user.config, own);
  const legacyOff = dreamerOf(both)?.enabled !== false ? null : directory && dreamerOf(user.config)?.enabled === false ? "user" : "own";
  const oldKeysFile = await oldForm(paths, user, project);
  return {
    schemaVersion: 1,
    observedAt,
    state: "ready",
    id: directory ? projectId(directory) : null,
    token: blocked || token.code !== "ok" ? null : token.token,
    blocked,
    permitted: permittedIn(at.scope),
    values: shown(at.scope, directory ? own : user.config),
    inherited: directory ? shown("user", user.config) : [],
    profile: profile ? { name: redactSecretText(profile.name), paths: shown("user", profile.config).map((item) => item.path) } : null,
    dreamer: {
      block: hasBlock(user.config, own),
      inheritedBlock: directory ? hasBlockWithout(user.config, own) : false,
      disabled: legacyOff !== null || dreamerOf(both)?.disable === true,
      legacyOff,
      oldKeys: oldKeysFile !== null,
      oldKeysFile: oldKeysFile === null ? null : redactSecretText(oldKeysFile),
      schedules: schedulesOf(tasksOf(both)),
      inheritedSchedules: schedulesOf(directory ? tasksOf(user.config) : undefined),
      defaults: TASK_DEFAULTS
    }
  };
};
var open = async (paths, at) => {
  if (!paths.magicContextUserConfig)
    throw new WriteRefused("unavailable");
  const directory = at.scope === "project" ? await directoryOf(paths, at) : null;
  if (at.scope === "project" && !directory)
    throw new WriteRefused("changed");
  const user = await loadUser(paths);
  const project = directory ? await loadProject(directory) : null;
  if (user.blocked || project?.blocked)
    throw new WriteRefused("file-not-editable");
  return { target: directory ? { scope: "project", directory } : userTarget(paths), user, project };
};
var ofTasks = (change) => change.path[0] === "dreamer" && change.path[1] === "tasks";
var named = (change) => change.path.join(".");
var saveSettings = async (input, { paths, backupDir }) => {
  const { target, user, project } = await open(paths, input);
  if (input.changes.some((change) => ofTasks(change) && change.path.at(-1) === "schedule" && !("value" in change))) {
    throw new WriteRefused("not-allowed");
  }
  if (input.changes.some(ofTasks) && await oldForm(paths, user, project))
    throw new WriteRefused("not-allowed");
  const tasks = tasksOf(combinedConfig(user.config, project?.config ?? {}));
  const changes = withVerifyBroad(tasks, withSchedulePairs(tasks, input.changes));
  const own = (project ?? user).config;
  if (changes.some((change) => named(change) === "dreamer.disable") && !changes.some((change) => named(change) === "dreamer.enabled") && dreamerOf(own) && Object.hasOwn(dreamerOf(own), "enabled")) {
    changes.push({ path: ["dreamer", "enabled"], remove: true });
  }
  const keep = project && !hasBlockWithout(user.config, project.config) ? ["dreamer"] : [];
  return writeConfig({ target, token: input.token, changes, backupDir, keep });
};
var after = (text, changes) => {
  const result = patchConfig(text, parseJsonc, changes);
  return "code" in result ? null : parseJsonc(result.text);
};
var revertProject = async (input, { paths, backupDir }) => {
  const { target, user, project } = await open(paths, { scope: "project", id: input.id, project: input.project });
  let changes = settingsOf("project", project.config).filter(({ path: at }) => at[0] === "dreamer").map(({ path: at }) => ({ path: at, remove: true }));
  if (!changes.length) {
    const now = await configToken(target);
    return { code: now.code === "ok" && now.token === input.token ? "unchanged" : "changed" };
  }
  if (changes.some((change) => named(change) === "dreamer.enabled") && !changes.some((change) => named(change) === "dreamer.disable")) {
    changes.push({ path: ["dreamer", "disable"], remove: true });
  }
  if (changes.some(ofTasks) && await oldForm(paths, user, project))
    throw new WriteRefused("not-allowed");
  const text = (await fs7.readFile(project.path, "utf8")).replace(/^\uFEFF/, "");
  const inherited = tasksOf(user.config);
  const scheduleOf = (task, value) => {
    const name = `dreamer.tasks.${task}.schedule`;
    changes = [...changes.filter((change) => named(change) !== name), { path: name.split("."), value }];
  };
  const left = after(text, changes);
  if (!left)
    throw new WriteRefused("file-not-editable");
  for (const [task, entry] of Object.entries(record2(tasksOf(left)) ?? {})) {
    if (typeof record2(entry)?.schedule !== "string" && changes.some((change) => ofTasks(change) && change.path[2] === task)) {
      scheduleOf(task, effectiveSchedule(inherited, task));
    }
  }
  const wanted = effectiveSchedule(inherited, "verify-broad");
  if (effectiveSchedule(tasksOf(combinedConfig(user.config, after(text, changes) ?? {})), "verify-broad") !== wanted) {
    scheduleOf("verify-broad", wanted);
  }
  return writeConfig({ target, token: input.token, changes, backupDir });
};

// service/dashboard-routes-settings.ts
var settingsRoutes = {
  "/dashboard/settings": {
    params: {
      scope: (value) => value === "user" || value === "project",
      id: (value) => /^[a-f0-9]{16}$/.test(value),
      project: isProjectId
    },
    required: ["scope"],
    read: (config, query) => readSettings(config.paths, query.scope === "user" ? { scope: "user" } : { scope: "project", id: query.id, project: query.project })
  }
};

// service/dashboard-routes-status.ts
var statusRoutes = {
  "/dashboard/status": { params: {}, read: (config) => readDashboardStatus(config.paths.magicContextDatabase) }
};

// service/dashboard-tool-cache.ts
import os4 from "node:os";
import path11 from "node:path";

// service/tool-scan.ts
import { createHash as createHash6 } from "node:crypto";
import { constants as constants4 } from "node:fs";
import fs8 from "node:fs/promises";
import path10 from "node:path";
var SCAN_LIMITS = { files: 5000, depth: 6, lineBytes: 1024 * 1024, requestBytes: 32 * 1024 * 1024 };
var CHUNK_BYTES = 256 * 1024;
var WALKED_ENTRIES = 1e5;
var CHECKED_BYTES = 64;
var YIELD_MS2 = 10;
var pause = () => new Promise((resolve) => setImmediate(resolve));
var code = (error) => error?.code ?? "";
var createScanner3 = (root, parser, limits = SCAN_LIMITS) => {
  const entries = new Map;
  let queue = Promise.resolve();
  let walked = null;
  const walk = async (base) => {
    const found = [];
    let skippedLinks = 0;
    let unreadable = 0;
    let truncated = false;
    let walked = 0;
    const folders = [{ path: base, depth: 0 }];
    while (folders.length) {
      const folder = folders.pop();
      let names;
      try {
        names = await fs8.readdir(folder.path);
      } catch {
        unreadable += 1;
        continue;
      }
      for (const name of names.sort()) {
        if ((walked += 1) > WALKED_ENTRIES)
          return { found, skippedLinks, unreadable, truncated: true };
        const full = path10.join(folder.path, name);
        const stats = await fs8.lstat(full).catch(() => null);
        if (!stats)
          continue;
        if (stats.isSymbolicLink())
          skippedLinks += 1;
        else if (stats.isDirectory()) {
          if (folder.depth < limits.depth)
            folders.push({ path: full, depth: folder.depth + 1 });
          else
            truncated = true;
        } else if (stats.isFile() && name.endsWith(".jsonl"))
          found.push({ path: full, stats });
      }
    }
    found.sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs || a.path.localeCompare(b.path));
    if (found.length > limits.files)
      truncated = true;
    return { found: found.slice(0, limits.files), skippedLinks, unreadable, truncated };
  };
  const checksum = async (handle, offset) => {
    const start = Math.max(0, offset - CHECKED_BYTES);
    const bytes = Buffer.alloc(offset - start);
    await handle.read(bytes, 0, bytes.length, start);
    return createHash6("sha256").update(bytes).digest("hex");
  };
  const readFile = async (file, stats, budget) => {
    const known = entries.get(file);
    const same = known && known.dev === stats.dev && known.ino === stats.ino;
    if (same && known.done && known.size === stats.size && known.mtimeMs === stats.mtimeMs)
      return known;
    const fresh = () => ({
      dev: stats.dev,
      ino: stats.ino,
      size: stats.size,
      mtimeMs: stats.mtimeMs,
      offset: 0,
      lines: 0,
      skipping: false,
      checked: "",
      done: false,
      state: parser.start(file)
    });
    if (budget.left <= 0) {
      if (same)
        return Object.assign(known, { done: false });
      return fresh();
    }
    const handle = await fs8.open(file, constants4.O_RDONLY | constants4.O_NOFOLLOW | constants4.O_NONBLOCK);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.ino !== stats.ino || await fs8.realpath(file) !== file)
        return null;
      const rewritten = !same || opened.size < known.offset || opened.size === known.size && opened.mtimeMs !== known.mtimeMs || known.offset > 0 && await checksum(handle, known.offset) !== known.checked;
      const entry = rewritten ? fresh() : known;
      Object.assign(entry, { size: opened.size, mtimeMs: opened.mtimeMs, done: false });
      const buffer = Buffer.alloc(CHUNK_BYTES);
      let position = entry.offset;
      let pending = [];
      let pendingBytes = 0;
      let yielded = performance.now();
      while (position < opened.size && budget.left > 0) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, opened.size - position), position);
        if (!bytesRead)
          break;
        budget.left -= bytesRead;
        const chunk = buffer.subarray(0, bytesRead);
        let start = 0;
        for (let end = chunk.indexOf(10);end >= 0; end = chunk.indexOf(10, start)) {
          const piece = chunk.subarray(start, end);
          if (!entry.skipping && pendingBytes + piece.length <= limits.lineBytes) {
            parser.line(entry.state, pendingBytes ? Buffer.concat([...pending, piece]) : piece, entry.lines);
          }
          entry.skipping = false;
          entry.lines += 1;
          pending = [];
          pendingBytes = 0;
          start = end + 1;
          entry.offset = position + start;
          if (performance.now() - yielded > YIELD_MS2) {
            await pause();
            yielded = performance.now();
          }
        }
        position += bytesRead;
        const rest = chunk.subarray(start);
        if (entry.skipping || pendingBytes + rest.length > limits.lineBytes) {
          entry.skipping = true;
          pending = [];
          pendingBytes = 0;
          entry.offset = position;
        } else if (rest.length) {
          pending.push(Buffer.from(rest));
          pendingBytes += rest.length;
        }
        await pause();
        yielded = performance.now();
      }
      if (position >= opened.size) {
        if (pendingBytes)
          parser.line(entry.state, Buffer.concat(pending), entry.lines);
        entry.done = true;
      }
      entry.checked = await checksum(handle, entry.offset);
      return entry;
    } finally {
      await handle.close();
    }
  };
  const scanOnce = async (budget, keepWalk) => {
    const result = { absent: false, files: [], complete: true, truncated: false, skippedLinks: 0, unreadable: 0, pendingFiles: 0, pendingBytes: 0 };
    if (!keepWalk || !walked) {
      walked = null;
      let base;
      try {
        base = await fs8.realpath(root);
      } catch (error) {
        entries.clear();
        return code(error) === "ENOENT" ? { ...result, absent: true } : { ...result, unreadable: 1 };
      }
      const { found, ...rest } = await walk(base);
      walked = { files: found, ...rest };
    }
    Object.assign(result, { truncated: walked.truncated, skippedLinks: walked.skippedLinks, unreadable: walked.unreadable });
    const present = new Set(walked.files.map((file) => file.path));
    for (const file of entries.keys())
      if (!present.has(file))
        entries.delete(file);
    for (const file of walked.files) {
      let entry = null;
      try {
        entry = await readFile(file.path, file.stats, budget);
      } catch (error) {
        if (!keepWalk || code(error) !== "ENOENT")
          result.unreadable += 1;
      }
      if (!entry) {
        entries.delete(file.path);
        continue;
      }
      entries.set(file.path, entry);
      if (!entry.done) {
        result.complete = false;
        result.pendingFiles += 1;
        result.pendingBytes += Math.max(0, entry.size - entry.offset);
      }
      result.files.push({ path: file.path, mtimeMs: entry.mtimeMs, complete: entry.done, state: entry.state });
    }
    return result;
  };
  return {
    scan: (budget, keepWalk = false) => {
      const next = queue.then(() => scanOnce(budget, keepWalk));
      queue = next.catch(() => {
        return;
      });
      return next;
    }
  };
};

// service/dashboard-tool-cache.ts
var TOOLS = ["claude_code", "codex"];
var LISTED_SESSIONS2 = 50;
var WINDOW = 200;
var KEPT_REQUESTS = 1000;
var LABEL_INPUT = 4096;
var LISTING_EVERY = 5000;
var DROP_TOKENS2 = 15000;
var object2 = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
var string3 = (value) => typeof value === "string" ? value : null;
var integer2 = (value) => Number.isSafeInteger(value) ? value : 0;
var identifier = (value) => {
  const text = string3(value);
  return text !== null && text.length <= LABEL_INPUT ? text : null;
};
var label = (value) => {
  const text = identifier(value);
  return text === null ? null : redactSecretText(text).slice(0, 256);
};
var isSessionId2 = (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value);
var folderName = (value) => {
  const directory = string3(value);
  return directory ? label(path11.basename(directory) || directory) ?? "" : "";
};
var timeOf = (value) => {
  if (Number.isSafeInteger(value))
    return value;
  if (typeof value !== "string")
    return null;
  if (/^-?\d{1,15}$/.test(value))
    return Number(value);
  const time = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
};
var parsed2 = (line) => {
  try {
    return object2(JSON.parse(line.toString("utf8")));
  } catch {
    return null;
  }
};
var chronological = (a, b) => a.time - b.time || a.line - b.line;
var keep = (state, key, request) => {
  state.requests.set(key, request);
  state.last = Math.max(state.last, request.time);
  if (state.requests.size < KEPT_REQUESTS * 2)
    return;
  const oldest = [...state.requests].sort((a, b) => chronological(a[1], b[1])).slice(0, state.requests.size - KEPT_REQUESTS);
  for (const [dropped] of oldest)
    state.requests.delete(dropped);
  state.trimmed = true;
};
var start = (file) => ({ stem: path11.basename(file, ".jsonl"), session: "", folder: "", requests: new Map, trimmed: false, last: 0 });
var claudeLine = (state, line, index) => {
  if (!line.includes('"usage"'))
    return;
  const entry = parsed2(line);
  if (!entry || entry.type !== "assistant" || entry.isSidechain === true)
    return;
  const message = object2(entry.message);
  const usage = object2(message?.usage);
  if (!message || !usage)
    return;
  const input = integer2(usage.input_tokens);
  const read = integer2(usage.cache_read_input_tokens);
  const write = integer2(usage.cache_creation_input_tokens);
  if (input + read + write + integer2(usage.output_tokens) === 0)
    return;
  const raw = identifier(message.id) ?? identifier(entry.uuid);
  const session = string3(entry.sessionId);
  const time = timeOf(entry.timestamp);
  if (raw === null || session === null || time === null)
    return;
  const id = raw.length <= 256 && redactSecretText(raw) === raw ? raw : state.requests.get(raw)?.id ?? `hidden-request-${index}`;
  if (!state.session && isSessionId2(session))
    state.session = session;
  state.folder ||= folderName(entry.cwd);
  keep(state, raw, { id, session: "", time, line: index, input, read, write, limit: 0, model: label(message.model), finish: label(message.stop_reason) ?? "" });
};
var firstString = (source, ...keys) => {
  for (const key of keys) {
    const value = string3(source?.[key]);
    if (value !== null)
      return value;
  }
  return null;
};
var codexLine = (state, line, index) => {
  if (!line.includes("token_count") && !line.includes("session_meta"))
    return;
  const entry = parsed2(line);
  if (!entry)
    return;
  const payload = object2(entry.payload);
  if (entry.type === "session_meta") {
    const session = firstString(payload, "id", "session_id", "sessionId") ?? firstString(entry, "session_id", "sessionId", "id");
    state.session = session !== null && isSessionId2(session) ? session : "";
    state.folder = folderName(firstString(payload, "cwd", "worktree", "directory") ?? firstString(entry, "cwd", "worktree", "directory"));
    return;
  }
  if (entry.type !== "event_msg" || payload?.type !== "token_count")
    return;
  const info = object2(payload.info);
  const usage = object2(info?.last_token_usage);
  const time = timeOf(entry.timestamp);
  if (!info || !usage || time === null)
    return;
  const read = integer2(usage.cached_input_tokens);
  const input = integer2(usage.input_tokens) - read;
  if (Math.max(integer2(usage.total_tokens), input + read + integer2(usage.output_tokens)) === 0)
    return;
  keep(state, String(index), {
    id: null,
    session: state.session,
    time,
    line: index,
    input,
    read,
    write: 0,
    limit: integer2(info.model_context_window),
    model: label(info.model),
    finish: ""
  });
};
var PARSERS = {
  claude_code: { start, line: claudeLine },
  codex: { start, line: codexLine }
};
var sessionsOf = (tool, result) => {
  const found = new Map;
  for (const { state } of result.files) {
    const id = state.session || (isSessionId2(state.stem) ? state.stem : "");
    if (!id || !state.requests.size)
      continue;
    const known = found.get(id);
    if (!known || state.last > known.state.last)
      found.set(id, { tool, id, state });
  }
  return [...found.values()];
};
var grade = ({ tool, id, state }, window2) => {
  const all = [...state.requests.values()].sort(chronological);
  const requests = all.slice(-window2);
  const fromStart = !state.trimmed && all.length <= window2;
  const noWrites = tool === "codex";
  const reportsCache = noWrites || requests.some((request) => request.read > 0);
  let turn = "";
  return requests.map((request, index) => {
    const previous = requests[index - 1];
    const requestId = request.id ?? `${request.session || id}-tc-${request.line}`;
    turn = previous && ["tool-calls", "toolUse", "tool_use"].includes(previous.finish) ? turn : requestId;
    const prompt = request.input + request.read + request.write;
    let severity = "stable";
    let cause = null;
    let hit = prompt > 0 ? request.read / prompt : 0;
    if (!reportsCache) {
      severity = "unknown";
    } else if (!previous) {
      if (fromStart)
        [severity, cause] = ["info", "first_message"];
    } else if (noWrites) {
      const share = request.read + request.input;
      const retained = share > 0 ? request.read / share : 0;
      severity = share <= 0 ? "unknown" : request.read === 0 ? "full_bust" : retained >= 0.95 ? "stable" : retained >= 0.8 ? "warning" : "bust";
      if (share > 0)
        hit = retained;
    } else if (previous.read > 0) {
      const retained = request.read / (previous.read + (previous.write > 0 ? previous.write : previous.input));
      severity = request.read === 0 ? "full_bust" : retained >= 0.95 ? "stable" : retained >= 0.8 ? "warning" : "bust";
      hit = retained;
    }
    return {
      id: requestId,
      time: request.time,
      input: request.input,
      read: request.read,
      write: request.write,
      hit,
      severity,
      cause,
      turn,
      limit: request.limit,
      estimated: false,
      drop: Boolean(previous) && previous.input + previous.read + previous.write - prompt >= DROP_TOKENS2,
      provider: tool === "claude_code" ? "anthropic" : null,
      model: request.model
    };
  });
};
var createToolCache = ({ roots, magicContextDatabase, limits = SCAN_LIMITS }) => {
  const scanners = Object.fromEntries(TOOLS.map((tool) => [tool, createScanner3(roots[tool], PARSERS[tool], limits)]));
  const listings = new Map;
  const listing = async (tool, budget, now) => {
    const last = listings.get(tool);
    const recent = last !== undefined && now >= last.at && now - last.at < LISTING_EVERY;
    if (recent && last.result.complete)
      return last.result;
    const result = await scanners[tool].scan(budget, recent);
    listings.set(tool, { at: recent ? last.at : now, result });
    return result;
  };
  const scan = async (tools, now) => {
    const results = [];
    let unused = 0;
    for (const tool of tools) {
      const budget = { left: Math.floor(limits.requestBytes / tools.length) + unused };
      results.push([tool, await listing(tool, budget, now)]);
      unused = Math.max(0, budget.left);
    }
    const present = results.filter(([, result]) => !result.absent);
    const state = !present.length ? "missing" : present.every(([, result]) => result.complete && !result.truncated && !result.unreadable) ? "ready" : "partial";
    return {
      state,
      absent: results.filter(([, result]) => result.absent).map(([tool]) => tool),
      pendingFiles: present.reduce((sum, [, result]) => sum + result.pendingFiles, 0),
      pendingBytes: present.reduce((sum, [, result]) => sum + result.pendingBytes, 0),
      truncated: present.some(([, result]) => result.truncated),
      sessions: present.flatMap(([tool, result]) => sessionsOf(tool, result))
    };
  };
  const managedAmong = async (ids) => {
    const store = path11.join(path11.dirname(magicContextDatabase), "store.db");
    if (await fileState(store) === "missing")
      return new Set;
    const { value } = await readFrom(store, (database) => {
      if (!hasColumns(tableColumns(database, "mc_cache_state"), "session_id"))
        return new Set;
      const statement = database.prepare("SELECT 1 FROM mc_cache_state WHERE session_id = ? OR (session_id >= ? AND session_id < ?) LIMIT 1");
      return new Set(ids.filter((id) => statement.get(id, `${id}␟`, `${id}␠`) !== undefined));
    });
    return value;
  };
  const recordedLimit = async (tool, sessionId) => {
    const { value } = await readFrom(magicContextDatabase, (database) => {
      if (!hasColumns(tableColumns(database, "session_meta"), "session_id", "harness", "last_usage_context_limit"))
        return 0;
      const names = tool === "codex" ? ["codex"] : ["claude_code", "claude-code", "claudecode", "cc"];
      const row = database.prepare(`SELECT last_usage_context_limit AS size FROM session_meta
        WHERE session_id = ? AND harness IN (${names.map(() => "?").join(", ")}) AND last_usage_context_limit > 0`).get(sessionId, ...names);
      return finiteNumber(row?.size) ?? 0;
    });
    return value ?? 0;
  };
  const envelope = (state, now) => ({ schemaVersion: 1, observedAt: now().toISOString(), state });
  return {
    sessions: async (query = {}, now = () => new Date) => {
      const { state, absent, pendingFiles, pendingBytes, truncated, sessions } = await scan(query.harness ? [query.harness] : TOOLS, now().getTime());
      sessions.sort((a, b) => b.state.last - a.state.last || compareText(a.id, b.id));
      const managed = await managedAmong(sessions.map((session) => session.id));
      const shown = sessions.filter((session) => query.unmanaged || managed?.has(session.id));
      return {
        ...envelope(state === "ready" && !managed ? "partial" : state, now),
        sessions: state === "missing" ? null : shown.slice(0, LISTED_SESSIONS2).map((session) => ({
          harness: session.tool,
          id: session.id,
          folder: session.state.folder,
          lastActivity: new Date(session.state.last).toISOString(),
          managed: managed?.has(session.id) ?? false,
          ...cardSummary(grade(session, query.window ?? WINDOW))
        })),
        unmanaged: query.unmanaged ? 0 : sessions.length - shown.length,
        absent,
        pendingFiles,
        pendingBytes,
        truncated
      };
    },
    events: async (tool, sessionId, window2 = WINDOW, now = () => new Date) => {
      const { state, sessions } = await scan([tool], now().getTime());
      const session = sessions.find((candidate) => candidate.id === sessionId);
      const events = session ? grade(session, window2) : [];
      const recorded = events.some((event) => event.limit <= 0) ? await recordedLimit(tool, sessionId) : 0;
      const largest = events.reduce((most, event) => Math.max(most, event.input + event.read + event.write), 0);
      for (const event of events) {
        if (event.limit > 0)
          continue;
        event.limit = recorded || largest;
        event.estimated = !recorded && largest > 0;
      }
      const managed = await managedAmong([sessionId]);
      if (!managed?.has(sessionId))
        for (const event of events)
          event.managed = false;
      return { ...envelope(state === "ready" && !managed ? "partial" : state, now), harness: tool, session: sessionId, events };
    }
  };
};
var WINDOWS = ["200", "400", "600", "800", "1000"];
var isTool = (value) => TOOLS.includes(value);
var instances = new Map;
var toolCache = (config) => {
  const database = config.paths.magicContextDatabase;
  let instance = instances.get(database);
  if (!instance) {
    const home = os4.homedir();
    instance = createToolCache({
      roots: { claude_code: path11.join(home, ".claude", "projects"), codex: path11.join(home, ".codex", "sessions") },
      magicContextDatabase: database
    });
    instances.set(database, instance);
  }
  return instance;
};
var toolCacheRoutes = {
  "/dashboard/cache/tools": {
    params: { harness: isTool, unmanaged: (value) => value === "1", window: (value) => WINDOWS.includes(value) },
    read: (config, query) => toolCache(config).sessions({
      harness: query.harness,
      unmanaged: query.unmanaged === "1",
      window: Number(query.window ?? WINDOW)
    })
  },
  "/dashboard/cache/tools/events": {
    params: { harness: isTool, session: isSessionId2, limit: (value) => WINDOWS.includes(value) },
    required: ["harness", "session"],
    read: (config, query) => toolCache(config).events(query.harness, query.session, Number(query.limit ?? WINDOW))
  }
};

// service/dashboard-routes-tools.ts
var toolsRoutes = onReadThread(toolCacheRoutes);

// service/dashboard-workspaces.ts
var MAX_WORKSPACES = 200;
var MAX_MEMBERS = 200;
var SHARE_CATEGORIES = ["PROJECT_RULES", "ARCHITECTURE", "CONSTRAINTS", "CONFIG_VALUES", "NAMING"];
var MEMBERS_SQL = `SELECT project_path, display_name, display_path, added_at FROM workspace_members
  WHERE workspace_id = ? ORDER BY display_name ASC, project_path LIMIT ${MAX_MEMBERS + 1}`;
var workspaceVersion = entryVersion("workspace", ["id", "name", "share_categories", "members"]);
var versionRow = (workspace, members) => ({
  ...workspace,
  members: members.map((row) => {
    const { project_path, display_name, display_path } = row;
    return [project_path, display_name, display_path];
  })
});
var shareCategories = (stored) => {
  const all = [...SHARE_CATEGORIES];
  if (stored === null)
    return all;
  let value;
  try {
    value = JSON.parse(stored);
  } catch {
    return all;
  }
  if (!Array.isArray(value) || !value.every((item) => all.includes(item)))
    return all;
  return all.filter((category) => value.includes(category));
};
var memberMemories = (database) => {
  if (!hasColumns(tableColumns(database, "memories"), "project_path", "status"))
    return () => null;
  return (identity) => {
    const stored = storedPaths(database, "memories", identity);
    if (!stored.length)
      return 0;
    return finiteNumber(database.prepare(`SELECT COUNT(*) AS count FROM memories
      WHERE status IN ('active', 'permanent') AND project_path IN (${placeholders(stored)})`).get(...stored)?.count);
  };
};
var readWorkspaces = async (databasePath, now = () => new Date) => {
  const { state, value } = await readFrom(databasePath, (database) => {
    if (!workspacesReady(database))
      return null;
    const count = memberMemories(database);
    let complete = true;
    let truncated = false;
    const rows = database.prepare(`SELECT id, name, created_at, updated_at, share_categories FROM workspaces
      ORDER BY name ASC, id LIMIT ${MAX_WORKSPACES + 1}`).all();
    const members = database.prepare(MEMBERS_SQL);
    const workspaces = rows.slice(0, MAX_WORKSPACES).map((row) => {
      const found = members.all(finiteNumber(row.id) ?? 0);
      truncated ||= found.length > MAX_MEMBERS;
      return {
        id: finiteNumber(row.id) ?? 0,
        name: safeText(row.name) ?? "",
        createdAt: timestamp(row.created_at),
        updatedAt: timestamp(row.updated_at),
        shareCategories: shareCategories(stringValue(row.share_categories)),
        ...found.length > MAX_MEMBERS ? {} : { version: workspaceVersion.of(versionRow(row, found)) },
        members: found.slice(0, MAX_MEMBERS).map((member) => {
          const identity = stringValue(member.project_path) ?? "";
          const memories = count(identityOf(identity));
          complete &&= memories !== null;
          return {
            identity: redactSecretText(identityOf(identity)),
            name: safeText(member.display_name) ?? "",
            path: safeText(member.display_path) ?? "",
            memories,
            addedAt: timestamp(member.added_at)
          };
        })
      };
    });
    const budget = answerBudget();
    const shown = workspaces.filter(budget.fits);
    return { workspaces: shown, truncated: budget.truncated || truncated || rows.length > MAX_WORKSPACES, complete };
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && !value.complete ? "partial" : state,
    workspaces: value?.workspaces ?? null,
    truncated: value?.truncated ?? false
  };
};
var workspaceRoutes = {
  "/dashboard/workspaces": {
    params: {},
    read: (config) => readWorkspaces(config.paths.magicContextDatabase)
  }
};

// service/dashboard-routes-workspaces.ts
var workspacesRoutes = onReadThread(workspaceRoutes);

// service/dashboard-routes.ts
var routes = {
  ...statusRoutes,
  ...projectsRoutes,
  ...cacheRoutes,
  ...directivesRoutes,
  ...configRoutes,
  ...logsRoutes,
  ...sessionsRoutes,
  ...memoriesRoutes,
  ...dreamerRoutes2,
  ...primersRoutes,
  ...workspacesRoutes,
  ...toolsRoutes,
  ...settingsRoutes
};
var directReads = {
  ...directCacheReads,
  route: (pathname, query, config) => routes[pathname].read(config, query, directReads)
};
var dashboardRoute = (url, config, cache = directReads) => {
  const route = Object.hasOwn(routes, url.pathname) ? routes[url.pathname] : undefined;
  if (!route)
    return null;
  const query = {};
  for (const [key, value] of url.searchParams) {
    if (!Object.hasOwn(route.params, key) || Object.hasOwn(query, key) || !route.params[key](value))
      return "invalid";
    query[key] = value;
  }
  if (route.required?.some((key) => !Object.hasOwn(query, key)))
    return "invalid";
  if (config.state === "invalid") {
    return async () => ({ schemaVersion: 1, observedAt: new Date().toISOString(), state: "error" });
  }
  return () => asOneRead(() => route.threaded ? cache.route(url.pathname, query, config) : route.read(config, query, cache));
};

// service/server.ts
import { timingSafeEqual as timingSafeEqual2 } from "node:crypto";
import http2 from "node:http";

// service/command-replies.ts
import { createHash as createHash7 } from "node:crypto";

// service/reply-socket.ts
import { randomBytes as randomBytes3 } from "node:crypto";
import http from "node:http";
var TEXT = 1;
var CONTINUATION = 0;
var CLOSE = 8;
var clientFrame = (text) => {
  const body = Buffer.from(text);
  if (body.length > 65535)
    throw new Error("message-too-long");
  const mask = randomBytes3(4);
  const head = body.length < 126 ? [128 | TEXT, 128 | body.length] : [128 | TEXT, 128 | 126, body.length >> 8, body.length & 255];
  for (let index = 0;index < body.length; index += 1)
    body[index] = body[index] ^ mask[index % 4];
  return Buffer.concat([Buffer.from(head), mask, body]);
};
var openSocket = ({ port, token, maxBytes, onOpen, onText, onEnd }) => {
  let socket = null;
  let dropped = false;
  let chunks = [];
  let size = 0;
  let needed = 2;
  let message = [];
  let messageSize = 0;
  const request = http.request({
    host: "127.0.0.1",
    port,
    path: "/ws",
    agent: false,
    headers: {
      authorization: `Bearer ${token}`,
      connection: "Upgrade",
      upgrade: "websocket",
      "sec-websocket-version": "13",
      "sec-websocket-key": randomBytes3(16).toString("base64")
    }
  });
  const drop = () => {
    dropped = true;
    if (socket)
      socket.destroy();
    else
      request.destroy();
  };
  const end = () => {
    if (dropped)
      return;
    drop();
    onEnd();
  };
  const take = (chunk) => {
    chunks.push(chunk);
    size += chunk.length;
    if (size < needed)
      return;
    let buffer = Buffer.concat(chunks);
    needed = 2;
    while (!dropped && buffer.length >= 2) {
      const [first, second] = [buffer[0], buffer[1]];
      let length = second & 127;
      let offset = 2;
      if (length === 126)
        offset = 4;
      else if (length === 127)
        offset = 10;
      if (buffer.length < offset) {
        needed = offset;
        break;
      }
      if (length === 126)
        length = buffer.readUInt16BE(2);
      else if (length === 127)
        length = Number(buffer.readBigUInt64BE(2));
      if (second & 128 || first & 112 || length + messageSize > maxBytes)
        return end();
      if (buffer.length < offset + length) {
        needed = offset + length;
        break;
      }
      const opcode = first & 15;
      const body = buffer.subarray(offset, offset + length);
      buffer = buffer.subarray(offset + length);
      if (opcode === CLOSE)
        return end();
      if (opcode !== TEXT && opcode !== CONTINUATION)
        continue;
      message.push(body);
      messageSize += length;
      if (!(first & 128))
        continue;
      const text = Buffer.concat(message).toString("utf8");
      message = [];
      messageSize = 0;
      onText(text);
    }
    chunks = [buffer];
    size = buffer.length;
  };
  request.on("upgrade", (_response, upgraded, head) => {
    socket = upgraded;
    if (dropped) {
      upgraded.destroy();
      return;
    }
    upgraded.on("error", end);
    upgraded.on("close", end);
    upgraded.on("end", end);
    upgraded.on("data", take);
    onOpen();
    if (head.length)
      take(head);
  });
  request.on("response", end);
  request.on("error", end);
  request.end();
  return { send: (...texts) => {
    socket?.write(Buffer.concat(texts.map(clientFrame)));
  }, drop };
};

// service/command-replies.ts
var READ_INTERVAL_MS = 4500;
var MAX_REPLY_CHARS = 8000;
var TIMEOUT_MS = 1000;
var MAX_FRAMES = 256;
var MAX_FRAME_CHARS = 64 * 1024;
var MAX_READ_CHARS = 4 * 1024 * 1024;
var MAX_PROCESSES = 4;
var MAX_SESSIONS = 20;
var MAX_STORED = 20;
var MAX_SEEN = 500;
var MAX_SHOWN = 5;
var isRecord4 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var readQueue = (endpoint, sessionId, timeoutMs) => new Promise((resolve) => {
  const entries = [];
  let accepted = 0;
  let frames = 0;
  let chars = 0;
  let settled = false;
  const finish = (value) => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timer);
    socket.drop();
    resolve(value);
  };
  const timer = setTimeout(() => finish(null), timeoutMs);
  const socket = openSocket({
    port: endpoint.port,
    token: endpoint.token,
    maxBytes: 3 * MAX_READ_CHARS,
    onEnd: () => finish(null),
    onOpen: () => {
      socket.send(JSON.stringify({ type: "hello", token: endpoint.token, sessionId, protocol: 2 }), JSON.stringify({ type: "hello", token: endpoint.token, protocol: 2 }));
    },
    onText: (data) => {
      if (settled)
        return;
      chars += data.length;
      frames += 1;
      if (frames > MAX_FRAMES || chars > MAX_READ_CHARS)
        return finish(null);
      if (data.length > MAX_FRAME_CHARS)
        return;
      let frame;
      try {
        frame = JSON.parse(data);
      } catch {
        return finish(null);
      }
      if (!isRecord4(frame) || frame.type === "error")
        return finish(null);
      if (frame.type === "hello-ack") {
        if (endpoint.instance_id !== undefined && frame.instanceId !== endpoint.instance_id)
          return finish(null);
        accepted += 1;
        if (accepted === 2)
          finish(entries);
        return;
      }
      if (frame.type === "notification")
        entries.push(frame.notification);
    }
  });
});
var DIALOG_COMMANDS = {
  Flush: "flush",
  Embed: "embed",
  Wrapup: "wrapup",
  Recomp: "recomp",
  "Magic Context dream run": "dream"
};
var TOASTS = [
  [/^Usage: \/ctx-embed\b/, "embed", "usage"],
  [/^(Usage: \/ctx-wrapup\b|messages_to_keep must be a positive integer$)/, "wrapup", "usage"],
  [/^Flush started$/, "flush", "notice"],
  [/^Embedding started;/, "embed", "notice"],
  [/^Wrapup started;/, "wrapup", "notice"],
  [/^Dream run started;/, "dream", "notice"],
  [/^Dreaming is not configured for this project\.$/, "dream", "result", true],
  [/^Unknown task "[\s\S]*"\. Valid tasks: /, "dream", "result", true]
];
var ERRORS = [
  [/^(Dream run failed|Dreaming is unavailable): /, "dream"],
  [/\(MC-C05\)$/, "flush"],
  [/^Cannot run \/ctx-wrapup: /, "wrapup"],
  [/^History compression is paused\b.*\(MC-C09\)$/, "wrapup"],
  [/^(History recovery |The owning instance could not accept history recovery\.)/, "wrapup"],
  [/^(no session|db unavailable|unavailable|(Flush|Embed|Wrapup) request failed|Rust module client is unavailable)$/, null]
];
var failedHeading = (message) => /^## [^\n]*— Failed/.test(message);
var parseEntry = (entry) => {
  const { type, payload } = entry;
  if (!isRecord4(payload))
    return null;
  const { action, title, message, variant } = payload;
  if (type === "action") {
    if (action === "show-status-dialog")
      return { command: "status", kind: "status", failed: false, message: "", dialog: true };
    if (action === "show-recomp-dialog")
      return { command: "recomp", kind: "confirm", failed: false, message: "", dialog: true };
    if (action !== "show-result-dialog" || typeof title !== "string" || typeof message !== "string")
      return null;
    const command = Object.hasOwn(DIALOG_COMMANDS, title) ? DIALOG_COMMANDS[title] : null;
    return { command, kind: "result", failed: failedHeading(message), message, dialog: true };
  }
  if (type !== "toast" || typeof message !== "string")
    return null;
  const toast = { message, dialog: false };
  if (title !== undefined) {
    if (message.startsWith("Magic Wrapup started — "))
      return { ...toast, command: "wrapup", kind: "notice", failed: false };
    const heading = /^## Magic (Recomp|Wrapup)(?=$|\n| —)([^\n]*)/.exec(message);
    if (!heading)
      return null;
    const rest = heading[2].trim();
    return {
      ...toast,
      command: heading[1] === "Recomp" ? "recomp" : "wrapup",
      kind: !rest || rest.startsWith("— Resumed") ? "notice" : "result",
      failed: failedHeading(message)
    };
  }
  const known = TOASTS.find(([pattern]) => pattern.test(message));
  if (known)
    return { ...toast, command: known[1], kind: known[2], failed: known[3] === true };
  const error = variant === "error" ? ERRORS.find(([pattern]) => pattern.test(message)) : undefined;
  return error ? { ...toast, command: error[1], kind: "result", failed: true } : null;
};
var shown2 = (stored) => {
  const newestFirst = [...stored].sort((left, right) => right.order - left.order);
  const kept = newestFirst.filter((reply, index) => {
    const newer = newestFirst.slice(0, index);
    if (reply.kind === "status")
      return !newer.some((other) => other.kind === "status");
    if (reply.kind === "confirm")
      return !newer.some((other) => other.command === "recomp");
    if (reply.kind === "notice") {
      if (newer.some((other) => other.command === reply.command && other.kind !== "usage"))
        return false;
      const { read, pid, entry } = reply.queue;
      return reply.command !== "dream" || !stored.some((other) => other.command === "dream" && other.kind === "result" && other.queue.read === read && other.queue.pid === pid && other.queue.entry === entry - 1);
    }
    return reply.dialog || !newestFirst.some((other) => other.dialog && other.command === reply.command && other.text === reply.text);
  });
  return kept.slice(0, MAX_SHOWN).map(({ order, dialog: _dialog, queue: _queue, ...reply }) => ({ id: String(order), ...reply }));
};
var sessionDirectory = async (databasePath, sessionId) => {
  const sqlite = await loadSqlite();
  if (!sqlite)
    throw new Error("sqlite-unavailable");
  let database = null;
  try {
    database = openDatabase(sqlite, databasePath);
    let readable = false;
    for (const store of STORES) {
      const columns = tableColumns(database, store.sessions);
      if (!columns.has("id") || !columns.has("directory"))
        continue;
      readable = true;
      const row = database.prepare(`SELECT directory FROM ${store.sessions} WHERE id = ?`).get(sessionId);
      if (!row)
        continue;
      if (typeof row.directory !== "string" || !validateProjectDirectory(row.directory))
        throw new Error("session-folder-invalid");
      return row.directory;
    }
    if (!readable)
      throw new Error("session-table-missing");
    return null;
  } finally {
    database?.close();
  }
};
var createCommandReplies = ({ storageDir, directoryOf, now = Date.now, timeoutMs = TIMEOUT_MS }) => {
  const sessions = new Map;
  let order = 0;
  let reads = 0;
  const sessionState = (sessionId) => {
    const state = sessions.get(sessionId) ?? { seen: new Set, stored: [], channel: "none", readAt: -Infinity, reading: null };
    sessions.delete(sessionId);
    sessions.set(sessionId, state);
    for (const [id] of sessions) {
      if (sessions.size <= MAX_SESSIONS)
        break;
      sessions.delete(id);
    }
    return state;
  };
  const keep = (state, sessionId, pid, entries) => {
    reads += 1;
    const own = entries.flatMap((entry) => isRecord4(entry) && entry.sessionId === sessionId && Number.isSafeInteger(entry.id) && entry.id > 0 ? [entry] : []);
    for (const entry of own.sort((left, right) => left.id - right.id)) {
      const parsed = parseEntry(entry);
      if (!parsed)
        continue;
      const key = `${pid}:${entry.id}:${createHash7("sha256").update(`${parsed.command}
${parsed.kind}
${parsed.message}`).digest("hex").slice(0, 16)}`;
      if (state.seen.has(key))
        continue;
      state.seen.add(key);
      if (state.seen.size > MAX_SEEN)
        state.seen.delete(state.seen.values().next().value);
      const text = redactSecretText(parsed.message);
      order += 1;
      state.stored.push({
        command: parsed.command,
        kind: parsed.kind,
        failed: parsed.failed,
        dialog: parsed.dialog,
        text: text.slice(0, MAX_REPLY_CHARS),
        truncated: text.length > MAX_REPLY_CHARS,
        seenAt: new Date(now()).toISOString(),
        order,
        queue: { read: reads, pid, entry: entry.id }
      });
      if (state.stored.length > MAX_STORED)
        state.stored.shift();
    }
  };
  const result = (sessionId, state) => ({ schemaVersion: 1, sessionId, channel: state.channel, replies: shown2(state.stored) });
  const lookUp = async (sessionId) => {
    try {
      const directory = await directoryOf(sessionId);
      return directory ? await discoverRpcProcesses({ storageDir, directory, limit: MAX_PROCESSES }) : [];
    } catch {
      return null;
    }
  };
  const refresh = async (sessionId, state) => {
    const processes = await lookUp(sessionId);
    if (!processes) {
      state.channel = "unchecked";
      return result(sessionId, state);
    }
    const queues = await Promise.all(processes.map(async (endpoint) => ({ pid: endpoint.pid, entries: await readQueue(endpoint, sessionId, timeoutMs) })));
    for (const { pid, entries } of queues) {
      if (entries)
        keep(state, sessionId, pid, entries);
    }
    state.channel = !processes.length ? "none" : queues.some((queue) => queue.entries) ? "ready" : "error";
    return result(sessionId, state);
  };
  return {
    read: async (sessionId) => {
      const state = sessionState(sessionId);
      if (state.reading)
        return state.reading;
      if (now() - state.readAt < READ_INTERVAL_MS)
        return result(sessionId, state);
      state.readAt = now();
      state.reading = refresh(sessionId, state).finally(() => {
        state.reading = null;
      });
      return state.reading;
    }
  };
};

// service/repository.ts
import { spawn } from "node:child_process";
import { constants as constants5 } from "node:fs";
import { access, open as open2, realpath, stat as stat4 } from "node:fs/promises";
import path12 from "node:path";
var COMMAND_TIMEOUT_MS = 5000;
var READ_TIMEOUT_MS = 8000;
var OUTPUT_BYTES = 4 * 1024 * 1024;
var REPOSITORY_INTERVAL_MS = 9000;
var FAILED_INTERVAL_MS = 1500;
var MAX_INTERVAL_MS = 60000;
var DURATIONS_TO_WAIT = 10;
var FOLDERS = 20;
var UNTRACKED_FOLDER_FILES = 1000;
var NEW_FILES = 200;
var NEW_FILE_BYTES = 1024 * 1024;
var FILTERS = 50;
var INHERITED = ["PATH", "HOME", "USER", "LOGNAME", "XDG_CONFIG_HOME", "TMPDIR", "TEMP", "TMP", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "SYSTEMROOT", "SYSTEMDRIVE", "COMSPEC", "PATHEXT", "WINDIR"];
var searchFolders = (value, platform) => value.split(platform === "win32" ? ";" : ":").map((entry) => platform === "win32" ? entry.replace(/^"(.*)"$/, "$1") : entry).filter((entry) => path12.isAbsolute(entry));
var findGit = async (value = process.env.PATH ?? "", platform = process.platform) => {
  for (const folder of searchFolders(value, platform)) {
    const candidate = path12.join(folder, platform === "win32" ? "git.exe" : "git");
    const runnable = await stat4(candidate).then((info) => info.isFile(), () => false) && (platform === "win32" || await access(candidate, constants5.X_OK).then(() => true, () => false));
    if (runnable)
      return candidate;
  }
  return null;
};
var environment = () => ({
  ...Object.fromEntries(INHERITED.flatMap((name) => process.env[name] === undefined ? [] : [[name, process.env[name]]])),
  PATH: searchFolders(process.env.PATH ?? "", process.platform).join(path12.delimiter),
  LANG: "C",
  LC_ALL: "C",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: "",
  SSH_ASKPASS: "",
  GIT_PAGER: "cat",
  PAGER: "cat",
  GIT_NO_LAZY_FETCH: "1",
  GIT_ALLOW_PROTOCOL: ""
});
var SETTINGS = [
  "core.fsmonitor=false",
  "core.hooksPath=/dev/null",
  "core.pager=cat",
  "core.askPass=",
  "log.showSignature=false",
  "protocol.allow=never",
  "submodule.recurse=false",
  "status.submoduleSummary=false"
];
var run = (command, folder, args, timeoutMs, limit) => new Promise((resolve) => {
  const failure = { code: null, text: "", stderr: "", failed: true };
  if (timeoutMs <= 0) {
    resolve({ ...failure, timedOut: true });
    return;
  }
  const group = process.platform !== "win32";
  const child = spawn(command, args, { cwd: folder, env: environment(), shell: false, stdio: ["ignore", "pipe", "pipe"], detached: group, windowsHide: true });
  const chunks = [];
  let bytes = 0;
  let stderr = "";
  let done = false;
  const end = (output) => {
    if (done)
      return;
    done = true;
    clearTimeout(timer);
    resolve(output);
  };
  const kill = () => {
    try {
      if (group && child.pid)
        process.kill(-child.pid, "SIGKILL");
      else
        child.kill("SIGKILL");
    } catch {}
  };
  const timer = setTimeout(() => {
    kill();
    end({ ...failure, timedOut: true });
  }, timeoutMs);
  child.stdout.on("data", (chunk) => {
    bytes += chunk.length;
    if (bytes > limit) {
      kill();
      end({ ...failure, timedOut: false, tooMuch: true });
    } else
      chunks.push(chunk);
  });
  child.stderr.on("data", (chunk) => {
    if (stderr.length < 2000)
      stderr += chunk.toString("utf8");
  });
  child.on("error", () => end({ ...failure, timedOut: false }));
  child.on("close", (code) => end({ code, text: Buffer.concat(chunks).toString("utf8"), stderr, timedOut: false, failed: code !== 0 }));
});
var NOTHING = { repository: false, project: null, branch: null, ahead: null, behind: null, operation: null, changes: null };
var filterSwitches = async (git) => {
  const output = await git(["config", "--show-scope", "--name-only", "-z", "--get-regexp", "^(filter|lfs)\\."]);
  if (output.code === 1)
    return [];
  if (output.failed)
    return null;
  const fields = output.text.split("\x00");
  const names = new Set;
  for (let index = 0;index + 1 < fields.length; index += 2) {
    const scope = fields[index];
    if (scope !== "local" && scope !== "worktree")
      continue;
    const key = fields[index + 1];
    if (key.toLowerCase().startsWith("lfs.extension."))
      return null;
    if (key.startsWith("filter."))
      names.add(key.slice("filter.".length, key.lastIndexOf(".")));
  }
  if (names.size > FILTERS || [...names].some((name) => name.includes("=")))
    return null;
  return [...names].flatMap((name) => ["clean=", "smudge=", "process=", "required=false"].flatMap((setting) => ["-c", `filter.${name}.${setting}`]));
};
var inside = (folder, root) => {
  const relative = path12.relative(root, folder);
  return relative !== ".." && !relative.startsWith(`..${path12.sep}`) && !path12.isAbsolute(relative);
};
var exists = (file) => stat4(file).then(() => true, () => false);
var operationOf = async (gitDirectory) => {
  for (const [marker, operation] of [
    ["rebase-merge", "rebase"],
    ["rebase-apply", "rebase"],
    ["MERGE_HEAD", "merge"],
    ["CHERRY_PICK_HEAD", "cherry-pick"],
    ["REVERT_HEAD", "revert"],
    ["BISECT_LOG", "bisect"]
  ]) {
    if (await exists(path12.join(gitDirectory, marker)))
      return operation;
  }
  return null;
};
var parseStatus = (text) => {
  const [head = "", ...records] = text.split("\x00");
  const files = [];
  for (let index = 0;index < records.length; index += 1) {
    const record = records[index];
    if (record.length < 4)
      continue;
    const code = record.slice(0, 2);
    files.push({ code, path: record.slice(3) });
    if (/[RC]/.test(code))
      index += 1;
  }
  return { head, files };
};
var expandFolders = async (git, files) => {
  const folders = files.filter((file) => file.code === "??" && file.path.endsWith("/"));
  if (!folders.length)
    return files;
  const list = (of) => git(["--literal-pathspecs", "ls-files", "--others", "--exclude-standard", "-z", "--", ...of.map((folder) => folder.path)]);
  const all = await list(folders);
  const listings = all.tooMuch ? [] : [all];
  if (all.tooMuch) {
    for (const folder of folders) {
      const one = await list([folder]);
      if (!one.tooMuch)
        listings.push(one);
    }
  }
  if (listings.some((listing) => listing.failed))
    return null;
  const paths = listings.flatMap((listing) => listing.text.split("\x00").filter(Boolean));
  return files.flatMap((file) => {
    if (!folders.includes(file))
      return [file];
    const inside = paths.filter((entry) => entry.startsWith(file.path));
    return !inside.length || inside.length > UNTRACKED_FOLDER_FILES || inside.includes(file.path) ? [file] : inside.map((entry) => ({ code: "??", path: entry }));
  });
};
var numbers = (text) => {
  const stats = new Map;
  const tokens = text.split("\x00");
  for (let index = 0;index < tokens.length; index += 1) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(tokens[index]);
    if (!match)
      continue;
    let file = match[3];
    if (!file) {
      file = tokens[index + 2] ?? "";
      index += 2;
    }
    const before = stats.get(file) ?? { insertions: 0, deletions: 0 };
    stats.set(file, { insertions: before.insertions + (Number(match[1]) || 0), deletions: before.deletions + (Number(match[2]) || 0) });
  }
  return stats;
};
var newLines = async (root, name) => {
  const file = path12.join(root, name);
  let handle = null;
  try {
    if (!inside(await realpath(path12.dirname(file)), root))
      return null;
    handle = await open2(file, constants5.O_RDONLY | (constants5.O_NOFOLLOW ?? 0) | (constants5.O_NONBLOCK ?? 0));
    const info = await handle.stat();
    if (!info.isFile() || info.size > NEW_FILE_BYTES)
      return null;
    const content = await handle.readFile();
    if (content.includes(0))
      return 0;
    let lines = 0;
    for (let at = content.indexOf(10);at !== -1; at = content.indexOf(10, at + 1))
      lines += 1;
    return content.length && content[content.length - 1] !== 10 ? lines + 1 : lines;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
};
var changesOf = async (git, root, files) => {
  const expanded = await expandFolders(git, files);
  if (!expanded)
    return null;
  const count = { files: expanded.length, additions: null, deletions: null };
  if (!expanded.length)
    return { changes: { files: 0, additions: 0, deletions: 0 }, failed: false, timedOut: false };
  const options = ["--numstat", "-z", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty"];
  const staged = await git(["diff", "--cached", ...options]);
  const working = staged.failed ? staged : await git(["diff-files", "-M", ...options]);
  if (working.failed)
    return { changes: count, failed: true, timedOut: working.timedOut };
  const stagedStats = numbers(staged.text);
  const workingStats = numbers(working.text);
  let counted = 0;
  for (const file of expanded) {
    if (counted >= NEW_FILES)
      break;
    const kind = file.code[1] !== " " ? file.code[1] : file.code[0];
    if (kind !== "?" && kind !== "A")
      continue;
    const target = file.code[1] === "?" || file.code[1] === "A" ? workingStats : stagedStats;
    if ((target.get(file.path)?.insertions ?? 0) > 0)
      continue;
    const lines = await newLines(root, file.path);
    if (lines === null)
      continue;
    target.set(file.path, { insertions: lines, deletions: 0 });
    counted += 1;
  }
  const all = [...stagedStats.values(), ...workingStats.values()];
  return {
    changes: { files: expanded.length, additions: all.reduce((sum, file) => sum + file.insertions, 0), deletions: all.reduce((sum, file) => sum + file.deletions, 0) },
    failed: false,
    timedOut: false
  };
};
var unpublished = async (git, branch, upstreamGone) => {
  const line = async (args) => {
    const output = await git(args);
    return output.failed ? "" : output.text.trim();
  };
  const resolves = async (ref) => !ref.startsWith("-") && !!await line(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  const parents = async () => {
    if (branch === "HEAD")
      return [];
    const recorded = await line(["config", "--get", `branch.${branch}.gh-merge-base`]);
    const created = (await line(["reflog", "show", "--format=%gs", `refs/heads/${branch}`, "--"])).split(`
`).reverse().map((subject) => /^branch: Created from (.+)$/.exec(subject.trim())?.[1]).find(Boolean) ?? "";
    let source = "";
    if (created && created !== branch && !created.startsWith("-") && !/^HEAD(@|$)|^[0-9a-f]{7,40}$/i.test(created)) {
      const full = await line(["rev-parse", "--symbolic-full-name", created]);
      if (full.startsWith("refs/heads/") || full.startsWith("refs/remotes/") && full.split("/").slice(3).join("/") !== branch)
        source = created;
    }
    const parent = recorded && recorded !== branch ? recorded : source;
    if (!parent)
      return [];
    const remotes = (await line(["remote"])).split(`
`).filter(Boolean);
    return [parent, ...remotes.map((remote) => `${remote}/${parent}`)];
  };
  const originHead = (await line(["symbolic-ref", "-q", "refs/remotes/origin/HEAD"])).replace(/^refs\/remotes\//, "");
  let base = null;
  for (const ref of [...await parents(), originHead, "origin/main", "origin/master", "main", "master"]) {
    if (ref && ref !== branch && await resolves(ref)) {
      base = ref;
      break;
    }
  }
  if (!base && !upstreamGone)
    return null;
  const count = await line(["rev-list", "--count", "--ignore-missing", "HEAD", "--not", ...base ? [base] : [], "--remotes", "--"]);
  return /^\d+$/.test(count) ? Number(count) : null;
};
var readRepository = async (folder, { command, commandTimeoutMs = COMMAND_TIMEOUT_MS, outputBytes = OUTPUT_BYTES } = {}) => {
  const none = { ...NOTHING, failed: false, timedOut: false };
  const broken = { ...NOTHING, failed: true, timedOut: false };
  if (!await stat4(folder).then((info) => info.isDirectory(), () => false))
    return none;
  const program = command ?? await findGit();
  if (!program)
    return broken;
  const deadline = Date.now() + Math.min(READ_TIMEOUT_MS, commandTimeoutMs * 4);
  let timedOut = false;
  let switches = [];
  let cwd = folder;
  const git = async (args) => {
    const output = await run(program, cwd, [
      "--no-optional-locks",
      "--no-pager",
      ...SETTINGS.flatMap((setting) => ["-c", setting]),
      ...switches,
      ...args
    ], Math.min(commandTimeoutMs, deadline - Date.now()), outputBytes);
    timedOut ||= output.timedOut;
    return output;
  };
  const found = await git(["rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"]);
  if (found.failed) {
    return /not a git repository|must be run in a work tree/i.test(found.stderr) ? none : { ...broken, timedOut };
  }
  const [top = "", gitDirectory = "", common = ""] = found.text.split(`
`);
  const [root, real] = await Promise.all([realpath(top), realpath(folder)]).catch(() => ["", ""]);
  if (!root || !inside(real, root))
    return none;
  const commonDirectory = path12.resolve(folder, common);
  const project = path12.basename(path12.basename(commonDirectory) === ".git" ? path12.dirname(commonDirectory) : root) || null;
  cwd = root;
  const result = { ...NOTHING, repository: true, project, failed: false, timedOut: false };
  result.operation = await operationOf(gitDirectory);
  const head = await git(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  result.branch = head.code === 1 ? "HEAD" : head.failed ? null : head.text.replace(/\n$/, "");
  const detached = head.code === 1;
  const filters = await filterSwitches(git);
  if (!filters)
    return { ...result, failed: true, timedOut };
  switches = filters;
  const status = await git(["status", "--porcelain", "-b", "-z", "-unormal", "--ahead-behind", "--ignore-submodules=dirty"]);
  if (status.failed)
    return { ...result, failed: true, timedOut };
  const { head: line, files } = parseStatus(status.text);
  const counted = await changesOf(git, root, files);
  result.changes = counted?.changes ?? null;
  const tracking = line.includes("...");
  const gone = /\[gone\]$/.test(line);
  const unborn = /^## (No commits yet on|Initial commit on) /.test(line);
  const count = (word) => Number(new RegExp(`\\[[^\\]]*\\b${word} (\\d+)`).exec(line)?.[1] ?? 0);
  if (!unborn) {
    if (tracking && !gone) {
      result.ahead = count("ahead");
      result.behind = count("behind");
    } else if (result.branch) {
      const earlier = timedOut;
      timedOut = false;
      result.ahead = await unpublished(git, result.branch, gone);
      if (timedOut)
        result.ahead = null;
      result.behind = result.ahead === null ? null : 0;
      timedOut ||= earlier;
    }
  }
  result.failed = timedOut || !counted || counted.failed || head.failed && !detached;
  result.timedOut = timedOut;
  return result;
};
var createRepositoryReads = ({ directoryOf, read = readRepository, now = Date.now }) => {
  const folders = new Map;
  return {
    async read(sessionId) {
      const folder = await directoryOf(sessionId);
      if (folder === null)
        return { schemaVersion: 1, sessionId, ...NOTHING, failed: false };
      let entry = folders.get(folder);
      if (!entry || now() - entry.endedAt >= entry.keepMs) {
        const startedAt = now();
        const started = { endedAt: Number.POSITIVE_INFINITY, keepMs: 0, value: read(folder) };
        const end = (failed, timedOut) => {
          started.endedAt = now();
          const shortest = failed ? FAILED_INTERVAL_MS : REPOSITORY_INTERVAL_MS;
          started.keepMs = timedOut ? MAX_INTERVAL_MS : Math.min(MAX_INTERVAL_MS, Math.max(shortest, (started.endedAt - startedAt) * DURATIONS_TO_WAIT));
        };
        started.value.then((result) => {
          end(result.failed, result.timedOut);
        }, () => {
          end(true, false);
        });
        folders.delete(folder);
        folders.set(folder, started);
        for (const oldest of folders.keys()) {
          if (folders.size <= FOLDERS)
            break;
          folders.delete(oldest);
        }
        entry = started;
      }
      const { timedOut: _timedOut, ...result } = await entry.value;
      return { schemaVersion: 1, sessionId, ...result };
    }
  };
};

// service/session-cost.ts
var SESSION_TREE_LIMIT = 1000;
var data = (column) => `CASE WHEN json_valid(${column}) THEN ${column} END`;
var field = (path) => `json_extract(data, '$.openchamber.${path}')`;
var text2 = (path) => `json_type(data, '$.openchamber.${path}') = 'text'`;
var linkedSessions = (database, sessions) => {
  const rows = database.prepare(`
    SELECT id, ${field("parentID")} AS parent FROM (
      SELECT id, ${data("metadata")} AS data FROM ${sessions}
      WHERE (parent_id IS NULL OR parent_id = '') AND instr(metadata, '"parentID"') > 0
    )
    WHERE ${field("kind")} IN ('workflow-agent', 'operator-child') AND ${text2("parentID")}
      AND NOT COALESCE(${field("kind")} = 'operator-child'
        AND ${text2("remoteOwner.hub")} AND ${field("remoteOwner.hub")} != ''
        AND ${text2("remoteOwner.hubLabel")}
        AND ${text2("remoteOwner.sessionId")} AND ${field("remoteOwner.sessionId")} != '', 0)
  `).all();
  const children = new Map;
  for (const { id, parent } of rows) {
    const siblings = children.get(parent);
    if (siblings)
      siblings.push(id);
    else
      children.set(parent, [id]);
  }
  return children;
};
var sessionTree = (database, sessions, columns, sessionId) => {
  const metadata = columns.has("metadata");
  const select = `SELECT id, ${columns.has("cost") ? "cost" : "NULL"} AS cost,
    ${columns.has("time_archived") ? "COALESCE(time_archived, 0) != 0" : "0"} AS archived,
    ${metadata ? `COALESCE(json_type(${data("metadata")}, '$.hidden') = 'true', 0)` : "0"} AS hidden
    FROM ${sessions}`;
  const one = database.prepare(`${select} WHERE id = ?`);
  const root = one.get(sessionId);
  if (!root)
    return;
  const subagents = database.prepare(`${select} WHERE parent_id = ?`);
  const linked = metadata ? linkedSessions(database, sessions) : new Map;
  const tree = [root];
  const counted = new Set([sessionId]);
  for (let index = 0;index < tree.length && tree.length <= SESSION_TREE_LIMIT; index += 1) {
    const parent = tree[index];
    const children = [
      ...subagents.all(parent.id),
      ...(linked.get(parent.id) ?? []).map((id) => one.get(id))
    ];
    for (const child of children) {
      if (child.hidden || child.archived && !parent.archived || counted.has(child.id))
        continue;
      counted.add(child.id);
      tree.push(child);
    }
  }
  return tree;
};
var readSessionCost = async (databasePath, sessionId) => {
  const result = { schemaVersion: 1, sessionId, state: "unavailable", total: null, own: null, subagents: null, subagentCount: 0 };
  const sqlite = await loadSqlite();
  if (!sqlite)
    return result;
  let database = null;
  try {
    database = openDatabase(sqlite, databasePath);
    database.exec("BEGIN");
    let readable = false;
    for (const { sessions } of STORES) {
      const columns = tableColumns(database, sessions);
      if (!columns.has("id") || !columns.has("parent_id"))
        continue;
      readable = true;
      const rows = sessionTree(database, sessions, columns, sessionId);
      if (!rows)
        continue;
      const root = rows[0];
      result.state = "ready";
      if (rows.length > SESSION_TREE_LIMIT)
        return result;
      result.subagentCount = rows.length - 1;
      let total = 0;
      for (const row of rows) {
        if (typeof row.cost !== "number" || !Number.isFinite(row.cost) || row.cost < 0)
          return result;
        total += row.cost;
      }
      const own = root.cost;
      return { ...result, total, own, subagents: total - own };
    }
    if (readable)
      result.state = "ready";
    return result;
  } catch {
    return result;
  } finally {
    database?.close();
  }
};

// service/dashboard-editing.ts
import path15 from "node:path";

// service/dashboard-writes-settings.ts
var id = optional(string2().check(_regex(/^[a-f0-9]{16}$/)));
var project = optional(string2().check(refine(isProjectId)));
var token = string2().check(_maxLength(100));
var path13 = array(string2()).check(_minLength(1), _maxLength(8));
var change = union([strictObject({ path: path13, remove: literal(true) }), strictObject({ path: path13, value: unknown() })]);
var saveBody = strictObject({
  scope: _enum(["user", "project"]),
  id,
  project,
  token,
  changes: array(change).check(_minLength(1), _maxLength(100))
});
var revertBody = strictObject({ id, project, token });
var named2 = (input) => Number(input.id !== undefined) + Number(input.project !== undefined);
var save = {
  body: saveBody,
  run: (input, context) => {
    if (named2(input) !== (input.scope === "user" ? 0 : 1))
      throw new WriteRefused("invalid-request");
    return saveSettings(input, context);
  }
};
var revert = {
  body: revertBody,
  run: (input, context) => {
    if (named2(input) !== 1)
      throw new WriteRefused("invalid-request");
    return revertProject(input, context);
  }
};
var settingsWrites = { "config-save": save, "config-revert": revert };

// service/dashboard-writes-directives.ts
var sent = { id: int(), version: string2() };
var sentBody = strictObject(sent);
var editBody = strictObject({ ...sent, content: string2().check(refine((text) => text.trim() !== "")) });
var MEMORY_COLUMNS = ["id", "content", "status", "promoted_at", "source_candidate_ids", "source_candidate_provenance", "created_at", "updated_at"];
var CANDIDATE_COLUMNS = ["id", "content", "session_id", "source_compartment_start", "source_compartment_end", "created_at"];
var PROFILE_COLUMNS = ["project_path", "project_memory_epoch", "project_user_profile_version", "updated_at"];
var bumpProfile = (database, now) => {
  database.run(`INSERT INTO project_state (project_path, project_memory_epoch, project_user_profile_version, updated_at)
    VALUES ('__global__', 0, 1, ?)
    ON CONFLICT(project_path) DO UPDATE SET
      project_user_profile_version = project_user_profile_version + 1,
      updated_at = excluded.updated_at`, now);
};
var directive = (database, id, status) => status ? database.get("SELECT * FROM user_memories WHERE id = ? AND status = ?", id, status) : database.get("SELECT * FROM user_memories WHERE id = ?", id);
var candidate = (database, id) => database.get("SELECT * FROM user_memory_candidates WHERE id = ?", id);
var global = { touches: () => ({ projects: [] }) };
var noText = { text: () => [] };
var statusWrite = (from, to) => ({
  body: sentBody,
  tables: { user_memories: MEMORY_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: directive(database, input.id, from), version: directiveVersion, sent: input.version }],
  ...global,
  ...noText,
  recovery: () => [],
  apply: (database, input, { now }) => {
    database.run("UPDATE user_memories SET status = ?, updated_at = ? WHERE id = ?", to, now, input.id);
    bumpProfile(database, now);
  }
});
var edit = {
  body: editBody,
  tables: { user_memories: MEMORY_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: directive(database, input.id), version: directiveVersion, sent: input.version }],
  ...global,
  text: (database, input) => [{ stored: String(directive(database, input.id).content), next: input.content.trim(), limit: Infinity }],
  recovery: (database, input) => [{ table: "user_memories", rows: [directive(database, input.id)] }],
  apply: (database, input, { now }) => {
    database.run("UPDATE user_memories SET content = ?, updated_at = ? WHERE id = ?", input.content.trim(), now, input.id);
    bumpProfile(database, now);
  }
};
var remove = {
  body: sentBody,
  tables: { user_memories: MEMORY_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: directive(database, input.id), version: directiveVersion, sent: input.version }],
  ...global,
  ...noText,
  recovery: (database, input) => [{ table: "user_memories", rows: [directive(database, input.id)] }],
  apply: (database, input, { now }) => {
    database.run("DELETE FROM user_memories WHERE id = ?", input.id);
    bumpProfile(database, now);
  }
};
var promote = {
  body: sentBody,
  tables: { user_memories: MEMORY_COLUMNS, user_memory_candidates: CANDIDATE_COLUMNS, project_state: PROFILE_COLUMNS },
  entries: (database, input) => [{ row: candidate(database, input.id), version: candidateVersion, sent: input.version }],
  ...global,
  ...noText,
  recovery: (database, input) => [{ table: "user_memory_candidates", rows: [candidate(database, input.id)] }],
  apply: (database, input, { now }) => {
    const source = candidate(database, input.id);
    const provenance = JSON.stringify([{
      candidate_id: input.id,
      session_id: source.session_id,
      source_compartment_start: source.source_compartment_start,
      source_compartment_end: source.source_compartment_end
    }]);
    database.run(`INSERT INTO user_memories (content, status, promoted_at, source_candidate_ids, source_candidate_provenance, created_at, updated_at)
      VALUES (?, 'active', ?, ?, ?, ?, ?)`, String(source.content), now, JSON.stringify([input.id]), provenance, now, now);
    database.run("DELETE FROM user_memory_candidates WHERE id = ?", input.id);
    bumpProfile(database, now);
  }
};
var removeCandidate = {
  body: sentBody,
  tables: { user_memory_candidates: CANDIDATE_COLUMNS },
  entries: (database, input) => [{ row: candidate(database, input.id), version: candidateVersion, sent: input.version }],
  ...global,
  ...noText,
  recovery: (database, input) => [{ table: "user_memory_candidates", rows: [candidate(database, input.id)] }],
  apply: (database, input) => {
    database.run("DELETE FROM user_memory_candidates WHERE id = ?", input.id);
  }
};
var directiveWrites = {
  "directive-edit": edit,
  "directive-dismiss": statusWrite("active", "dismissed"),
  "directive-restore": statusWrite("dismissed", "active"),
  "directive-delete": remove,
  "candidate-promote": promote,
  "candidate-delete": removeCandidate
};

// service/dashboard-writes-memories.ts
import { createHash as createHash8 } from "node:crypto";
var MOST = 200;
var entry2 = strictObject({ id: int(), version: string2() });
var entries = array(entry2).check(_minLength(1), _maxLength(MOST), refine((found) => new Set(found.map(({ id }) => id)).size === found.length));
var CATEGORIES = ["PROJECT_RULES", "ARCHITECTURE", "CONSTRAINTS", "CONFIG_VALUES", "NAMING"];
var COLUMNS = ["id", "project_path", "category", "content", "status", "expires_at", "updated_at"];
var TABLES = {
  memories: COLUMNS,
  memory_mutation_log: ["project_path", "mutation_type", "target_memory_id", "superseded_by_id", "category", "new_content", "queued_at"],
  project_state: ["project_path", "project_memory_epoch", "project_user_profile_version", "updated_at"],
  workspace_members: ["workspace_id", "project_path"]
};
var rowOf = (database, id) => database.get("SELECT * FROM memories WHERE id = ?", id);
var rowsOf3 = (database, named) => named.map(({ id }) => rowOf(database, id)).filter((row) => row !== undefined);
var sent2 = (database, named) => named.map(({ id, version }) => ({ row: rowOf(database, id), version: memoryVersion, sent: version }));
var storedOf = (row) => String(row.project_path);
var sharing = (database, rows) => {
  const found = new Set;
  for (const identity of new Set(rows.map((row) => identityOf(storedOf(row))))) {
    const workspace = database.get("SELECT workspace_id FROM workspace_members WHERE project_path = ?", identity)?.workspace_id;
    const members = typeof workspace === "number" ? database.all("SELECT project_path FROM workspace_members WHERE workspace_id = ?", workspace).map(storedOf) : [identity];
    for (const member of members)
      found.add(member);
  }
  return [...found];
};
var bumpEpochs = (database, identities, now) => {
  for (const identity of identities) {
    database.run(`INSERT INTO project_state (project_path, project_memory_epoch, project_user_profile_version, updated_at)
      VALUES (?, 1, 0, ?) ON CONFLICT(project_path) DO UPDATE SET
      project_memory_epoch = project_memory_epoch + 1, updated_at = excluded.updated_at`, identity, now);
  }
};
var log = (database, type, row, content, now) => {
  database.run(`INSERT INTO memory_mutation_log
    (project_path, mutation_type, target_memory_id, superseded_by_id, category, new_content, queued_at)
    VALUES (?, ?, ?, NULL, ?, ?, ?)`, identityOf(storedOf(row)), type, Number(row.id), String(row.category), content, now);
};
var statusBody = strictObject({ status: _enum(["active", "permanent", "archived"]), entries });
var statusPlan = (database, { status, entries: named }, now) => {
  const rows = rowsOf3(database, named);
  const expired = (row) => row.expires_at !== null && Number(row.expires_at) <= now;
  const cleared = rows.filter((row) => row.expires_at !== null && (status === "permanent" || status === "active" && expired(row)));
  const changed = status === "archived" ? [] : rows.filter((row) => row.status !== status || expired(row));
  const archived = status === "archived" ? rows.filter((row) => row.status !== "archived") : [];
  return { rows, cleared, archived, epochs: sharing(database, changed) };
};
var status2 = {
  body: statusBody,
  tables: TABLES,
  entries: (database, input) => sent2(database, input.entries),
  touches: (database, input, { now }) => {
    const { rows, epochs } = statusPlan(database, input, now);
    return { projects: [...rows.map(storedOf), ...epochs] };
  },
  text: () => [],
  recovery: (database, input, { now }) => [{ table: "memories", rows: statusPlan(database, input, now).cleared }],
  apply: (database, input, { now }) => {
    const { rows, cleared, archived, epochs } = statusPlan(database, input, now);
    for (const row of rows)
      database.run("UPDATE memories SET status = ?, updated_at = ? WHERE id = ?", input.status, now, Number(row.id));
    for (const row of cleared)
      database.run("UPDATE memories SET expires_at = NULL WHERE id = ?", Number(row.id));
    bumpEpochs(database, epochs, now);
    for (const row of archived)
      log(database, "archive", row, null, now);
  }
};
var hashOf2 = (content) => createHash8("md5").update(content.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");
var contentBody = strictObject({ id: int(), version: string2(), content: string2().check(refine((text) => text.trim() !== "")) });
var rewritten = (database, { id, content }) => {
  const row = rowOf(database, id);
  return String(row.content) === content.trim() ? undefined : row;
};
var linksOf = (database, id) => database.all("SELECT * FROM memory_verifications WHERE memory_id = ?", id);
var content = {
  body: contentBody,
  tables: {
    ...TABLES,
    memories: [...COLUMNS, "normalized_hash", "shareable", "classified_at", "mural_cue", "mural_cue_hash", "mural_cue_at", "mural_cue_rejection_count"],
    memory_verifications: ["memory_id"],
    memory_embeddings: ["memory_id"]
  },
  entries: (database, input) => [{ row: rowOf(database, input.id), version: memoryTextVersion, sent: input.version }],
  touches: (database, input) => ({ projects: [storedOf(rowOf(database, input.id))] }),
  text: (database, input) => [{ stored: String(rowOf(database, input.id).content), next: input.content.trim(), limit: Infinity }],
  recovery: (database, input) => {
    const row = rewritten(database, input);
    return row ? [{ table: "memories", rows: [row] }, { table: "memory_verifications", rows: linksOf(database, input.id) }] : [];
  },
  apply: (database, input, { now }) => {
    const row = rewritten(database, input);
    if (!row)
      return;
    const text = input.content.trim();
    database.run(`UPDATE memories SET content = ?, normalized_hash = ?, updated_at = ?, shareable = 0, classified_at = NULL,
      mural_cue = NULL, mural_cue_hash = NULL, mural_cue_at = NULL, mural_cue_rejection_count = 0 WHERE id = ?`, text, hashOf2(text), now, input.id);
    database.run("DELETE FROM memory_verifications WHERE memory_id = ?", input.id);
    database.run("DELETE FROM memory_embeddings WHERE memory_id = ?", input.id);
    log(database, "update", row, text, now);
  }
};
var categoryBody = strictObject({ id: int(), version: string2(), category: _enum(CATEGORIES) });
var moved = (database, { id, category }) => {
  const row = rowOf(database, id);
  return row.category === category ? [] : [row];
};
var category = {
  body: categoryBody,
  tables: TABLES,
  entries: (database, input) => sent2(database, [input]),
  touches: (database, input) => ({ projects: [storedOf(rowOf(database, input.id)), ...sharing(database, moved(database, input))] }),
  text: () => [],
  recovery: () => [],
  apply: (database, input, { now }) => {
    const rows = moved(database, input);
    if (!rows.length)
      return;
    database.run("UPDATE memories SET category = ?, updated_at = ? WHERE id = ?", input.category, now, input.id);
    bumpEpochs(database, sharing(database, rows), now);
  }
};
var DELETE_TABLES = { ...TABLES, memory_verifications: ["memory_id"], memory_embeddings: ["memory_id"] };
var keptOf = (database, rows) => [
  { table: "memories", rows },
  { table: "memory_verifications", rows: rows.flatMap((row) => linksOf(database, Number(row.id))) }
];
var erase = (database, row, now) => {
  const id = Number(row.id);
  log(database, "delete", row, null, now);
  database.run("DELETE FROM memory_verifications WHERE memory_id = ?", id);
  database.run("DELETE FROM memory_embeddings WHERE memory_id = ?", id);
  database.run("DELETE FROM memories WHERE id = ?", id);
};
var deleteBody = strictObject({ id: int(), version: string2() });
var remove2 = {
  body: deleteBody,
  tables: DELETE_TABLES,
  entries: (database, input) => sent2(database, [input]),
  touches: (database, input) => ({ projects: [storedOf(rowOf(database, input.id))] }),
  text: () => [],
  recovery: (database, input) => keptOf(database, [rowOf(database, input.id)]),
  apply: (database, input, { now }) => erase(database, rowOf(database, input.id), now)
};
var bulkDeleteBody = strictObject({ entries });
var removeSeveral = {
  body: bulkDeleteBody,
  tables: DELETE_TABLES,
  entries: (database, input) => sent2(database, input.entries),
  touches: (database, input) => ({ projects: rowsOf3(database, input.entries).map(storedOf) }),
  text: () => [],
  recovery: (database, input) => keptOf(database, rowsOf3(database, input.entries)),
  apply: (database, input, { now }) => {
    for (const row of rowsOf3(database, input.entries))
      erase(database, row, now);
  }
};
var memoryWrites = {
  "memory-status": status2,
  "memory-content": content,
  "memory-category": category,
  "memory-delete": remove2,
  "memory-bulk-delete": removeSeveral
};

// service/dashboard-writes-notes.ts
var sent3 = { id: int(), version: string2() };
var sentBody2 = strictObject(sent3);
var editBody2 = strictObject({ ...sent3, content: string2().check(refine((text) => text.trim() !== "")) });
var COLUMNS2 = ["id", "type", "status", "content", "session_id", "project_path", "surface_condition", "created_at", "updated_at"];
var LISTED = {
  any: "((type = 'session' AND status = 'active') OR (type = 'smart' AND status != 'dismissed'))",
  session: "type = 'session' AND status = 'active'",
  smart: "type = 'smart' AND status != 'dismissed'"
};
var note2 = (database, id, listed = "any") => database.get(`SELECT * FROM notes WHERE id = ? AND ${LISTED[listed]}`, id);
var projectsOf = (row) => ({
  projects: row?.project_path ? [String(row.project_path)] : [],
  sessions: row?.session_id ? [String(row.session_id)] : []
});
var write = (body, listed, text, apply) => ({
  body,
  tables: { notes: COLUMNS2 },
  entries: (database, input) => [{ row: note2(database, input.id, listed), version: noteVersion, sent: input.version }],
  touches: (database, input) => projectsOf(note2(database, input.id, listed)),
  text,
  recovery: (database, input) => [{ table: "notes", rows: [note2(database, input.id, listed)] }],
  apply
});
var noteWrites = {
  "note-edit": write(editBody2, "session", (database, input) => [{ stored: String(note2(database, input.id).content), next: input.content, limit: RECORD_CHARACTERS }], (database, input, { now }) => {
    database.run("UPDATE notes SET content = ?, updated_at = ? WHERE id = ?", input.content, now, input.id);
  }),
  "note-delete": write(sentBody2, "any", () => [], (database, input) => {
    database.run("DELETE FROM notes WHERE id = ?", input.id);
  }),
  "note-dismiss": write(sentBody2, "smart", () => [], (database, input, { now }) => {
    database.run("UPDATE notes SET status = 'dismissed', updated_at = ? WHERE id = ?", now, input.id);
  })
};

// service/dashboard-writes-workspaces.ts
var notAllowed = () => new WriteRefused("not-allowed");
var TABLES2 = {
  workspaces: ["id", "name", "created_at", "updated_at", "share_categories"],
  workspace_members: ["workspace_id", "project_path", "display_name", "display_path", "added_at"],
  project_state: ["project_path", "project_memory_epoch", "project_user_profile_version", "updated_at"]
};
var readProjectList = async (paths) => {
  const { value } = await readBoth(paths, (magicContext, openCode) => {
    const sessions = readSessions(magicContext, openCode);
    const index = sessions && readProjectIndex(magicContext, openCode, sessions);
    if (!sessions || !index || !workspacesReady(magicContext))
      return null;
    const known = new Map;
    const cards = cardProjects(sessions);
    const memories = hasColumns(tableColumns(magicContext, "memories"), "project_path", "status") ? magicContext.prepare("SELECT DISTINCT project_path FROM memories WHERE status = 'active'").all() : [];
    const members = magicContext.prepare("SELECT project_path, display_name, display_path FROM workspace_members").all();
    const picker = new Map(members.map((row) => [stringValue(row.project_path) ?? "", row]));
    const identities = new Set([...cards.keys(), ...picker.keys(), ...memories.map((row) => identityOf(stringValue(row.project_path) ?? ""))]);
    for (const identity of identities) {
      if (!identity)
        continue;
      const project = index.projects.get(identity);
      const member = picker.get(identity);
      const path = project?.path ?? stringValue(member?.display_path) ?? "";
      known.set(identity, {
        card: cards.get(identity) ?? null,
        name: project?.name || stringValue(member?.display_name) || shortIdentity(identity),
        path
      });
    }
    return known;
  });
  if (!value)
    throw new WriteRefused("unavailable");
  const isHome = homeProject();
  return new Map([...value].map(([identity, project]) => [identity, { ...project, home: isHome(identity, project.path) || isHome(identity, project.card?.folder ?? "") }]));
};
var members2 = (database, id) => database.all(MEMBERS_SQL, id);
var workspace = (database, id) => database.get("SELECT id, name, share_categories FROM workspaces WHERE id = ?", id);
var entry3 = (database, id, sent) => {
  const row = workspace(database, id);
  return { row: row && versionRow(row, members2(database, id)), version: workspaceVersion, sent };
};
var stored = (database, id) => [
  { table: "workspaces", rows: database.all("SELECT * FROM workspaces WHERE id = ?", id) },
  { table: "workspace_members", rows: database.all("SELECT * FROM workspace_members WHERE workspace_id = ? ORDER BY project_path", id) }
];
var bumpEpochs2 = (database, projects, now) => {
  for (const project of new Set(projects)) {
    if (!project)
      continue;
    database.run(`INSERT INTO project_state (project_path, project_memory_epoch, project_user_profile_version, updated_at)
      VALUES (?, 1, 0, ?)
      ON CONFLICT(project_path) DO UPDATE SET
        project_memory_epoch = project_memory_epoch + 1,
        updated_at = excluded.updated_at`, project, now);
  }
};
var paths = (rows) => rows.map((row) => row.project_path);
var touch = (database, id, now) => database.run("UPDATE workspaces SET updated_at = ? WHERE id = ?", now, id);
var insertMember = (database, id, member, now) => database.run(`INSERT INTO workspace_members (workspace_id, project_path, display_name, display_path, added_at) VALUES (?, ?, ?, ?, ?)`, id, member.project_path, member.display_name, member.display_path, now);
var removeMember = (database, id, project) => database.run("DELETE FROM workspace_members WHERE workspace_id = ? AND project_path = ?", id, project);
var rename = (database, id, project, name) => database.run("UPDATE workspace_members SET display_name = ? WHERE workspace_id = ? AND project_path = ?", name, id, project);
var nameTaken = (database, name) => database.get("SELECT 1 FROM workspaces WHERE name = ?", name) !== undefined;
var trimmed = (name) => {
  const text = name.trim();
  if (!text)
    throw notAllowed();
  return text;
};
var create2 = {
  body: strictObject({ name: string2() }),
  tables: TABLES2,
  entries: () => [],
  touches: () => ({ projects: [] }),
  text: (_database, { name }) => [{ stored: null, next: name, limit: Infinity }],
  recovery: () => [],
  apply: (database, input, { now }) => {
    const name = trimmed(input.name);
    if (nameTaken(database, name))
      throw new WriteRefused("name-taken");
    database.run("INSERT INTO workspaces (name, created_at, updated_at) VALUES (?, ?, ?)", name, now, now);
  }
};
var chosen = { id: int(), version: string2() };
var remove3 = {
  body: strictObject(chosen),
  tables: TABLES2,
  entries: (database, { id, version }) => [entry3(database, id, version)],
  touches: (database, { id }) => ({ projects: paths(members2(database, id)) }),
  text: () => [],
  recovery: (database, { id }) => stored(database, id),
  apply: (database, { id }, { now }) => {
    const old = paths(members2(database, id));
    database.run("DELETE FROM workspaces WHERE id = ?", id);
    bumpEpochs2(database, old, now);
  }
};
var category2 = _enum(SHARE_CATEGORIES);
var saveBody2 = strictObject({
  ...chosen,
  name: optional(string2()),
  add: optional(array(strictObject({ identity: string2(), name: optional(string2()) }))),
  remove: optional(array(string2())),
  displayNames: optional(array(strictObject({ identity: string2(), name: string2() }))),
  shareCategories: optional(array(category2))
});
var plan = (database, input, projects) => {
  const current = workspace(database, input.id);
  const old = members2(database, input.id);
  const byIdentity = new Map(old.map((member) => [identityOf(member.project_path), member]));
  const removed = new Map((input.remove ?? []).map((given) => {
    const identity = identityOf(given);
    const member = byIdentity.get(identity);
    if (!member)
      throw notAllowed();
    return [identity, member];
  }));
  const elsewhere = new Set(database.all("SELECT project_path FROM workspace_members").map((row) => identityOf(String(row.project_path))));
  const added = new Map;
  for (const given of input.add ?? []) {
    const identity = identityOf(given.identity);
    const project = projects?.get(identity);
    if (!project || project.home || added.has(identity) || removed.has(identity) || elsewhere.has(identity))
      throw notAllowed();
    added.set(identity, {
      project_path: identity,
      display_name: given.name === undefined ? project.name : trimmed(given.name),
      display_path: project.path
    });
  }
  const final = new Map([...byIdentity].filter(([identity]) => !removed.has(identity)));
  for (const [identity, member] of added)
    final.set(identity, member);
  const names = new Map([...final].map(([identity, member]) => [identity, member.display_name]));
  const renamed = [];
  for (const change of input.displayNames ?? []) {
    const identity = identityOf(change.identity);
    const member = final.get(identity);
    if (!member)
      throw notAllowed();
    const name = trimmed(change.name);
    names.set(identity, name);
    if (added.has(identity))
      member.display_name = name;
    else if (member.display_name !== name)
      renamed.push({ member, name });
  }
  if (new Set(names.values()).size !== names.size)
    throw new WriteRefused("name-taken");
  if (final.size > MAX_MEMBERS)
    throw notAllowed();
  const given = input.name === undefined ? current.name : trimmed(input.name);
  const name = given === current.name ? null : given;
  if (name !== null && nameTaken(database, name))
    throw new WriteRefused("name-taken");
  const categories = input.shareCategories && SHARE_CATEGORIES.filter((item) => input.shareCategories.includes(item));
  const shared = categories !== undefined && JSON.stringify(categories) !== JSON.stringify(shareCategories(current.share_categories));
  return { current, old, removed, added, renamed, names, name, categories, shared };
};
var save2 = {
  body: saveBody2,
  tables: TABLES2,
  prepare: async (input, context) => input.add?.length ? readProjectList(context.paths) : null,
  entries: (database, { id, version }) => [entry3(database, id, version)],
  touches: (database, { id, add = [] }) => ({ projects: [...paths(members2(database, id)), ...add.map(({ identity }) => identity)] }),
  text: (database, input, { prepared }) => {
    const { current, added, renamed, name } = plan(database, input, prepared);
    return [
      ...name === null ? [] : [{ stored: current.name, next: name }],
      ...renamed.map(({ member, name: next }) => ({ stored: member.display_name, next })),
      ...(input.add ?? []).flatMap(({ name: next }) => next === undefined ? [] : [{ stored: null, next }]),
      ...(input.displayNames ?? []).flatMap(({ identity, name: next }) => added.has(identityOf(identity)) ? [{ stored: null, next }] : [])
    ].map((change) => ({ ...change, limit: Infinity }));
  },
  recovery: (database, input, { prepared }) => {
    const { removed, renamed, name, shared } = plan(database, input, prepared);
    return removed.size || renamed.length || name !== null || shared ? stored(database, input.id) : [];
  },
  apply: (database, input, { now, prepared }) => {
    const { old, removed, added, renamed, names, name, categories, shared } = plan(database, input, prepared);
    const { id } = input;
    if (name !== null)
      database.run("UPDATE workspaces SET name = ? WHERE id = ?", name, id);
    for (const member of removed.values())
      removeMember(database, id, member.project_path);
    const taken = new Set(names.values());
    renamed.forEach(({ member }, index) => {
      let temporary = `__magic_context_tmp_${id}_${now}_${index}`;
      while (taken.has(temporary))
        temporary += "_";
      taken.add(temporary);
      rename(database, id, member.project_path, temporary);
    });
    for (const member of added.values())
      insertMember(database, id, member, now);
    for (const { member, name: next } of renamed)
      rename(database, id, member.project_path, next);
    if (categories)
      database.run("UPDATE workspaces SET share_categories = ? WHERE id = ?", JSON.stringify(categories), id);
    touch(database, id, now);
    if (removed.size || added.size || renamed.length || shared)
      bumpEpochs2(database, [...paths(old), ...added.keys()], now);
  }
};
var side = strictObject(chosen);
var moveBody = strictObject({ identity: string2(), to: side, from: optional(side) });
var memberOf = (database, identity) => database.all("SELECT workspace_id, project_path, display_name, display_path FROM workspace_members").find((row) => identityOf(row.project_path) === identity);
var movePlan = (database, input, projects) => {
  const identity = identityOf(input.identity);
  const project = projects.get(identity);
  if (!project?.card || project.home)
    throw notAllowed();
  const current = memberOf(database, identity);
  if (current?.workspace_id !== input.from?.id)
    throw new WriteRefused("changed");
  if (current?.workspace_id === input.to.id)
    throw notAllowed();
  const joined = members2(database, input.to.id);
  const added = {
    project_path: identity,
    display_name: current?.display_name ?? project.card.name,
    display_path: project.card.folder || current?.display_path || project.path
  };
  if (joined.some((member) => member.display_name === added.display_name))
    throw new WriteRefused("name-taken");
  if (joined.length >= MAX_MEMBERS)
    throw notAllowed();
  const left = current ? members2(database, current.workspace_id) : [];
  return { current, added, epochs: [...paths(left), ...paths(joined), identity] };
};
var move = {
  body: moveBody,
  tables: TABLES2,
  prepare: async (_input, context) => readProjectList(context.paths),
  entries: (database, { to, from }) => [to, ...from ? [from] : []].map(({ id, version }) => entry3(database, id, version)),
  touches: (database, { identity, to, from }) => ({
    projects: [...[to, ...from ? [from] : []].flatMap(({ id }) => paths(members2(database, id))), identity]
  }),
  text: () => [],
  recovery: (database, input, { prepared }) => {
    const { current } = movePlan(database, input, prepared);
    return current ? stored(database, current.workspace_id) : [];
  },
  apply: (database, input, { now, prepared }) => {
    const { current, added, epochs } = movePlan(database, input, prepared);
    if (current) {
      removeMember(database, current.workspace_id, current.project_path);
      touch(database, current.workspace_id, now);
    }
    insertMember(database, input.to.id, added, now);
    touch(database, input.to.id, now);
    bumpEpochs2(database, epochs, now);
  }
};
var workspaceWrites = {
  "workspace-move": move,
  "workspace-create": create2,
  "workspace-delete": remove3,
  "workspace-save": save2
};

// service/dashboard-writes.ts
var dashboardWrites = {
  ...directiveWrites,
  ...memoryWrites,
  ...noteWrites,
  ...workspaceWrites,
  ...settingsWrites
};

// service/recovery.ts
import { randomBytes as randomBytes4 } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import fs9 from "node:fs/promises";
import path14 from "node:path";
var ROWS = "recovery";
var CONFIG_BACKUPS = "config-backups";
var KEPT_ACTIONS = 100;
var COPY_NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-\d{8}-[0-9a-f]{8}\.json$/;
var saved = 0;
var rowFolder = (dataDirectory) => {
  const folder = path14.join(dataDirectory, ROWS);
  mkdirSync(folder, { recursive: true, mode: 448 });
  if (!lstatSync(folder).isDirectory())
    throw new Error("Not a folder");
  chmodSync(folder, 448);
  return folder;
};
var sync = (file) => {
  const handle = openSync(file, "r");
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
};
var remove4 = (file) => {
  try {
    unlinkSync(file);
  } catch {}
};
var json = (value) => JSON.stringify(value, (_key, part) => typeof part === "bigint" ? String(part) : part instanceof Uint8Array ? { base64: Buffer.from(part).toString("base64") } : part);
var createRecoveryStore = (dataDirectory) => ({
  save: (action, kept) => {
    const folder = rowFolder(dataDirectory);
    const time = new Date().toISOString();
    saved += 1;
    const file = path14.join(folder, `${time.replaceAll(":", "-")}-${String(saved).padStart(8, "0")}-${randomBytes4(4).toString("hex")}.json`);
    const handle = openSync(file, "wx", 384);
    try {
      writeFileSync(handle, json({ action, time, kept }));
      fsyncSync(handle);
      sync(folder);
    } catch (error) {
      remove4(file);
      throw error;
    } finally {
      closeSync(handle);
    }
    return {
      discard: () => remove4(file),
      done: () => {
        try {
          const copies = readdirSync(folder).filter((name) => COPY_NAME.test(name)).sort();
          for (const name of copies.slice(0, -KEPT_ACTIONS))
            remove4(path14.join(folder, name));
        } catch {}
      }
    };
  }
});
var countCopies = async (dataDirectory) => {
  let count = 0;
  for (const name of [ROWS, CONFIG_BACKUPS]) {
    try {
      const folder = path14.join(dataDirectory, name);
      if (!(await fs9.lstat(folder)).isDirectory())
        continue;
      const found = await fs9.readdir(folder, { recursive: true, withFileTypes: true });
      count += found.filter((entry) => entry.isFile()).length;
    } catch (error) {
      if (error.code !== "ENOENT")
        return null;
    }
  }
  return count;
};
var clearCopies = async (dataDirectory) => {
  const results = await Promise.allSettled([ROWS, CONFIG_BACKUPS].map((name) => fs9.rm(path14.join(dataDirectory, name), { recursive: true, force: true })));
  if (results.some((result) => result.status === "rejected"))
    throw new Error("Not all copies were removed");
};

// service/dashboard-editing.ts
var SETTING = "allow-editing";
var CLEAR = "recovery-clear";
var MAX_BODY_BYTES = 64 * 1024;
var SETTING_TIMEOUT_MS = 5000;
var STATUS = {
  "editing-off": 403,
  "setting-unreadable": 503,
  "invalid-request": 400,
  "too-large": 413,
  unavailable: 409,
  "sqlite-unsupported": 409,
  "database-missing": 409,
  "schema-unsupported": 409,
  "managed-project": 409,
  changed: 409,
  "text-not-editable": 409,
  "name-taken": 409,
  "not-allowed": 409,
  busy: 503,
  "copy-failed": 500,
  "write-failed": 500,
  "service-busy": 429,
  "file-not-editable": 409,
  duplicate: 409,
  "clear-failed": 500
};
var CONFIG_CODES = {
  written: null,
  unchanged: null,
  invalid_request: "invalid-request",
  key_refused: "not-allowed",
  value_refused: "not-allowed",
  changed: "changed",
  unreadable: "file-not-editable",
  too_large: "file-not-editable",
  unparsable: "file-not-editable",
  duplicate_key: "file-not-editable",
  shape_mismatch: "file-not-editable",
  link_refused: "file-not-editable",
  legacy_config: "file-not-editable",
  backup_failed: "copy-failed",
  write_failed: "write-failed"
};
var refused = (code, status = STATUS[code]) => ({ status, body: { error: code } });
var notFound = { status: 404, body: { error: "not-found" } };
var readBody = (request) => new Promise((resolve, reject) => {
  const chunks = [];
  let bytes = 0;
  if (Number(request.headers["content-length"]) > MAX_BODY_BYTES) {
    request.resume();
    resolve(null);
    return;
  }
  request.on("data", (chunk) => {
    bytes += chunk.length;
    if (bytes <= MAX_BODY_BYTES)
      chunks.push(chunk);
    else {
      chunks.length = 0;
      resolve(null);
    }
  });
  request.on("end", () => resolve(Buffer.concat(chunks)));
  request.on("error", reject);
});
var parseJson = (bytes) => {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return;
  }
};
var sqliteVersionHere = async () => {
  const sqlite = await loadSqlite();
  if (!sqlite)
    return "0";
  const database = new sqlite.DatabaseSync(":memory:");
  try {
    return String(database.prepare("SELECT sqlite_version() AS version").get().version);
  } finally {
    database.close();
  }
};
var createEditing = (config, options = {}) => {
  const writes = options.writes ?? dashboardWrites;
  const recovery = options.dataDirectory ? createRecoveryStore(options.dataDirectory) : null;
  const known = (name) => name === CLEAR || Object.hasOwn(writes, name);
  let last = Promise.resolve();
  const inTurn = (task) => {
    const next = last.then(task);
    last = next.catch(() => {
      return;
    });
    return next;
  };
  const allowed = async () => {
    if (!options.readSettings)
      throw new Error("no host");
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), options.settingTimeoutMs ?? SETTING_TIMEOUT_MS);
    });
    try {
      return (await Promise.race([options.readSettings(), late]))[SETTING] === "true";
    } finally {
      clearTimeout(timer);
    }
  };
  const clear = async (bytes) => {
    if (!strictObject({}).safeParse(parseJson(bytes)).success)
      return refused("invalid-request");
    if (!options.dataDirectory)
      return refused("unavailable");
    try {
      await inTurn(() => clearCopies(options.dataDirectory));
    } catch {
      return refused("clear-failed");
    }
    return { status: 200, body: { done: true } };
  };
  const runConfig = async (write, input) => {
    if (!options.dataDirectory)
      return refused("copy-failed");
    const backupDir = path15.join(options.dataDirectory, CONFIG_BACKUPS);
    let code;
    try {
      code = CONFIG_CODES[(await inTurn(() => write.run(input, { paths: config.paths, now: Date.now(), backupDir }))).code];
    } catch (error) {
      if (error instanceof WriteRefused)
        return refused(error.code);
    }
    if (code === undefined)
      return { status: 500, body: { error: "result-unknown" } };
    return code === null ? { status: 200, body: { done: true } } : refused(code);
  };
  const run = async (name, request) => {
    if (!known(name))
      return notFound;
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers["content-type"] ?? ""))
      return refused("invalid-request", 415);
    const bytes = await readBody(request);
    if (!bytes)
      return refused("too-large");
    if (name === CLEAR)
      return clear(bytes);
    const write = writes[name];
    let on;
    try {
      on = await allowed();
    } catch {
      return refused("setting-unreadable");
    }
    if (!on)
      return refused("editing-off");
    if (!("run" in write) && !sqliteSupported(options.sqliteVersion ?? await sqliteVersionHere()))
      return refused("sqlite-unsupported");
    const input = write.body.safeParse(parseJson(bytes));
    if (!input.success)
      return refused("invalid-request");
    if (config.state === "invalid")
      return refused("unavailable");
    if ("run" in write)
      return runConfig(write, input.data);
    try {
      await inTurn(() => runDataWrite({ name, write, input: input.data, paths: config.paths, recovery }));
    } catch (error) {
      return refused(error instanceof WriteRefused ? error.code : "write-failed");
    }
    return { status: 200, body: { done: true } };
  };
  return {
    state: async () => ({
      schemaVersion: 1,
      observedAt: new Date().toISOString(),
      state: "ready",
      editing: await allowed().catch(() => false),
      copies: options.dataDirectory ? await countCopies(options.dataDirectory) : 0
    }),
    write: async (url, request) => {
      const name = url.pathname.slice("/dashboard/write/".length);
      const reply = await (url.search ? Promise.resolve(known(name) ? refused("invalid-request") : notFound) : run(name, request));
      request.resume();
      return reply;
    }
  };
};

// service/log-tail.ts
import { createHash as createHash9, randomBytes as randomBytes5 } from "node:crypto";
import fs10 from "node:fs/promises";
var MAX_BOOTSTRAP_BYTES = 256 * 1024;
var MAX_READ_BYTES2 = 64 * 1024;
var MAX_LINE_BYTES = 8 * 1024;
var MAX_RETAINED_EVENTS = 500;
var MAX_PAGE_EVENTS = 100;
var MAX_SEEN_EVENTS = 2000;
var MAX_CURSORS = 256;
var CURSOR_TTL_MS = 10 * 60 * 1000;
var LOG_FRESHNESS_MS = 1e4;
var LOG_SWITCH_MS = 60000;
var MAX_REQUEST_SESSIONS = 200;
var REQUEST_LINE = /^\[([^\]]{1,40})\] \[rpc\] (recomp|wrapup|embed start) requested for session (ses_[A-Za-z0-9_-]{1,80})(?: \(keep \d{1,6}\))?$/;
var logCategory = (message) => {
  const lower = message.toLowerCase();
  if (lower.startsWith("rust pass:"))
    return "transform";
  if (lower.startsWith("v2 usage: inputtokens="))
    return "cache";
  if (lower.includes("dreamer"))
    return "dreamer";
  if (lower.includes("historian") || lower.includes("compart"))
    return "historian";
  if (lower.includes("transform") || lower.includes("material"))
    return "transform";
  if (lower.includes("cache") || lower.includes("tokens.input"))
    return "cache";
  if (lower.includes("session.status") || lower.includes("stream") || lower.includes("receive") || lower.includes("complete") || lower.includes("event"))
    return "stream";
  return null;
};
var parsedTime = (value) => {
  if (!value)
    return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
};
var hasSupportedEnvelope = (line) => /^\[([^\]]+)\]\s*\[magic-context\](?:\[[^\]]+\])?/i.test(line) || /^\S+\s+(TRACE|DEBUG|INFO|WARN|ERROR)\s+/i.test(line);
var parseMagicContextLogLine = (line) => {
  if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES)
    return null;
  const legacy = line.match(/^\[([^\]]+)\]\s*\[magic-context\](?:\[[^\]]+\])?\s*(.*)$/i);
  const fleet = line.match(/^(\S+)\s+(TRACE|DEBUG|INFO|WARN|ERROR)\s+(.*)$/i);
  const time = legacy?.[1] ?? fleet?.[1];
  const message = legacy?.[2] ?? fleet?.[3];
  if (!message)
    return null;
  const category = logCategory(message);
  if (!category)
    return null;
  const numberIn = (name) => {
    const match = message.match(new RegExp(`(?:${name})\\s*[=: ]\\s*(\\d{1,16})`, "i"));
    if (!match)
      return null;
    const value = Number(match[1]);
    return Number.isSafeInteger(value) ? value : null;
  };
  const level = fleet?.[2]?.toLowerCase();
  const normalizedLevel = level === "trace" || level === "debug" || level === "warn" || level === "error" ? level : "info";
  return {
    at: parsedTime(time),
    level: normalizedLevel,
    category,
    inputTokens: numberIn("tokens(?:\\.input| input)|^v2 usage: inputTokens"),
    cacheRead: numberIn("cache(?:\\.read| read)"),
    cacheWrite: numberIn("cache(?:\\.write| write)")
  };
};
var eventId = (event) => createHash9("sha256").update(JSON.stringify(event)).digest("hex");

class MagicContextLogTailProvider {
  candidates;
  filePath;
  identity = null;
  offset = 0;
  partialLine = Buffer.alloc(0);
  discardUntilNewline = false;
  initialized = false;
  sequence = 0;
  retained = [];
  seen = new Map;
  cursors = new Map;
  gapHistory = [];
  gapVersion = 0;
  sourceState = "unknown";
  observedAt = null;
  lastGoodAt = null;
  nonEmptyLines = 0;
  supportedEnvelopeSeen = false;
  formatGapRecorded = false;
  scanning = null;
  commandRequests = new Map;
  constructor(filePath, fallbacks = []) {
    this.filePath = filePath;
    this.candidates = [filePath, ...fallbacks];
  }
  status(now = Date.now()) {
    const ageMs = this.lastGoodAt === null ? null : Math.max(0, now - this.lastGoodAt);
    const freshness = this.lastGoodAt === null ? "unknown" : (this.sourceState === "ready" || this.sourceState === "partial") && ageMs !== null && ageMs <= LOG_FRESHNESS_MS ? "fresh" : "stale";
    return {
      source: "magic-context-log",
      state: this.sourceState,
      observedAt: this.observedAt,
      freshness,
      ageMs,
      capabilities: [
        { id: "log.incremental-tail", state: this.sourceState === "ready" || this.sourceState === "partial" ? "available" : "unavailable" },
        { id: "log.metadata-parser", state: this.sourceState === "partial" ? "partial" : this.sourceState === "ready" ? "available" : "unavailable" }
      ]
    };
  }
  refresh(now = Date.now()) {
    this.scanning ??= this.scan(now).finally(() => {
      this.scanning = null;
    });
    return this.scanning;
  }
  requests(sessionId) {
    if (this.lastGoodAt === null)
      return null;
    return { ...this.commandRequests.get(sessionId) ?? { recomp: null, wrapup: null, embed: null } };
  }
  recordRequest(line) {
    const match = line.match(REQUEST_LINE);
    const at = parsedTime(match?.[1]);
    if (!match || !at)
      return;
    const command = match[2] === "embed start" ? "embed" : match[2];
    const current = this.commandRequests.get(match[3]) ?? { recomp: null, wrapup: null, embed: null };
    this.commandRequests.delete(match[3]);
    this.commandRequests.set(match[3], { ...current, [command]: at });
    if (this.commandRequests.size > MAX_REQUEST_SESSIONS) {
      const oldest = this.commandRequests.keys().next().value;
      if (oldest)
        this.commandRequests.delete(oldest);
    }
  }
  async poll(cursor, now = Date.now()) {
    await this.refresh(now);
    this.expireCursors(now);
    const gaps = new Set;
    let afterSequence;
    let priorGapVersion = 0;
    if (cursor === null) {
      const first = this.retained[0]?.sequence ?? this.sequence + 1;
      afterSequence = Math.max(first - 1, this.sequence - MAX_PAGE_EVENTS);
    } else {
      const state = this.cursors.get(cursor);
      if (!state) {
        gaps.add("cursor-expired");
        afterSequence = Math.max((this.retained[0]?.sequence ?? this.sequence + 1) - 1, this.sequence - MAX_PAGE_EVENTS);
      } else {
        afterSequence = state.sequence;
        priorGapVersion = state.gapVersion;
        this.cursors.delete(cursor);
        if (this.retained.length && afterSequence < this.retained[0].sequence - 1)
          gaps.add("retention");
      }
    }
    for (const gap of this.gapHistory) {
      if (gap.version > priorGapVersion)
        gaps.add(gap.reason);
    }
    const page = this.retained.filter((entry) => entry.sequence > afterSequence).slice(0, MAX_PAGE_EVENTS);
    const nextSequence = page.length ? page[page.length - 1].sequence : this.sequence;
    const nextCursor = this.createCursor(nextSequence, now);
    const status = this.status(now);
    if (status.state === "missing" || status.state === "error" || status.state === "unsupported")
      gaps.add("source-unavailable");
    return {
      state: status.state,
      observedAt: this.observedAt ?? new Date(now).toISOString(),
      events: page.map(({ event }) => event),
      cursor: nextCursor,
      gaps: [...gaps],
      retainedEvents: this.retained.length
    };
  }
  async currentPath() {
    if (this.candidates.length === 1)
      return this.candidates[0];
    const uid = process.getuid?.();
    const found = [];
    for (const filePath of this.candidates) {
      const info = await fs10.stat(filePath).catch(() => null);
      if (info?.isFile() && (uid === undefined || info.uid === uid))
        found.push({ filePath, modified: info.mtimeMs });
    }
    const newest = found.sort((left, right) => right.modified - left.modified)[0];
    if (!newest)
      return null;
    const current = this.initialized ? found.find((entry) => entry.filePath === this.filePath) : undefined;
    return current && newest.modified - current.modified <= LOG_SWITCH_MS ? current.filePath : newest.filePath;
  }
  restartTail() {
    this.offset = 0;
    this.partialLine = Buffer.alloc(0);
    this.discardUntilNewline = false;
    this.nonEmptyLines = 0;
    this.supportedEnvelopeSeen = false;
    this.formatGapRecorded = false;
  }
  async scan(now) {
    const observedAt = new Date(now).toISOString();
    let handle = null;
    try {
      const filePath = await this.currentPath();
      if (filePath === null) {
        this.setFailure("missing", observedAt, now);
        return;
      }
      const gaps = new Set;
      if (filePath !== this.filePath) {
        this.filePath = filePath;
        if (this.initialized) {
          this.initialized = false;
          this.restartTail();
          gaps.add("rotation");
        }
      }
      handle = await fs10.open(filePath, "r");
      const info = await handle.stat();
      if (!info.isFile()) {
        this.setFailure("unsupported", observedAt, now);
        return;
      }
      const identity = `${info.dev}:${info.ino}`;
      if (!this.initialized) {
        this.initialized = true;
        this.identity = identity;
        if (info.size > MAX_BOOTSTRAP_BYTES) {
          this.offset = info.size - MAX_BOOTSTRAP_BYTES;
          this.discardUntilNewline = true;
          gaps.add("initial-tail");
        }
      } else if (identity !== this.identity) {
        this.identity = identity;
        this.restartTail();
        gaps.add("rotation");
      } else if (info.size < this.offset) {
        this.restartTail();
        gaps.add("truncation");
      }
      const bytesToRead = Math.max(0, Math.min(MAX_READ_BYTES2, info.size - this.offset));
      if (info.size - this.offset > MAX_READ_BYTES2)
        gaps.add("backpressure");
      if (bytesToRead > 0) {
        const buffer = Buffer.alloc(bytesToRead);
        const { bytesRead } = await handle.read(buffer, 0, bytesToRead, this.offset);
        this.offset += bytesRead;
        this.consume(buffer.subarray(0, bytesRead), gaps);
      }
      if (this.nonEmptyLines > 0 && !this.supportedEnvelopeSeen && !this.formatGapRecorded) {
        gaps.add("format-unsupported");
        this.formatGapRecorded = true;
      }
      this.sourceState = this.nonEmptyLines > 0 && !this.supportedEnvelopeSeen ? "partial" : "ready";
      this.observedAt = observedAt;
      this.lastGoodAt = now;
      for (const gap of gaps)
        this.recordGap(gap);
    } catch (error) {
      const code = error.code;
      const state = code === "ENOENT" ? "missing" : "error";
      const changed = this.sourceState !== state;
      this.sourceState = state;
      this.observedAt = observedAt;
      if (changed)
        this.recordGap("source-unavailable");
    } finally {
      await handle?.close().catch(() => {
        return;
      });
    }
  }
  consume(bytes, gaps) {
    const combined = this.partialLine.length ? Buffer.concat([this.partialLine, bytes]) : bytes;
    this.partialLine = Buffer.alloc(0);
    let start = 0;
    while (start < combined.length) {
      const newline = combined.indexOf(10, start);
      if (newline < 0)
        break;
      const line = combined.subarray(start, newline);
      start = newline + 1;
      if (this.discardUntilNewline) {
        this.discardUntilNewline = false;
        continue;
      }
      this.consumeLine(line, gaps);
    }
    const remaining = combined.subarray(start);
    if (this.discardUntilNewline)
      return;
    if (remaining.length > MAX_LINE_BYTES) {
      this.discardUntilNewline = true;
      gaps.add("backpressure");
      return;
    }
    this.partialLine = Buffer.from(remaining);
  }
  consumeLine(bytes, gaps) {
    const content = bytes.length && bytes[bytes.length - 1] === 13 ? bytes.subarray(0, -1) : bytes;
    if (content.length > MAX_LINE_BYTES) {
      gaps.add("backpressure");
      return;
    }
    const text = content.toString("utf8");
    if (text.trim())
      this.nonEmptyLines += 1;
    if (hasSupportedEnvelope(text))
      this.supportedEnvelopeSeen = true;
    this.recordRequest(text);
    const parsed = parseMagicContextLogLine(text);
    if (!parsed)
      return;
    const id = eventId(parsed);
    if (this.seen.has(id))
      return;
    this.seen.set(id, this.sequence + 1);
    while (this.seen.size > MAX_SEEN_EVENTS) {
      const oldest = this.seen.keys().next().value;
      if (oldest)
        this.seen.delete(oldest);
      else
        break;
    }
    this.sequence += 1;
    this.retained.push({ sequence: this.sequence, event: { id, ...parsed } });
    if (this.retained.length > MAX_RETAINED_EVENTS) {
      this.retained.shift();
      gaps.add("retention");
    }
  }
  recordGap(reason) {
    this.gapVersion += 1;
    this.gapHistory.push({ version: this.gapVersion, reason });
    if (this.gapHistory.length > 64)
      this.gapHistory.shift();
  }
  createCursor(sequence, now) {
    const cursor = randomBytes5(18).toString("base64url");
    this.cursors.set(cursor, { sequence, gapVersion: this.gapVersion, createdAt: now });
    while (this.cursors.size > MAX_CURSORS) {
      const oldest = this.cursors.keys().next().value;
      if (oldest)
        this.cursors.delete(oldest);
      else
        break;
    }
    return cursor;
  }
  expireCursors(now) {
    for (const [cursor, state] of this.cursors) {
      if (now - state.createdAt > CURSOR_TTL_MS)
        this.cursors.delete(cursor);
    }
  }
  setFailure(state, observedAt, now) {
    const changed = this.sourceState !== state;
    this.sourceState = state;
    this.observedAt = observedAt;
    if (changed)
      this.recordGap("source-unavailable");
    if (this.lastGoodAt !== null && now - this.lastGoodAt > CURSOR_TTL_MS * 24) {
      this.retained = [];
      this.sequence = 0;
      this.recordGap("retention");
    }
  }
}

// service/server.ts
var MAX_URL_LENGTH = 8192;
var MAX_ACTIVE_REQUESTS = 8;
var reply = (response, status, body) => {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(body));
};
var isAuthorized = (header, token) => {
  if (!header?.startsWith("Bearer "))
    return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual2(supplied, expected);
};
var onlyQueryKeys = (url, allowed) => {
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      return false;
  }
  return true;
};
var emptyLogStatus = (state, observedAt) => ({
  source: "magic-context-log",
  state,
  observedAt,
  freshness: "unknown",
  ageMs: null,
  capabilities: [
    { id: "log.incremental-tail", state: "unavailable" },
    { id: "log.metadata-parser", state: "available" }
  ]
});
var invalidConfigEventPage = (observedAt) => ({
  schemaVersion: 1,
  observedAt,
  source: emptyLogStatus("error", observedAt),
  cursor: null,
  events: [],
  gaps: ["source-unavailable"],
  retainedEvents: 0
});
var createExtensionService = ({
  port,
  token,
  config,
  logProvider,
  cacheReads,
  editing
}) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) {
    throw new Error("OpenChamber service port and token are required");
  }
  const logTail = logProvider === undefined ? config.state === "invalid" ? null : new MagicContextLogTailProvider(config.paths.magicContextLog, config.paths.magicContextLogFallbacks) : logProvider;
  const edits = createEditing(config, editing);
  const directoryOf = (sessionId) => {
    if (config.state === "invalid")
      throw new Error("configuration-invalid");
    return sessionDirectory(config.paths.openCodeDatabase, sessionId);
  };
  const replies = createCommandReplies({ storageDir: config.paths.magicContextStorageDir, directoryOf });
  const repositories = createRepositoryReads({ directoryOf });
  let activeRequests = 0;
  return http2.createServer((request, response) => {
    if (!isAuthorized(request.headers.authorization, token)) {
      reply(response, 401, { error: "unauthorized" });
      return;
    }
    if (activeRequests >= MAX_ACTIVE_REQUESTS) {
      reply(response, 429, { error: "service-busy" });
      return;
    }
    const write = request.method === "POST" && request.url?.startsWith("/dashboard/write/") === true;
    if (request.method !== "GET" && !write || typeof request.url !== "string" || request.url.length > MAX_URL_LENGTH) {
      reply(response, 404, { error: "not-found" });
      return;
    }
    const url = new URL(request.url, "http://127.0.0.1");
    if (write) {
      if (url.pathname !== request.url.split("?")[0] || !url.pathname.startsWith("/dashboard/write/")) {
        reply(response, 404, { error: "not-found" });
        return;
      }
      activeRequests += 1;
      edits.write(url, request).then(({ status, body }) => reply(response, status, body)).catch(() => {
        reply(response, 500, { error: "write-failed" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    if (url.pathname === "/dashboard/editing" && onlyQueryKeys(url, [])) {
      activeRequests += 1;
      edits.state().then((body) => reply(response, 200, body)).catch(() => {
        reply(response, 500, { error: "diagnostics-unavailable" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    if (url.pathname === "/health" && onlyQueryKeys(url, [])) {
      reply(response, 200, { ok: true });
      return;
    }
    if (url.pathname === "/snapshot") {
      if (!onlyQueryKeys(url, ["directory", "sessionId"])) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      const directoryValue = url.searchParams.get("directory");
      const directory = directoryValue === null || directoryValue === "" ? null : directoryValue;
      if (directory !== null && !validateProjectDirectory(directory)) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      const sessionValue = url.searchParams.get("sessionId");
      const sessionId = sessionValue === null || sessionValue === "" ? null : sessionValue;
      if (sessionId !== null && !validateSessionId(sessionId)) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      activeRequests += 1;
      buildSnapshot({
        sessionId,
        directory,
        paths: config.paths,
        logStatus: logTail?.status() ?? emptyLogStatus(config.state === "invalid" ? "error" : "unknown", new Date().toISOString()),
        configurationValid: config.state !== "invalid"
      }).then((snapshot) => reply(response, 200, snapshot)).catch(() => {
        reply(response, 500, { error: "diagnostics-unavailable" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    if (url.pathname === "/commands") {
      const sessionId = url.searchParams.get("sessionId");
      if (!onlyQueryKeys(url, ["sessionId"]) || sessionId === null || !validateSessionId(sessionId)) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      activeRequests += 1;
      Promise.resolve(logTail?.refresh()).then(() => readCommandOutcomes({
        sessionId,
        databasePath: config.paths.magicContextDatabase,
        configurationValid: config.state !== "invalid",
        requests: logTail?.requests(sessionId) ?? null
      })).then((outcomes) => reply(response, 200, outcomes)).catch(() => {
        reply(response, 500, { error: "diagnostics-unavailable" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    if (url.pathname === "/cost" || url.pathname === "/repository") {
      const sessionId = url.searchParams.get("sessionId");
      if (!onlyQueryKeys(url, ["sessionId"]) || sessionId === null || !validateSessionId(sessionId)) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      activeRequests += 1;
      const value = url.pathname === "/cost" ? config.state === "invalid" ? Promise.reject(new Error("configuration-invalid")) : readSessionCost(config.paths.openCodeDatabase, sessionId) : repositories.read(sessionId);
      value.then((body) => reply(response, 200, body)).catch(() => {
        reply(response, 500, { error: "diagnostics-unavailable" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    if (url.pathname === "/replies") {
      const sessionId = url.searchParams.get("sessionId");
      if (!onlyQueryKeys(url, ["sessionId"]) || sessionId === null || !validateSessionId(sessionId)) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      activeRequests += 1;
      replies.read(sessionId).then((body) => reply(response, 200, body)).catch(() => {
        reply(response, 500, { error: "diagnostics-unavailable" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    if (url.pathname === "/events") {
      if (!onlyQueryKeys(url, ["cursor"])) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      const cursorValue = url.searchParams.get("cursor");
      if (cursorValue !== null && !/^[A-Za-z0-9_-]{24}$/.test(cursorValue)) {
        reply(response, 400, { error: "invalid-request" });
        return;
      }
      if (!logTail) {
        reply(response, 200, invalidConfigEventPage(new Date().toISOString()));
        return;
      }
      activeRequests += 1;
      logTail.poll(cursorValue).then((page) => {
        const body = {
          schemaVersion: 1,
          observedAt: page.observedAt,
          source: logTail.status(),
          cursor: page.cursor,
          events: page.events,
          gaps: page.gaps,
          retainedEvents: page.retainedEvents
        };
        reply(response, 200, body);
      }).catch(() => {
        const observedAt = new Date().toISOString();
        const gaps = ["source-unavailable"];
        reply(response, 200, {
          schemaVersion: 1,
          observedAt,
          source: emptyLogStatus("error", observedAt),
          cursor: cursorValue,
          events: [],
          gaps,
          retainedEvents: 0
        });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    const dashboard = dashboardRoute(url, config, cacheReads);
    if (dashboard === "invalid") {
      reply(response, 400, { error: "invalid-request" });
      return;
    }
    if (dashboard) {
      activeRequests += 1;
      dashboard().then((body) => reply(response, 200, body)).catch(() => {
        reply(response, 500, { error: "diagnostics-unavailable" });
      }).finally(() => {
        activeRequests -= 1;
      });
      return;
    }
    reply(response, 404, { error: "not-found" });
  });
};

// service/main.ts
var port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
var token2 = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
var startNotifications = (config) => {
  if (config.state === "invalid" || !process.env[OPENCHAMBER_HOST_CALLBACK_URL_ENV])
    return;
  const host = createServiceHost({ env: process.env });
  const notifier = createRunNotifier({
    databasePath: config.paths.magicContextDatabase,
    startedAt: Date.now(),
    send: (notification) => host.notify(notification),
    readLocale: async () => await host.readLocale?.().catch(() => {
      return;
    }) ?? process.env[OPENCHAMBER_LOCALE_ENV] ?? "en"
  });
  setInterval(() => {
    notifier.tick();
  }, NOTIFY_POLL_MS);
};
var editingOptions = () => ({
  readSettings: process.env[OPENCHAMBER_HOST_CALLBACK_URL_ENV] ? createServiceHost({ env: process.env }).readSettings : undefined,
  dataDirectory: process.env[OPENCHAMBER_SERVICE_DATA_DIR] || undefined
});
var start2 = async () => {
  const config = await resolveServiceConfig();
  const server = createExtensionService({ port, token: token2, config, cacheReads: createThreadedCacheReads(new URL(import.meta.url)), editing: editingOptions() });
  server.listen(port, "127.0.0.1", () => startNotifications(config));
  return server;
};
if (!isMainThread && workerData === CACHE_THREAD)
  serveCacheReads(parentPort, directReads);
else {
  start2().catch(() => {
    process.exitCode = 1;
  });
}
