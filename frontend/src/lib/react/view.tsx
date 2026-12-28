import React, { createContext, useContext, useLayoutEffect, useRef, useImperativeHandle } from 'react';
import { computed, signal, effect, batch, untracked, type Signal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
export { Fragment } from 'react';
export { computed, untracked as untrack, signal as rawState } from '@preact/signals-react';
export type Component<P extends object = {}> = React.ComponentType<P>;
export type Snippet<P extends unknown[] = []> = (...params: P) => React.ReactNode;
export type HTMLButtonAttributes = React.ButtonHTMLAttributes<HTMLButtonElement>;

// Each view owns one controller for the lifetime of its React key. The controller
// holds the form, stream and timer state used by asynchronous event handlers.
type Cleanup = () => void;
type Mount = () => Cleanup | void | Promise<void>;
type Scope = {
  context: Map<unknown, unknown>;
  mounts: Mount[];
  cleanups: Cleanup[];
  exposed: object;
};
const WorkspaceContext = createContext(new Map<unknown, unknown>());
let creating: Scope | undefined;
function scope() {
  if (!creating) throw new Error('View lifecycle registration requires a component');
  return creating;
}
export function getContext<T>(key: unknown) {
  return scope().context.get(key) as T | undefined;
}
export function setContext<T>(key: unknown, value: T) {
  scope().context.set(key, value);
  return value;
}
export function onMount(fn: Mount) {
  scope().mounts.push(fn);
}
export function onDestroy(fn: Cleanup) {
  scope().cleanups.push(fn);
}
export function expose(handle: object) {
  scope().exposed = handle;
}
export function watch(run: Mount) {
  onMount(() =>
    effect(() => {
      const cleanup = run();
      return typeof cleanup === 'function' ? cleanup : undefined;
    }),
  );
}
export function tick() {
  return Promise.resolve().then(() => undefined);
}

const proxies = new WeakMap<object, object>();
const rawObjects = new WeakMap<object, object>();

// Observe changes to editable collections at the property level. DOM nodes,
// React elements, frozen data, files and class instances keep their identity.
function observable<T>(value: T): T {
  if (
    !value ||
    typeof value !== 'object' ||
    rawObjects.has(value) ||
    !Object.isExtensible(value) ||
    React.isValidElement(value)
  )
    return value;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return value;
  const known = proxies.get(value);
  if (known) return known as T;
  const revisions = new Map<PropertyKey, Signal<number>>();
  function read(key: PropertyKey) {
    let rev = revisions.get(key);
    if (!rev) {
      rev = signal(0);
      revisions.set(key, rev);
    }
    return rev.value;
  }
  function invalidate(key: PropertyKey) {
    const rev = revisions.get(key);
    if (rev) rev.value = rev.peek() + 1;
  }
  const structure = Symbol();
  const proxy = new Proxy(value, {
    get(target, key, receiver) {
      const next = Reflect.get(target, key, receiver);
      if (typeof next === 'function') return next;
      read(key);
      return observable(next);
    },
    set(target, key, next) {
      const existed = Object.hasOwn(target, key);
      const before = Reflect.get(target, key);
      const size = Array.isArray(target) ? target.length : 0;
      const ok = Reflect.set(target, key, next);
      if (ok && (!existed || !Object.is(before, next)))
        batch(() => {
          invalidate(key);
          if (!existed) invalidate(structure);
          if (Array.isArray(target) && target.length !== size) {
            invalidate('length');
            invalidate(structure);
          }
        });
      return ok;
    },
    deleteProperty(target, key) {
      const existed = Object.hasOwn(target, key);
      const ok = Reflect.deleteProperty(target, key);
      if (ok && existed)
        batch(() => {
          invalidate(key);
          invalidate(structure);
        });
      return ok;
    },
    ownKeys(target) {
      read(structure);
      return Reflect.ownKeys(target);
    },
  });
  proxies.set(value, proxy);
  rawObjects.set(proxy, value);
  return proxy;
}

export function state<T>(): { value: T | undefined };
export function state<T>(initial: T): { value: T };
export function state<T>(initial?: T) {
  const ref = signal(observable(initial));
  return {
    get value() {
      return ref.value;
    },
    set value(next: T | undefined) {
      ref.value = observable(next);
    },
  };
}
export function snapshot<T>(value: T): T {
  if (Array.isArray(value)) return value.map(snapshot) as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, snapshot(v)])) as T;
  return value;
}

