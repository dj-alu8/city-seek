/** Browser storage that never throws: it can be full, blocked or missing, and the game must go on without it. */
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
};

const LAST_MAP = 'virtual-map.last';
export const saveKey = (mapId: string) => `virtual-map.save.${mapId}`;
export const lastMap = () => storage.get(LAST_MAP);
export const rememberMap = (id: string) => storage.set(LAST_MAP, id);
