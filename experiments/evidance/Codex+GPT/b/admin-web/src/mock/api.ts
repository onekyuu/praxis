import {
  businessDay,
  shiftDays,
  weekStart,
} from "../shared/lib/business-time.ts";
import type { MockState } from "./contracts.ts";
import { deliveriesApi } from "./deliveries.ts";
import { directoryApi } from "./directory.ts";
import { logsApi } from "./logs.ts";
import { peopleApi, visiblePeople } from "./people.ts";
import { scheduleApi, visibleSchedules } from "./schedules.ts";
import { createSession, reply } from "./session.ts";
import { OUTING_CATEGORY_ID } from "./store.ts";
import type { MockStore } from "./store.ts";

export type MockApi = ReturnType<typeof createMockApi>;

export function createMockApi(
  store: MockStore,
  actorId: number,
  businessDate: string,
  view?: MockState,
) {
  const session = createSession(store, actorId, businessDate, view);

  return {
    businessDate,
    identity: () => session.read(({ actor }) => reply(actor)),
    dashboard: () =>
      session.read((context) => {
        const users = visiblePeople(context);
        const schedules = visibleSchedules(context);
        const monday = weekStart(businessDate);
        const sunday = shiftDays(monday, 6);
        const today = schedules
          .filter(({ startTime }) => businessDay(startTime) === businessDate)
          .sort(
            (a, b) =>
              Date.parse(a.startTime) - Date.parse(b.startTime) || a.id - b.id,
          );
        const outingCount =
          OUTING_CATEGORY_ID === undefined
            ? 0
            : schedules.filter((row) => {
                const date = businessDay(row.startTime);
                return (
                  row.categoryId === OUTING_CATEGORY_ID &&
                  date >= monday &&
                  date <= sunday
                );
              }).length;

        return reply({
          today,
          outingCount,
          boundUserCount: new Set(
            users.filter(({ role }) => role !== null).map(({ id }) => id),
          ).size,
          trend: Array.from({ length: 7 }, (_, index) => {
            const date = shiftDays(businessDate, index - 6);
            return {
              date,
              count: schedules.filter(
                ({ startTime }) => businessDay(startTime) === date,
              ).length,
            };
          }),
        });
      }),
    people: peopleApi(session),
    schedules: scheduleApi(session),
    directory: directoryApi(session),
    logs: logsApi(session),
    deliveries: deliveriesApi(session),
  };
}
