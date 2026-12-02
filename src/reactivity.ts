/*
 * reactivity.ts
 *
 * Copyright (c) 2026 Xiongfei Shi
 *
 * Author: Xiongfei Shi <xiongfei.shi(a)icloud.com>
 * License: Apache-2.0
 *
 * https://github.com/shixiongfei/signals
 */

import { getActiveSub, setActiveSub } from "alien-signals";
import { batch, signal, untracked, update } from "./signals.ts";
import type { Signal } from "./signals.ts";

const RAW = Symbol("RAW");
const ITERATE = Symbol("ITERATE");
const NOTIFY = Symbol("NOTIFY");

const proxyMap = new WeakMap<object, object>();
const frozenSet = new WeakSet<object>();

const isFrozen = (value: object) => {
  if (frozenSet.has(value)) {
    return true;
  }

  if (Object.isExtensible(value) || !Object.isFrozen(value)) {
    return false;
  }

  frozenSet.add(value);
  return true;
};

const arrayMutations = new Set<PropertyKey>([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
]);

const arraySearches = new Set<PropertyKey>([
  "indexOf",
  "lastIndexOf",
  "includes",
]);

const builtInSymbols = new Set(
  Object.getOwnPropertyNames(Symbol)
    .map((k) => (Symbol as any)[k])
    .filter((v) => typeof v === "symbol"),
);

const isBuiltInSymbol = (key: PropertyKey) =>
  typeof key === "symbol" && builtInSymbols.has(key);

const isObject = (value: unknown): value is object =>
  value !== null && typeof value === "object";

const isPlainObject = (value: object) => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const isProxiable = (value: unknown) =>
  isObject(value) &&
  (Array.isArray(value) || isPlainObject(value)) &&
  (value as any)[RAW] === undefined;

const isBrandSymbol = (key: PropertyKey) => key === RAW || key === NOTIFY;

