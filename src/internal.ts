/*
 * internal.ts
 *
 * Copyright (c) 2026 Xiongfei Shi
 *
 * Author: Xiongfei Shi <xiongfei.shi(a)icloud.com>
 * License: Apache-2.0
 *
 * https://github.com/shixiongfei/signals
 */

import { getActiveSub, setActiveSub } from "alien-signals";

export const BRAND_SYMBOL = Symbol.for("SHIXIONGFEI-SIGNALS");

export function capture<A extends unknown[], R>(fn: (...args: A) => R) {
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

export function tracking() {
  return getActiveSub() !== undefined;
}