type Bindings<P> = { [K in keyof P & string as `bind_${K}`]?: (value: Exclude<P[K], undefined>) => void };
type Inputs<P> = { values: P & Bindings<P>; changes: Map<PropertyKey, Signal<number>>; refs: Map<string, unknown> };
export function prop<P, K extends keyof P & string>(input: Inputs<P>, name: K): { value: P[K] };
export function prop<P, K extends keyof P & string>(
  input: Inputs<P>,
  name: K,
  initial: () => NoInfer<P[K]>,
): { value: Exclude<P[K], undefined> };
export function prop<P, K extends keyof P & string>(input: Inputs<P>, name: K, initial?: () => P[K]) {
  const revision = signal(0);
  input.changes.set(name, revision);
  let fallback: P[K] | undefined = initial?.();
  let previous = input.values[name];
  let override = false;
  return {
    get value(): P[K] | undefined {
      revision.value;
      if (!Object.is(previous, input.values[name])) {
        previous = input.values[name];
        override = false;
        fallback = initial?.();
      }
      return override || input.values[name] === undefined ? fallback : input.values[name];
    },
    set value(next: P[K]) {
      const change = input.values[('bind_' + name) as keyof Bindings<P>] as ((v: P[K]) => void) | undefined;
      if (change) {
        change(next);
        return;
      }
      if (override && Object.is(next, fallback)) return;
      fallback = next;
      override = true;
      revision.value = revision.peek() + 1;
    },
  };
}
export function component<P extends object>(setup: (input: Inputs<P>) => () => React.ReactNode) {
  function Controller(props: P & Bindings<P> & { ref?: React.Ref<object> }) {
    const parent = useContext(WorkspaceContext);
    const instance = useRef<{ input: Inputs<P>; scope: Scope; render: () => React.ReactNode } | null>(null);
    if (!instance.current) {
      const current: Scope = { context: new Map(parent), mounts: [], cleanups: [], exposed: {} };
      const input: Inputs<P> = { values: props, changes: new Map(), refs: new Map() };
      const before = creating;
      creating = current;
      try {
        instance.current = { input, scope: current, render: untracked(() => setup(input)) };
      } finally {
        creating = before;
      }
    }
    const { scope: current, input, render } = instance.current;
    useImperativeHandle(props.ref, () => current.exposed, [current]);
    useLayoutEffect(() => {
      const old = input.values;
      input.values = props;
      batch(() => {
        input.changes.forEach((revision, key) => {
          if (!Object.is(Reflect.get(old, key), Reflect.get(props, key))) revision.value = revision.peek() + 1;
        });
      });
    });
    useLayoutEffect(() => {
      const disposers = current.mounts.map((run) => run());
      return () => {
        for (const dispose of disposers) if (typeof dispose === 'function') dispose();
        for (const dispose of current.cleanups) dispose();
      };
    }, [current]);
    const tracker = useSignals(1);
    try {
      const content = render();
      return current.context.size === parent.size ? (
        content
      ) : (
        <WorkspaceContext.Provider value={current.context}>{content}</WorkspaceContext.Provider>
      );
    } finally {
      tracker.f();
    }
  }
  Controller.displayName = setup.name;
  return Controller;
}

type Refs = { refs: Map<string, unknown> };
export function refFor(owner: Refs, key: string, set: (node: any) => void) {
  if (!owner.refs.has(key)) owner.refs.set(key, (node: unknown) => set(node ?? undefined));
  return owner.refs.get(key) as React.RefCallback<any>;
}
export function measure(owner: Refs, id: number, update: (node: HTMLElement) => void) {
  const key = 'measure' + id;
  if (!owner.refs.has(key)) {
    let obs: ResizeObserver | undefined;
    owner.refs.set(key, (node: HTMLElement | null) => {
      obs?.disconnect();
      if (node) {
        update(node);
        if (typeof ResizeObserver !== 'undefined') {
          obs = new ResizeObserver(() => update(node));
          obs.observe(node);
        }
      }
    });
  }
  return owner.refs.get(key) as React.RefCallback<HTMLElement>;
}
const ids = new WeakMap<object, string>();
let id = 0;
export function nextId() {
  return 'view-' + ++id;
}
export function keyFor(item: unknown): React.Key {
  if (item !== null && typeof item === 'object') {
    if (!ids.has(item)) ids.set(item, nextId());
    return ids.get(item)!;
  }
  return String(item);
}
export function items<T extends readonly unknown[]>(values: T): T[number][];
export function items<T>(values: Iterable<T> | ArrayLike<T> | undefined | null): T[];
export function items<T>(values: Iterable<T> | ArrayLike<T> | undefined | null): T[] {
  return values ? Array.from(values) : [];
}
export function classes(...values: unknown[]) {
  return values.filter(Boolean).join(' ');
}
export function style(raw: string | React.CSSProperties | null | undefined): React.CSSProperties {
  if (!raw) return {};
  if (typeof raw !== 'string') return raw;
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 1) continue;
    const key = part.slice(0, colon).trim();
    result[key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = part
      .slice(colon + 1)
      .trim();
  }
  return result as React.CSSProperties;
}
export function inputValue<T extends string | undefined>(
  node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  previous: T,
): Exclude<T, undefined>;
export function inputValue<T>(node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, previous: T): T;
export function inputValue<T>(node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, previous: T): T {
  const numeric =
    node.type === 'number' || node.type === 'range' || (node.tagName === 'SELECT' && typeof previous === 'number');
  return (numeric ? (node.value === '' ? undefined : Number(node.value)) : node.value) as T;
}
export function Element({
  tag,
  children,
  ...props
}: {
  tag: string;
  children?: React.ReactNode;
  [key: string]: unknown;
}) {
  return React.createElement(tag, props, children);
}
export function only(child: React.ReactNode): React.ReactElement {
  if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.type === React.Fragment)
    return only(child.props.children);
  return React.Children.only(child) as React.ReactElement;
}
export function text(child: React.ReactNode): string {
  if (React.isValidElement<{ children?: React.ReactNode }>(child)) return text(child.props.children);
  if (Array.isArray(child)) return child.map(text).join('');
  return String(child ?? '');
}
export function Listener({
  target,
  event,
  handler,
}: {
  target: 'window' | 'document';
  event: string;
  handler: (event: any) => void;
}) {
  useLayoutEffect(() => {
    const host: EventTarget = target === 'window' ? window : document;
    host.addEventListener(event, handler);
    return () => host.removeEventListener(event, handler);
  }, [target, event, handler]);
  return null;
}

export function editable<T>(derive: () => T) {
  const source = computed(() => signal(derive()));
  return {
    get value() {
      return source.value.value;
    },
    set value(next: T) {
      source.peek().value = next;
    },
  };
}
declare module 'react' {
  interface CSSProperties {
    [name: `--${string}`]: string | number | undefined;
  }
}
