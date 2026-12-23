// What this browser remembers between visits. Where it is set to keep nothing,
// the page still works, and remembers for as long as it is open.
const memory = new Map<string, string>();

export const store = {
  getItem(key: string): string | null {
    try {
      return memory.get(key) ?? localStorage.getItem(key);
    } catch {
      return memory.get(key) ?? null;
    }
  },
  setItem(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
      memory.delete(key);
    } catch {
      memory.set(key, value);
    }
  },
  /** Whether anything saved here outlives the page. */
  lasts(): boolean {
    try {
      localStorage.setItem("yonder check", "1");
      localStorage.removeItem("yonder check");
      return true;
    } catch {
      return false;
    }
  },
};
