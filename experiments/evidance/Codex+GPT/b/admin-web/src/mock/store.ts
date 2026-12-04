import rawSeed from "./mock-data.json" with { type: "json" };
import { mockSeed, mockState } from "./contracts.ts";
import type { MockState } from "./contracts.ts";

const seed = mockSeed.parse(rawSeed);

export const SAMPLE_USERS = seed.users.data.list.map(({ id, nickname }) => ({
  id,
  nickname,
}));
export const MOCK_FAILED_RECIPIENTS = new Set(
  seed.dailyDeliveries.data
    .filter(({ status }) => status === "failed")
    .map(({ userId }) => userId),
);
export const OUTING_CATEGORY_ID = seed.categories.data.find(
  ({ name }) => name === "出差",
)?.id;
export const MOCK_STORAGE_KEY = "schedule-admin-web:mock:v1";

const initialState: MockState = {
  users: seed.users.data.list,
  companies: seed.companies.data.list,
  leaders: seed.leaders.data.list,
  schedules: seed.schedules.data.list,
  categories: seed.categories.data,
  operationLogs: seed.operationLogs.data.list,
  changeLogs: seed.changeLogs.data.list,
  dailyDeliveries: seed.dailyDeliveries.data,
};

type Snapshot = { state: MockState } | { error: string };
type MockStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type ExclusiveWrite = <T>(callback: () => T) => Promise<T>;

export type MockStore = ReturnType<typeof createMockStore>;

export function createMockStore(
  storage: MockStorage,
  exclusively: ExclusiveWrite,
) {
  const listeners = new Set<() => void>();
  let lastRaw: string | null | undefined;
  let snapshot: Snapshot = { state: initialState };

  function getSnapshot(): Snapshot {
    try {
      const raw = storage.getItem(MOCK_STORAGE_KEY);
      if (raw !== lastRaw) {
        const state =
          raw === null ? initialState : mockState.parse(JSON.parse(raw));
        if (
          raw !== null &&
          !SAMPLE_USERS.every(({ id }) =>
            state.users.some((user) => user.id === id),
          )
        )
          throw new Error("本地样本缺少身份记录");
        snapshot = { state };
        lastRaw = raw;
      }
    } catch {
      lastRaw = undefined;
      if (!("error" in snapshot)) {
        snapshot = { error: "无法读取本地模拟数据。请重置样本后重试。" };
      }
    }
    return snapshot;
  }

  function notify() {
    listeners.forEach((listener) => listener());
  }

  return {
    getSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify,
    write<T>(change: (state: MockState) => T): Promise<T> {
      return exclusively(() => {
        const current = getSnapshot();
        if ("error" in current) throw new Error(current.error);
        const draft = structuredClone(current.state);
        const result = change(draft);
        const validated = mockState.parse(draft);
        const serialized = JSON.stringify(validated);
        storage.setItem(MOCK_STORAGE_KEY, serialized);
        snapshot = { state: validated };
        lastRaw = serialized;
        notify();
        return result;
      });
    },
    reset(): Promise<void> {
      return exclusively(() => {
        storage.removeItem(MOCK_STORAGE_KEY);
        notify();
      });
    },
  };
}
