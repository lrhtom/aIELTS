// Only signal invalidation. Each tab reads the authenticated account's latest
// selection from the server, without broadcasting endpoints or credentials.
export function watchModelSelection(owner: string, reload: () => void) {
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('aielts:models:' + owner) : null;
  if (channel) channel.onmessage = reload;
  window.addEventListener('focus', reload);
  return () => {
    channel?.close();
    window.removeEventListener('focus', reload);
  };
}

export function signalModelSelection(owner: string) {
  if (typeof BroadcastChannel !== 'function') return;
  const channel = new BroadcastChannel('aielts:models:' + owner);
  channel.postMessage('refresh');
  channel.close();
}
