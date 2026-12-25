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
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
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
  } catch {
    return "unavailable";
  }
};
var discoverRpcEndpoint = async ({
  storageDir,
  directory,
  fetcher = fetch
}) => {
  if (!validateProjectDirectory(directory) || !path2.isAbsolute(storageDir)) {
    return { endpoint: null, state: "error", sawIdentityMismatch: false, sawUnsupportedRecord: false };
  }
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
      return { endpoint: null, state: "error", sawIdentityMismatch: false, sawUnsupportedRecord: false };
    }
  }
  if (!readableDirs)
    return { endpoint: null, state: "missing", sawIdentityMismatch: false, sawUnsupportedRecord: false };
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
    } catch {}
  }
  records.sort((left, right) => right.started_at - left.started_at);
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
      thresholdPercent: finiteValue(sidebar, "executeThreshold", 0, 100)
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
var COUNT_TABLES = ["compartments", "memories", "pending_ops", "notes"];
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
    database = new sqlite.DatabaseSync(filePath, { readOnly: true });
    database.exec("PRAGMA query_only = ON");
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
    const anyTable = COUNT_TABLES.some((table) => tables.has(table)) || tables.has("session_meta");
    let transformDecisionsCapability = "unsupported";
    if (tables.has("transform_decisions")) {
      const columns = tableColumns(database, "transform_decisions");
      const hasDecisionFields = ["decision", "materialize_reason", "emergency"].some((column) => columns.has(column));
      transformDecisionsCapability = columns.has("session_id") && columns.has("message_id") && hasDecisionFields ? "available" : "partial";
    }
    return {
      state: anyTable ? "ready" : "partial",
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
    database = new sqlite.DatabaseSync(filePath, { readOnly: true });
    database.exec("PRAGMA query_only = ON");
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
  const mcState = contextWithCauses.state === "ready" && mcCountsCapability === "available" ? "ready" : contextWithCauses.state === "ready" ? "partial" : contextWithCauses.state;
  const magicContextStatus = statusFor("magic-context-db", mcState, observedAt, [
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
    readDatabaseProviders({ sessionId, paths, now })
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
  let database = null;
  try {
    database = new sqlite.DatabaseSync(filePath, { readOnly: true });
    database.exec("PRAGMA query_only = ON");
    return { state: "ready", database };
  } catch {
    database?.close();
    return { state: "error" };
  }
};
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
        kept = { database: new sqlite.DatabaseSync(filePath, { readOnly: true }), files: now.files };
        connections.set(filePath, kept);
        kept.database.exec("PRAGMA query_only = ON");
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
  return { decisions, limit, failed, complete: readable };
};
var decisionCause = (decision) => {
  if (!decision)
    return null;
  if (decision.decision === "error")
    return "transform_failed";
  if (decision.emergency)
    return "pressure_refold";
  if (decision.reason !== null)
    return redactSecretText(decision.reason);
  return decision.decision === "execute" ? "execute" : null;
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
  const { decisions, limit, failed, complete } = attribution(magicContext, store.harness, sessionId);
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
    const bustCause = decided ?? (failed ? "transform_failed" : "unattributed");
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
      if (severity === "bust" || severity === "full_bust")
        cause = bustCause;
      else if (severity === "warning")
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
var serveCacheReads = (port) => {
  port.on("message", ({ id, kind, args }) => {
    directCacheReads[kind](...args).then((body) => port.postMessage({ id, body }), () => port.postMessage({ id }));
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
    events: (...args) => ask("events", args)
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
    thresholdPercent: nullable(number2())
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
    note: "OpenChamber cannot show the text of a /ctx-* command. These are the results that Magic Context saved.",
    noSession: "Open a session to see its command results.",
    noDatabase: "The Magic Context database is not available.",
    stale: "Update failed. These are the last known values.",
    openDetails: "Open details",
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
    note: "OpenChamber no puede mostrar el texto de un comando /ctx-*. Estos son los resultados que guardó Magic Context.",
    noSession: "Abre una sesión para ver sus resultados de comandos.",
    noDatabase: "La base de datos de Magic Context no está disponible.",
    stale: "Falló la actualización. Se muestran los últimos valores conocidos.",
    openDetails: "Abrir detalles",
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
    note: "OpenChamber ne peut pas afficher le texte d’une commande /ctx-*. Voici les résultats enregistrés par Magic Context.",
    noSession: "Ouvrez une session pour voir les résultats de ses commandes.",
    noDatabase: "La base de données Magic Context est indisponible.",
    stale: "Échec de l’actualisation. Dernières valeurs connues.",
    openDetails: "Ouvrir les détails",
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
    note: "OpenChamber kann den Text eines /ctx-*-Befehls nicht anzeigen. Dies sind die von Magic Context gespeicherten Ergebnisse.",
    noSession: "Öffne eine Sitzung, um ihre Befehlsergebnisse zu sehen.",
    noDatabase: "Die Magic-Context-Datenbank ist nicht verfügbar.",
    stale: "Aktualisierung fehlgeschlagen. Letzte bekannte Werte.",
    openDetails: "Details öffnen",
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
    note: "OpenChamber は /ctx-* コマンドの文章を表示できません。ここには Magic Context が保存した結果が表示されます。",
    noSession: "セッションを開くとコマンドの結果が表示されます。",
    noDatabase: "Magic Context のデータベースを利用できません。",
    stale: "更新に失敗しました。前回の値を表示しています。",
    openDetails: "詳細を開く",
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
    note: "OpenChamber는 /ctx-* 명령의 텍스트를 표시할 수 없습니다. 아래는 Magic Context가 저장한 결과입니다.",
    noSession: "세션을 열면 명령 결과가 표시됩니다.",
    noDatabase: "Magic Context 데이터베이스를 사용할 수 없습니다.",
    stale: "업데이트에 실패했습니다. 마지막으로 확인한 값입니다.",
    openDetails: "세부 정보 열기",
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
    note: "OpenChamber nie może pokazać tekstu polecenia /ctx-*. To wyniki zapisane przez Magic Context.",
    noSession: "Otwórz sesję, aby zobaczyć wyniki jej poleceń.",
    noDatabase: "Baza danych Magic Context jest niedostępna.",
    stale: "Aktualizacja nie powiodła się. Ostatnie znane wartości.",
    openDetails: "Otwórz szczegóły",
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
    note: "O OpenChamber não consegue mostrar o texto de um comando /ctx-*. Estes são os resultados salvos pelo Magic Context.",
    noSession: "Abra uma sessão para ver os resultados dos comandos.",
    noDatabase: "O banco de dados do Magic Context não está disponível.",
    stale: "Falha ao atualizar. Últimos valores conhecidos.",
    openDetails: "Abrir detalhes",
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
    note: "OpenChamber bir /ctx-* komutunun metnini gösteremez. Bunlar Magic Context’in kaydettiği sonuçlardır.",
    noSession: "Komut sonuçlarını görmek için bir oturum açın.",
    noDatabase: "Magic Context veritabanı kullanılamıyor.",
    stale: "Güncelleme başarısız. Son bilinen değerler.",
    openDetails: "Ayrıntıları aç",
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
    note: "OpenChamber не може показати текст команди /ctx-*. Це результати, які зберіг Magic Context.",
    noSession: "Відкрийте сеанс, щоб побачити результати його команд.",
    noDatabase: "База даних Magic Context недоступна.",
    stale: "Не вдалося оновити. Останні відомі значення.",
    openDetails: "Відкрити подробиці",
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
    note: "OpenChamber 无法显示 /ctx-* 命令的文字。以下是 Magic Context 保存的结果。",
    noSession: "打开一个会话即可查看其命令结果。",
    noDatabase: "Magic Context 数据库不可用。",
    stale: "更新失败。显示上次获取的值。",
    openDetails: "打开详情",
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
    note: "OpenChamber 無法顯示 /ctx-* 指令的文字。以下是 Magic Context 儲存的結果。",
    noSession: "開啟工作階段即可查看其指令結果。",
    noDatabase: "Magic Context 資料庫無法使用。",
    stale: "更新失敗。顯示上次取得的值。",
    openDetails: "開啟詳細資料",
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
    database = new sqlite.DatabaseSync(databasePath, { readOnly: true });
    database.exec("PRAGMA query_only = ON");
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

// service/server.ts
import { timingSafeEqual } from "node:crypto";
import http from "node:http";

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
import { existsSync, statSync as statSync2 } from "node:fs";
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
var cardsFrom = (magicContext, openCode) => {
  const sessions = readSessions(magicContext, openCode);
  if (!sessions)
    return null;
  const memories = memoryCounts(magicContext);
  const workspaces = workspaceNames(magicContext);
  const groups = new Map;
  const directories = new Map;
  for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!session.identity)
      continue;
    if (session.archived)
      continue;
    if (session.directory)
      directories.set(session.identity, (directories.get(session.identity) ?? new Set).add(session.directory));
    let group = groups.get(session.identity);
    if (!group)
      groups.set(session.identity, group = { sessions: 0, lastActivity: 0, label: "", harnesses: new Set, directories: new Set });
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
  const cards = [];
  for (const [identity, group] of [...groups].sort((a, b) => b[1].lastActivity - a[1].lastActivity)) {
    const directory = representative(directories.get(identity) ?? new Set);
    const memoryCount = memories ? memories.get(identity) ?? 0 : null;
    if (!memoryCount && (group.sessions === 0 || directory && !existsSync(directory)))
      continue;
    const name = directory ? baseName(directory) : group.label || identity.replace(/^(git|dir):(.{10}).*/, "$1:$2…");
    const workspace = workspaces.get(identity);
    cards.push({
      identity,
      name: redactSecretText(name),
      path: redactSecretText(directory),
      harnesses: [...group.harnesses].sort(),
      sessions: group.sessions,
      memories: memoryCount,
      workspace: workspace ? redactSecretText(workspace) : null,
      lastActivity: group.lastActivity > 0 ? new Date(group.lastActivity).toISOString() : null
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
  ["general", ["enabled", "allow_home_project", "language", "toast_duration_ms", "auto_update", "profile", "profiles", "transform_mode"]],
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
    "smart_drops"
  ]],
  ["history", ["history_budget_percentage", "historian_timeout_ms", "commit_cluster_trigger", "caveman_text_compression", "compaction"]],
  ["memory", ["memory", "mural", "embedding", "rerank", "shadow_embedding", "smart_notes", "temporal_awareness"]],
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
  collect(config, [], null, found);
  const rows = [];
  for (const [key, setting] of Object.entries(CONFIG_SETTINGS)) {
    const about = setting.about ?? null;
    const own = found.filter((entry) => entry.anchor === key);
    rows.push(...own.map(({ row }) => ({ ...row, about: row.key === key ? about : null })));
    if (!defaults || own.length || found.some((entry) => entry.anchor?.startsWith(`${key}.`)))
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
  return database.prepare(`SELECT ${fields} FROM ${table} ORDER BY created_at DESC, id DESC LIMIT ${MAX_ITEMS}`).all();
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
      updatedAt: timestamp(row.updated_at)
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
        createdAt: timestamp(row.created_at)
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

// service/dashboard-logs.ts
import fs4 from "node:fs/promises";
var MAX_READ_BYTES = 512 * 1024;
var MAX_ENTRY_CHARS = 64 * 1024;
var FIRST_ENTRIES = 200;
var MAX_ENTRIES = 500;
var SWITCH_MS = 60000;
var BRACKET = /^\[(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?)\] ?(.*)$/;
var PLAIN = /^(\d{4}-\d\d-\d\dT[0-9:.+-]{1,24}Z?) +(TRACE|DEBUG|INFO|WARN|ERROR) +(.*)$/;
var sessionId = (value) => /(ses_[A-Za-z0-9_-]{1,80})$/.exec(value ?? "")?.[1] ?? null;
var header = (line) => {
  const plain = PLAIN.exec(line);
  if (plain) {
    const rest = plain[3].replace(/^magic-context +/, "");
    const bound = /^session=(\S+) +(.*)$/.exec(rest);
    return { at: plain[1], level: plain[2].toLowerCase(), session: sessionId(bound?.[1]), message: bound ? bound[2] : rest };
  }
  const bracket = BRACKET.exec(line);
  if (!bracket)
    return null;
  const bound = /^\[magic-context\](?:\[([^\]]{0,90})\])? ?(.*)$/.exec(bracket[2]);
  return { at: bracket[1], level: null, session: sessionId(bound?.[1]), message: bound ? bound[2] : bracket[2] };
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
var finish = (raw) => {
  const text = redactSecretText(raw.lines.join(`
`).replace(/\n+$/, ""));
  return {
    id: raw.offset,
    at: raw.header?.at ?? null,
    level: raw.header?.level ?? null,
    component: component(raw.header?.message ?? ""),
    session: raw.header?.session ?? null,
    text: text.slice(0, MAX_ENTRY_CHARS),
    truncated: text.length > MAX_ENTRY_CHARS
  };
};
var parseCursor = (cursor) => {
  const match = /^(\d+-\d+)-(\d+)$/.exec(cursor ?? "");
  return match ? { identity: match[1], offset: Number(match[2]) } : null;
};
var currentLog = async (paths, cursor) => {
  const candidates = [paths.magicContextLog, ...paths.magicContextLogFallbacks ?? []];
  const several = candidates.length > 1;
  const uid = process.getuid?.();
  const found = [];
  let failure = null;
  for (const file of candidates) {
    try {
      const info = await fs4.stat(file);
      if (!info.isFile() || several && uid !== undefined && info.uid !== uid)
        continue;
      if (several)
        await fs4.access(file, fs4.constants.R_OK);
      found.push({ file, identity: `${info.dev}-${info.ino}`, modified: info.mtimeMs });
    } catch (error) {
      if (error.code === "ENOENT")
        continue;
      if (!several)
        throw error;
      failure = error;
    }
  }
  if (!found.length && failure)
    throw failure;
  const newest = [...found].sort((a, b) => b.modified - a.modified)[0];
  const current = found.find((entry) => entry.identity === cursor?.identity);
  return current && newest && newest.modified - current.modified <= SWITCH_MS ? current.file : newest?.file ?? null;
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
  let handle = null;
  try {
    const file = await currentLog(paths, cursor);
    if (!file)
      return answer("missing");
    handle = await fs4.open(file, "r");
    const info = await handle.stat();
    const identity = `${info.dev}-${info.ino}`;
    const same = cursor?.identity === identity && cursor.offset <= info.size;
    const follows = same && info.size - cursor.offset <= MAX_READ_BYTES;
    const start = follows ? cursor.offset : Math.max(0, info.size - MAX_READ_BYTES);
    const buffer = Buffer.alloc(info.size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const { entries, end } = group(buffer.subarray(0, bytesRead), start, !follows && start > 0);
    const kept = entries.slice(follows ? -MAX_ENTRIES : -FIRST_ENTRIES);
    const last = kept.at(-1);
    const next = last && last.bytes <= MAX_ENTRY_CHARS ? last.offset : end;
    return answer("ready", {
      path: redactSecretText(file),
      cursor: `${identity}-${next}`,
      reset: !follows,
      skipped: same && !follows || follows && entries.length > kept.length,
      entries: kept.map(finish)
    });
  } catch (error) {
    return answer(error.code === "ENOENT" ? "missing" : "error");
  } finally {
    await handle?.close().catch(() => {
      return;
    });
  }
};

// service/dashboard-routes-logs.ts
var logsRoutes = {
  "/dashboard/logs": {
    params: { cursor: (value) => /^\d{1,20}-\d{1,20}-\d{1,16}$/.test(value) },
    read: (config, query) => readLogs(config.paths, query.cursor ?? null)
  }
};

// service/dashboard-routes-projects.ts
var projectsRoutes = {
  "/dashboard/projects": { params: {}, read: (config) => readProjects(config.paths) }
};

// service/dashboard-routes-status.ts
var statusRoutes = {
  "/dashboard/status": { params: {}, read: (config) => readDashboardStatus(config.paths.magicContextDatabase) }
};

// service/dashboard-routes.ts
var routes = {
  ...statusRoutes,
  ...projectsRoutes,
  ...cacheRoutes,
  ...directivesRoutes,
  ...configRoutes,
  ...logsRoutes
};
var dashboardRoute = (url, config, cache = directCacheReads) => {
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
  return () => route.read(config, query, cache);
};

// service/log-tail.ts
import { createHash as createHash4, randomBytes } from "node:crypto";
import fs5 from "node:fs/promises";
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
var eventId = (event) => createHash4("sha256").update(JSON.stringify(event)).digest("hex");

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
      const info = await fs5.stat(filePath).catch(() => null);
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
      handle = await fs5.open(filePath, "r");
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
    const cursor = randomBytes(18).toString("base64url");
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
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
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
  cacheReads
}) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) {
    throw new Error("OpenChamber service port and token are required");
  }
  const logTail = logProvider === undefined ? config.state === "invalid" ? null : new MagicContextLogTailProvider(config.paths.magicContextLog, config.paths.magicContextLogFallbacks) : logProvider;
  let activeRequests = 0;
  return http.createServer((request, response) => {
    if (!isAuthorized(request.headers.authorization, token)) {
      reply(response, 401, { error: "unauthorized" });
      return;
    }
    if (activeRequests >= MAX_ACTIVE_REQUESTS) {
      reply(response, 429, { error: "service-busy" });
      return;
    }
    if (request.method !== "GET" || typeof request.url !== "string" || request.url.length > MAX_URL_LENGTH) {
      reply(response, 404, { error: "not-found" });
      return;
    }
    const url = new URL(request.url, "http://127.0.0.1");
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
var token = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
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
var start = async () => {
  const config = await resolveServiceConfig();
  const server = createExtensionService({ port, token, config, cacheReads: createThreadedCacheReads(new URL(import.meta.url)) });
  server.listen(port, "127.0.0.1", () => startNotifications(config));
  return server;
};
if (!isMainThread && workerData === CACHE_THREAD)
  serveCacheReads(parentPort);
else {
  start().catch(() => {
    process.exitCode = 1;
  });
}