const hasOwn =
  Object.hasOwn ||
  ((obj: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(obj, key));

const NORMAL = 0;
const ACCESSOR = 1;
const LOCKED = 2;

const propKind = (obj: object, key: PropertyKey) => {
  const desc = Object.getOwnPropertyDescriptor(obj, key);

  if (desc === undefined) {
    return NORMAL;
  }

  if (!("value" in desc)) {
    return ACCESSOR;
  }

  return !desc.configurable && !desc.writable ? LOCKED : NORMAL;
};

const increment = (version: number) => version + 1;

function capture<A extends unknown[], R>(fn: (...args: A) => R) {
  const sub = getActiveSub();

  return function wrapper(this: unknown, ...args: A) {
    const prev = setActiveSub(sub);
    try {
      return fn.apply(this, args);
    } finally {
      setActiveSub(prev);
    }
  };
}

function tracking() {
  return getActiveSub() !== undefined;
}

export const isReactive = (value: unknown) =>
  isObject(value) && (value as any)[RAW] !== undefined;

export function reactive<T>(target: T): T {
  if (!isObject(target) || isFrozen(target)) {
    return target;
  }

  if (!Array.isArray(target) && !isPlainObject(target)) {
    return target;
  }

  if ((target as any)[RAW] !== undefined) {
    return target;
  }

  if (proxyMap.has(target)) {
    return proxyMap.get(target) as T;
  }

  const signalMap = new Map<PropertyKey, Signal<number>>();

  let functionMap: Map<PropertyKey, Function> | undefined;
  let notifyFn: ((keys: PropertyKey[]) => void) | undefined;
  let writing = false;

  const getSignal = (key: PropertyKey) => {
    let state = signalMap.get(key);

    if (!state) {
      state = signal(0);
      signalMap.set(key, state);
    }

    return state;
  };

  const bump = (key: PropertyKey) => {
    const state = signalMap.get(key);

    if (state) {
      update(state, increment);
    }
  };

  const syncLength = (obj: any[], length: number) => {
    bump("length");

    if (length - obj.length > signalMap.size) {
      for (const [k, removed] of signalMap) {
        if (typeof k === "string") {
          const i = Number(k);

          if (i >= obj.length && i < length && String(i) === k) {
            update(removed, increment);
            signalMap.delete(k);
          }
        }
      }
    } else {
      for (let i = obj.length; i < length; i++) {
        const k = String(i);
        const removed = signalMap.get(k);

        if (removed) {
          update(removed, increment);
          signalMap.delete(k);
        }
      }
    }

    if (obj.length < length) {
      bump(ITERATE);
    }
  };

  const proxy = new Proxy(target, {
    get(obj, key, receiver) {
      if (key === RAW) {
        return obj;
      }

      if (key === NOTIFY) {
        if (!notifyFn) {
          notifyFn = (keys: PropertyKey[]) =>
            batch(() => {
              if (keys.length === 0) {
                bump(ITERATE);
                return;
              }

              for (const k of keys) {
                bump(typeof k === "number" ? String(k) : k);
              }
            });
        }
        return notifyFn;
      }

      if (isBuiltInSymbol(key)) {
        return Reflect.get(obj, key, receiver);
      }

      if (!hasOwn(obj, key)) {
        if (Array.isArray(obj)) {
          if (arrayMutations.has(key)) {
            if (!functionMap) {
              functionMap = new Map();
            }

            let fn = functionMap.get(key);

            if (!fn) {
              const method = Reflect.get(obj, key, receiver) as Function;

              fn = (...args: any[]) =>
                batch(() => {
                  if (key === "sort" && typeof args[0] === "function") {
                    args[0] = capture(args[0]);
                  }
                  return untracked(() => Reflect.apply(method, receiver, args));
                });

              functionMap.set(key, fn);
            }

            return fn;
          }

          if (arraySearches.has(key)) {
            if (!functionMap) {
              functionMap = new Map();
            }

            let fn = functionMap.get(key);

            if (!fn) {
              const method = Reflect.get(obj, key, receiver) as Function;

              fn = (...args: any[]) => {
                args[0] = reactive(args[0]);
                return Reflect.apply(method, receiver, args);
              };

              functionMap.set(key, fn);
            }

            return fn;
          }
        }

        if (key in obj) {
          return Reflect.get(obj, key, receiver);
        }
      }

      const state = signalMap.get(key);

      if (state) {
        state();

        const value = Reflect.get(obj, key, receiver);

        if (!Object.isExtensible(obj) && propKind(obj, key) === LOCKED) {
          return value;
        }

        return reactive(value);
      }

      const value = Reflect.get(obj, key, receiver);
      const tracked = tracking();

      if (!tracked && !isProxiable(value)) {
        return value;
      }

      const kind = propKind(obj, key);

      if (kind === LOCKED) {
        return value;
      }

      if (kind === ACCESSOR) {
        if (tracked) {
          getSignal(ITERATE)();
        }

        return reactive(value);
      }

      if (tracked) {
        getSignal(key)();
      }

      return reactive(value);
    },

    set(obj, key, value, receiver) {
      if (isBrandSymbol(key)) {
        return true;
      }

      if (isBuiltInSymbol(key)) {
        return Reflect.set(obj, key, value, receiver);
      }

      return batch(() => {
        const hadOwn = hasOwn(obj, key);
        const isArray = Array.isArray(obj);
        const length = isArray ? obj.length : 0;
        const state = signalMap.get(key);
        const oldValue = state && hadOwn ? Reflect.get(obj, key) : undefined;
        const prev = writing;
        let ok: boolean;

        if (isArray && key === "length" && typeof value !== "number") {
          value = Number(value);
        }

        const raw = toRaw(value);

        writing = true;

        try {
          ok = Reflect.set(obj, key, raw, receiver);
        } finally {
          writing = prev;
        }

        if (ok) {
          if (state && (!hadOwn || !Object.is(oldValue, raw))) {
            bump(key);
          }

          if (!hadOwn && hasOwn(obj, key)) {
            bump(ITERATE);
          }

          if (isArray && obj.length !== length) {
            syncLength(obj, length);
          }
        }

        return ok;
      });
    },

    deleteProperty(obj, key) {
      if (isBrandSymbol(key)) {
        return true;
      }

      return batch(() => {
        const hadOwn = hasOwn(obj, key);
        const deleted = Reflect.deleteProperty(obj, key);

        if (deleted && hadOwn) {
          bump(key);
          signalMap.delete(key);
          bump(ITERATE);
        }

        return deleted;
      });
    },

    has(obj, key) {
      if (isBrandSymbol(key)) {
        return true;
      }

      const result = Reflect.has(obj, key);

      if (!result || hasOwn(obj, key)) {
        let state = signalMap.get(key);

        if (!state) {
          if (!tracking()) {
            return result;
          }

          const kind = propKind(obj, key);

          if (kind === LOCKED) {
            return result;
          }

          if (kind === ACCESSOR) {
            getSignal(ITERATE)();
            return result;
          }

          state = getSignal(key);
        }

        state();
      }

      return result;
    },

    ownKeys(obj) {
      if (tracking()) {
        getSignal(ITERATE)();
      }
      return Reflect.ownKeys(obj);
    },

    getOwnPropertyDescriptor(obj, key) {
      if (isBrandSymbol(key)) {
        return undefined;
      }

      if (!writing && !isBuiltInSymbol(key)) {
        if (tracking()) {
          getSignal(ITERATE)();
        }
      }
      return Reflect.getOwnPropertyDescriptor(obj, key);
    },

    defineProperty(obj, key, desc) {
      if (isBrandSymbol(key)) {
        return true;
      }

      if (writing || isBuiltInSymbol(key)) {
        return Reflect.defineProperty(obj, key, desc);
      }

      return batch(() => {
        const before = Object.getOwnPropertyDescriptor(obj, key);
        const isArray = Array.isArray(obj);
        const length = isArray ? obj.length : 0;

        const ok = Reflect.defineProperty(
          obj,
          key,
          "value" in desc ? { ...desc, value: toRaw(desc.value) } : desc,
        );

        if (ok) {
          const after = Object.getOwnPropertyDescriptor(obj, key)!;
          const state = signalMap.get(key);

          if (state) {
            if (
              !("value" in after) ||
              (!after.configurable && !after.writable)
            ) {
              update(state, increment);
              signalMap.delete(key);
            } else if (
              !before ||
              !("value" in before) ||
              !Object.is(before.value, after.value)
            ) {
              update(state, increment);
            }
          }

          const changed =
            before !== undefined &&
            (before.get !== after.get ||
              before.set !== after.set ||
              before.enumerable !== after.enumerable ||
              "value" in before !== "value" in after);

          if (changed || !before) {
            bump(ITERATE);
          }

          if (isArray && obj.length !== length) {
            syncLength(obj, length);
          }
        }

        return ok;
      });
    },
  });

  proxyMap.set(target, proxy);
  return proxy;
}

export function notify<T>(value: T, ...keys: PropertyKey[]) {
  if (isObject(value)) {
    const fn = (value as any)[NOTIFY];

    if (fn) {
      fn(keys);
    }
  }
}

export function toRaw<T>(value: T): T {
  return isObject(value) ? (value as any)[RAW] || value : value;
}

function _toRawDeep<T>(value: T, seen: WeakMap<object, unknown>): T {
  const raw = toRaw(value);

  if (!isObject(raw) || !(Array.isArray(raw) || isPlainObject(raw))) {
    return raw;
  }

  if (seen.has(raw)) {
    return seen.get(raw) as T;
  }

  const out = Array.isArray(raw)
    ? []
    : Object.create(Object.getPrototypeOf(raw));

  seen.set(raw, out);

  for (const key of Reflect.ownKeys(raw)) {
    if (Array.isArray(raw) && key === "length") {
      continue;
    }

    const desc = Object.getOwnPropertyDescriptor(raw, key)!;
    const clone = { ...desc };

    if ("value" in desc) {
      clone.value = _toRawDeep(desc.value, seen);
    }

    Object.defineProperty(out, key, clone);
  }

  if (Array.isArray(raw)) {
    out.length = raw.length;
  }

  return out;
}

export function toRawDeep<T>(value: T): T {
  return _toRawDeep<T>(value, new WeakMap<object, unknown>());
}
