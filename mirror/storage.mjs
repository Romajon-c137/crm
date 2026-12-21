// The opaque-origin demo cannot access the browser's Storage API.
const values = new Map();
export const localStorage = {
  getItem: key => values.get(String(key)) ?? null,
  setItem: (key, value) => values.set(String(key), String(value)),
  removeItem: key => values.delete(String(key)),
  clear: () => values.clear(),
};
