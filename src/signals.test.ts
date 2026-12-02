/*
 * signals.test.ts
 *
 * Copyright (c) 2026 Xiongfei Shi
 *
 * Author: Xiongfei Shi <xiongfei.shi(a)icloud.com>
 * License: Apache-2.0
 *
 * https://github.com/shixiongfei/signals
 */

import assert from "node:assert";
import { describe, test } from "node:test";
import * as signals from "./signals.ts";
import type { ReadonlySignal } from "./signals.ts";

describe("Signals Unit Test", () => {
  test("test signal", () => {
    const count = signals.signal(0);
    const state = signals.signal<number | undefined>();

    assert.strictEqual(state(), undefined);
    assert.strictEqual(count(), 0);
    assert.strictEqual(signals.peek(count), 0);

    count(1);
    assert.strictEqual(count(), 1);

    signals.update(count, (n) => n + 1);
    assert.strictEqual(count(), 2);

    signals.update(count, (n) => n * 10);
    signals.update(count, (n) => n + 1);
    assert.strictEqual(count(), 21);
    assert.strictEqual(signals.peek(count), 21);

    assert.strictEqual(signals.isSignal(count), true);
    assert.strictEqual(signals.isComputed(count), false);
    assert.strictEqual(signals.isReadableSignal(count), true);

    assert.strictEqual(signals.isSignal(null), false);
    assert.strictEqual(signals.isComputed(null), false);
    assert.strictEqual(signals.isReadableSignal(null), false);

    let calls = 0;

    const f1 = () => {
      calls++;
      return 1;
    };

    const f2 = () => {
      calls++;
      return 2;
    };

    const fn = signals.signal(f1);

    assert.strictEqual(fn(), f1);

    fn(f2);

    assert.strictEqual(fn(), f2);
    assert.strictEqual(signals.peek(fn), f2);
    assert.strictEqual(calls, 0);

    let received: unknown;

    signals.update(fn, (prev) => {
      received = prev;
      return () => prev() + 10;
    });

    assert.strictEqual(received, f2);
    assert.strictEqual(fn()(), 12);
    assert.strictEqual(calls, 1);
  });

  test("test computed", () => {
    const count = signals.signal(0);
    const computed1 = signals.computed(count);
    const readonly: ReadonlySignal<number> = computed1;
    const computed2 = signals.computed(readonly);
    const double = signals.computed(() => count() * 2);
    const trible = signals.computed(() => count() * 3);

    count(5);

    assert.strictEqual(computed1(), 5);
    assert.strictEqual(computed2(), 5);
    assert.strictEqual(double(), 10);
    assert.strictEqual(signals.peek(double), 10);
    assert.strictEqual(trible(), 15);

    assert.strictEqual(signals.isSignal(double), false);
    assert.strictEqual(signals.isComputed(double), true);
    assert.strictEqual(signals.isReadableSignal(double), true);

    const f1 = () => 1;
    const f2 = () => 2;
    const flag = signals.signal(true);
    const picked = signals.computed(() => (flag() ? f1 : f2));

    assert.strictEqual(picked(), f1);

    flag(false);

    assert.strictEqual(picked(), f2);
  });

  test("test effect", () => {
    const output: number[] = [];
    const count = signals.signal(0);

    count(0);
    const dispose1 = signals.effect(() => {
      output.push(count() * 2);
    });

    count(2);
    assert.deepStrictEqual(output, [0, 4]);

    assert.deepStrictEqual(signals.isEffect(dispose1), true);
    assert.deepStrictEqual(signals.isEffect(null), false);
    assert.deepStrictEqual(signals.isEffect(count), false);

    dispose1();
    count(3);
    assert.deepStrictEqual(output, [0, 4]);

    output.splice(0, output.length);

    const show = signals.signal(true);

    count(0);
    const dispose2 = signals.effect(() => {
      if (show()) {
        signals.effect(() => {
          output.push(count());
        });
      }
    });

    count(2);
    assert.deepStrictEqual(output, [0, 2]);

    show(false);

    count(3);
    count(4);
    assert.deepStrictEqual(output, [0, 2]);

    count(0);
    show(true);

    count(5);
    assert.deepStrictEqual(output, [0, 2, 0, 5]);

    dispose2();
    output.splice(0, output.length);

    const fnA = () => 1;
    const fnB = () => 2;
    const fnSig = signals.signal(fnA);
    const fnOut: unknown[] = [];

    const dispose3 = signals.effect(() => {
      fnOut.push(fnSig());
    });

    fnSig(fnB);

    dispose3();
    assert.deepStrictEqual(fnOut, [fnA, fnB]);

    const num = signals.signal(1);
    const numOut: number[] = [];

    const dispose4 = signals.effect(() => {
      numOut.push(num());
    });

    num(1);
    signals.update(num, (v) => v);
    signals.update(num, (v) => v + 1);
    signals.update(num, (v) => v + 1);

    dispose4();
    assert.deepStrictEqual(numOut, [1, 2, 3]);

    const src = signals.signal(0);
    const twice = signals.computed(() => src() * 2);
    const peekOut: number[] = [];

    const dispose5 = signals.effect(() => {
      peekOut.push(signals.peek(src) + signals.peek(twice));
    });

    src(1);
    src(2);

    dispose5();
    assert.deepStrictEqual(peekOut, [0]);

    const self = signals.signal(0);
    let selfRuns = 0;

    const dispose6 = signals.effect(() => {
      selfRuns++;
      signals.update(self, (v) => v + 1);
    });

    self(100);

    dispose6();
    assert.strictEqual(selfRuns, 1);
    assert.strictEqual(self(), 100);

    count(1);
    const dispose7 = signals.effect(() => {
      output.push(count());

      return () => {
        output.push(count() * 2);
      };
    });

    count(2);
    dispose7();
    count(3);

    assert.deepStrictEqual(output, [1, 4, 2, 4]);
  });

  test("test effect scope", () => {
    const output: number[] = [];
    const count = signals.signal(1);

    const dispose = signals.effectScope(() => {
      signals.effect(() => {
        output.push(count() * 2);
      });

      signals.effect(() => {
        output.push(count() * 3);
      });
    });

    count(2);
    assert.deepStrictEqual(output, [2, 3, 4, 6]);
    assert.strictEqual(signals.isEffectScope(dispose), true);
    assert.strictEqual(signals.isEffectScope(count), false);

    dispose();
    count(3);

    assert.deepStrictEqual(output, [2, 3, 4, 6]);
  });

  test("test batch", () => {
    const output: number[] = [];
    const count = signals.signal(0);
    const countdown = signals.signal(10);

    count(0);

    const dispose1 = signals.effect(() => {
      output.push(count());
    });

    const dispose2 = signals.effect(() => {
      output.push(countdown());
    });

    signals.batch(() => {
      signals.update(count, (c) => c + 1);
      output.push(-100);
      signals.update(countdown, (c) => c - 1);
    });

    assert.deepStrictEqual(output, [0, 10, -100, 1, 9]);

    dispose1();
    dispose2();
  });

  test("test untracked", () => {
    const a = signals.signal(1);
    const b = signals.signal(10);
    const output: number[] = [];

    const dispose = signals.effect(() => {
      signals.untracked(() => a());
      output.push(b());
    });

    a(2);
    assert.deepStrictEqual(output, [10]);

    b(20);
    assert.deepStrictEqual(output, [10, 20]);

    dispose();
  });

  test("test batch - return value and nested batch", () => {
    assert.strictEqual(
      signals.batch(() => 42),
      42,
    );

    const output: number[] = [];
    const count = signals.signal(0);

    const dispose = signals.effect(() => {
      output.push(count());
    });

    signals.batch(() => {
      count(1);
      signals.batch(() => count(2));
      count(3);
    });

    dispose();
    assert.deepStrictEqual(output, [0, 3]);
  });

  test("test action", () => {
    const inc = (a: number, b: number) => a + b;
    const add = signals.action(inc);
    const sum = signals.action(inc);
    const plus = signals.action(add);
    assert.strictEqual(add, sum);
    assert.strictEqual(add, plus);
    assert.strictEqual(sum, plus);
    assert.strictEqual(add(1, 2), 3);
    assert.strictEqual(signals.isAction(inc), false);
    assert.strictEqual(signals.isAction(add), true);
    assert.strictEqual(signals.isAction(sum), true);
    assert.strictEqual(signals.isAction(plus), true);

    const ctx = { base: 10 };
    const withThis = signals.action(function (
      this: { base: number },
      n: number,
    ) {
      return this.base + n;
    });
    assert.strictEqual(withThis.call(ctx, 5), 15);
    assert.strictEqual(signals.isAction(withThis), true);

    const output: number[] = [];
    const a = signals.signal(0);
    const b = signals.signal(0);

    const dispose1 = signals.effect(() => {
      output.push(a() + b());
    });

    const setBoth = signals.action((n: number) => {
      a(n);
      output.push(-100);
      b(n);
    });

    setBoth(1);
    assert.deepStrictEqual(output, [0, -100, 2]);
    assert.strictEqual(signals.isAction(setBoth), true);
    assert.strictEqual(signals.isAction(dispose1), false);
    assert.strictEqual(signals.isAction(null), false);

    dispose1();

    const count = signals.signal(0);
    const readOut: number[] = [];
    const readCount = signals.action(() => count());

    const dispose2 = signals.effect(() => {
      readOut.push(readCount());
    });

    count(1);
    count(2);

    dispose2();
    assert.deepStrictEqual(readOut, [0]);

    const errOut: number[] = [];
    const n = signals.signal(0);

    const dispose3 = signals.effect(() => {
      errOut.push(n());
    });

    const failing = signals.action(() => {
      n(1);
      throw new Error("boom");
    });

    assert.throws(() => failing(), /boom/);
    assert.deepStrictEqual(errOut, [0, 1]);

    n(2);
    assert.deepStrictEqual(errOut, [0, 1, 2]);

    dispose3();
  });

  test("test trigger", () => {
    const count = signals.signal(0);
    const output: number[] = [];

    const dispose = signals.effect(() => {
      output.push(count());
    });

    signals.trigger(() => count());
    assert.deepStrictEqual(output, [0, 0]);

    signals.batch(() => {
      signals.trigger(() => count());
      signals.trigger(() => count());
    });
    assert.deepStrictEqual(output, [0, 0, 0]);

    dispose();

    signals.trigger(() => count());
    assert.deepStrictEqual(output, [0, 0, 0]);
  });
});
