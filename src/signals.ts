/*
 * signals.ts
 *
 * Copyright (c) 2026 Xiongfei Shi
 *
 * Author: Xiongfei Shi <xiongfei.shi(a)icloud.com>
 * License: Apache-2.0
 *
 * https://github.com/shixiongfei/signals
 */

import * as alien from "alien-signals";

export type Signal<T> = ReturnType<typeof alien.signal<T>>;
export type Computed<T> = ReturnType<typeof alien.computed<T>>;
export type ReadonlySignal<T> = Computed<T>;
export type Effect = ReturnType<typeof alien.effect>;
export type EffectScope = ReturnType<typeof alien.effectScope>;
export type Action<A extends unknown[], R> = { (...args: A): R };

export const signal = alien.signal;
export const computed = alien.computed;
export const effect = alien.effect;
export const effectScope = alien.effectScope;
export const isSignal = alien.isSignal;
export const isComputed = alien.isComputed;
export const isEffect = alien.isEffect;
export const isEffectScope = alien.isEffectScope;
export const trigger = alien.trigger;

export function batch<T>(fn: () => T): T {
  alien.startBatch();
  try {
    return fn();
  } finally {
    alien.endBatch();
  }
}

export function untracked<T>(fn: Signal<T> | Computed<T> | (() => T)): T {
  const sub = alien.setActiveSub(undefined);
  try {
    return fn();
  } finally {
    alien.setActiveSub(sub);
  }
}

export function peek<T>(getter: Signal<T> | Computed<T>) {
  return untracked(getter);
}

export function update<T>(state: Signal<T>, setter: (previousValue: T) => T) {
  state(setter(untracked(state)));
}

export function isReadableSignal<T>(fn: () => void): fn is ReadonlySignal<T> {
  return isSignal(fn) || isComputed(fn);
}

const actionMap = new WeakMap<Function, Action<any, any>>();
const actionSet = new WeakSet<Action<any, any>>();

export function action<A extends unknown[], R>(
  fn: (...args: A) => R,
): Action<A, R> {
  if (actionMap.has(fn)) {
    return actionMap.get(fn) as Action<A, R>;
  }

  if (actionSet.has(fn)) {
    return fn as Action<A, R>;
  }

  function wrapper(this: unknown, ...args: A) {
    return batch(() => untracked(() => fn.apply(this, args)));
  }

  actionMap.set(fn, wrapper);
  actionSet.add(wrapper);

  return wrapper as Action<A, R>;
}

export function isAction<A extends unknown[], R>(
  fn: (...args: A) => R,
): fn is Action<A, R> {
  return actionSet.has(fn);
}
