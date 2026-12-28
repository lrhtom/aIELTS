import { computed, signal, untracked, type ReadonlySignal } from '@preact/signals-react';

type Readable<T> = Pick<ReadonlySignal<T>, 'value' | 'subscribe' | 'peek'>;

export function writable<T>(initial: T) {
  const ref = signal(initial);
  return {
    get value() {
      return ref.value;
    },
    set value(v: T) {
      ref.value = v;
    },
    peek: () => ref.peek(),
    subscribe: (run: (v: T) => void) => ref.subscribe(run),
    set(v: T) {
      ref.value = v;
    },
    update(fn: (v: T) => T) {
      ref.value = fn(ref.peek());
    },
  };
}

export function get<T>(store: Readable<T>): T {
  return untracked(() => store.value);
}
export function derived<A, B, R>(sources: [Readable<A>, Readable<B>], fn: (inputs: [A, B]) => R): ReadonlySignal<R>;
export function derived<A, R>(source: Readable<A>, fn: (input: A) => R): ReadonlySignal<R>;
export function derived(source: Readable<unknown> | Readable<unknown>[], fn: Function) {
  return computed(() => fn(Array.isArray(source) ? source.map((s) => s.value) : source.value));
}

export function readable<T>(value: T): Readable<T> {
  return signal(value);
}
