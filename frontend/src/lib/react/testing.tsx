import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { flushSync as flush } from 'react-dom';
export * from './view';
type Options = { props?: Record<string, any> };
export function render(Component: React.ComponentType<any>, { props }: Options = {}) {
  const body = renderToStaticMarkup(<Component {...props} />);
  return { body, html: body, head: '' };
}
const roots = new WeakMap<object, Root>();
export function mount(Component: React.ComponentType<any>, { target, props }: Options & { target: Element }) {
  const root = createRoot(target);
  const ref = React.createRef<Record<string, any>>();
  flush(() => root.render(<Component {...props} ref={ref} />));
  const instance = ref.current ?? {};
  roots.set(instance, root);
  return instance;
}
export async function unmount(instance: object) {
  const root = roots.get(instance);
  if (root) flush(() => root.unmount());
  roots.delete(instance);
}
export function flushSync<T>(work?: () => T) {
  return flush(() => work?.());
}
export function createRawSnippet(factory: Function) {
  return (...args: unknown[]) => <span dangerouslySetInnerHTML={{ __html: factory(...args).render() }} />;
}
