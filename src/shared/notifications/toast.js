const listeners = new Set();
const durations = { success: 4000, info: 4000, warning: 6000, error: 6000 };
let notifications = [];
let nextId = 0;

export function subscribeToToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readToasts() {
  return notifications;
}

function update(next) {
  notifications = next;
  listeners.forEach(listener => listener());
}

export function dismissToast(id) {
  update(notifications.filter(notification => notification.id !== id));
}

export function clearToasts() {
  if (notifications.length) update([]);
}

function addToast(kind, title, detail = '') {
  const text = String(title ?? '').trim();
  const description = String(detail ?? '').trim();
  if (!text || notifications.some(item => item.kind === kind && item.title === text && item.detail === description)) return;
  update([...notifications, { id: ++nextId, kind, title: text, detail: description, duration: durations[kind] }]);
}

export const toast = {
  success: (title, detail) => addToast('success', title, detail),
  error: (title, detail) => addToast('error', title, detail),
  warning: (title, detail) => addToast('warning', title, detail),
  info: (title, detail) => addToast('info', title, detail),
};
