import assert from "node:assert/strict";
import { test } from "node:test";
import { createMockApi } from "../src/mock/api.ts";
import { mockSeed } from "../src/mock/contracts.ts";
import type { ScheduleFields } from "../src/mock/contracts.ts";
import seedJson from "../src/mock/mock-data.json" with { type: "json" };
import { createMockStore, MOCK_STORAGE_KEY } from "../src/mock/store.ts";

const date = "2026-11-26";
const categoryUpdate = {
  name: "会议",
  color: "#006699",
  sortOrder: 1,
  isActive: true,
};
const scheduleInput: ScheduleFields = {
  leaderId: 3,
  categoryId: 1,
  title: "验收协调会",
  startTime: "2026-11-26T09:30:00+08:00",
  endTime: "2026-11-26T10:15:00+08:00",
  location: "验收会议室",
  content: "核对管理端验收项目",
};

function fixture() {
  const records = new Map<string, string>();
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => {
      records.set(key, value);
    },
    removeItem: (key: string) => {
      records.delete(key);
    },
  };
  function openStore() {
    return createMockStore(storage, async (callback) => callback());
  }
  const store = openStore();
  return {
    store,
    storage,
    api: (user = 1, businessDate = date) =>
      createMockApi(store, user, businessDate),
    reopen: (user = 1) => createMockApi(openStore(), user, date),
  };
}

test("mock 契约保留完整种子、分页字段和数组响应", () => {
  const seed = mockSeed.parse(seedJson);
  assert.deepEqual(seed, seedJson);
  const { api } = fixture();
  const group = api();
  assert.deepEqual(group.directory.categories(), seed.categories);
  assert.deepEqual(group.schedules.leaders(), seed.leaders);
  const schedules = group.schedules.list({ pageSize: 2, page: 2 });
  assert.equal(schedules.code, 200);
  assert.equal(schedules.message, "success");
  assert.deepEqual(schedules.data, {
    list: [seed.schedules.data.list[0]],
    total: 3,
    page: 2,
    pageSize: 2,
    totalPages: 2,
  });
  assert.ok(Array.isArray(group.deliveries.list().data));
  assert.equal(
    group.deliveries.list({ userId: 6 }).data[0].recipientOpenid,
    "mock-recipient-6",
  );
});

test("工作台使用北京时间与完整授权范围，分配人员后刷新读回", async () => {
  const { api, reopen } = fixture();
  const group = api();
  const subsidiary = api(2);
  assert.equal(group.dashboard().data.boundUserCount, 5);
  assert.equal(subsidiary.dashboard().data.boundUserCount, 3);
  assert.equal(group.dashboard().data.today.length, 2);
  assert.equal(subsidiary.dashboard().data.today.length, 2);
  assert.equal(group.dashboard().data.outingCount, 1);
  assert.deepEqual(
    group.dashboard().data.trend.map(({ count }) => count),
    [0, 0, 0, 0, 0, 1, 2],
  );
  await subsidiary.schedules.create({
    ...scheduleInput,
    startTime: "2026-11-25T16:00:00Z",
    endTime: "2026-11-25T17:00:00Z",
  });
  assert.equal(group.dashboard().data.today.length, 3);
  assert.equal(api(1, "2026-11-25").dashboard().data.today.length, 1);
  assert.equal(group.people.list({ pageSize: 1 }).data.total, 6);
  assert.deepEqual(group.people.list({ pending: true }).data.list, []);
  assert.equal(subsidiary.people.list({ pending: true }).data.list[0].id, 5);
  await assert.rejects(group.people.update(5, "minister"), { code: 403 });
  await assert.rejects(subsidiary.people.update(5, "minister", 3), {
    code: 403,
  });
  assert.equal(reopen(2).people.list({ pending: true }).data.total, 1);
  await subsidiary.people.update(5, "minister", 2);
  assert.equal(reopen().dashboard().data.boundUserCount, 6);
  assert.equal(reopen(2).dashboard().data.boundUserCount, 4);
  assert.equal(reopen(2).people.list({ pending: true }).data.total, 0);
});

test("分类按管理员授权写入，失败后的色标和日志保持原值", async () => {
  const { api, reopen, storage } = fixture();
  const denied = api(4);
  const original = denied.directory.categories().data[0];
  await assert.rejects(denied.directory.saveCategory(categoryUpdate, 1), {
    code: 403,
  });
  assert.equal(storage.getItem(MOCK_STORAGE_KEY), null);
  assert.deepEqual(reopen().directory.categories().data[0], original);

  await api(2).directory.saveCategory(categoryUpdate, 1);
  assert.equal(
    reopen().directory.categories().data[0].color,
    categoryUpdate.color,
  );
  const written = storage.getItem(MOCK_STORAGE_KEY);
  await assert.rejects(
    api().directory.saveCategory({ ...categoryUpdate, color: "red" }, 1),
    { code: 400 },
  );
  await assert.rejects(
    denied.directory.saveCategory({ ...categoryUpdate, color: "#112233" }, 1),
    { code: 403 },
  );
  assert.equal(storage.getItem(MOCK_STORAGE_KEY), written);
  assert.equal(reopen().logs.operations({ action: "update" }).data.total, 2);
});

test("单位列表、行程查询、详情和导出按各入口授权", async () => {
  const { api } = fixture();
  assert.equal(api().directory.companies().data.total, 3);
  assert.deepEqual(
    api(2)
      .directory.companies()
      .data.list.map(({ id }) => id),
    [2],
  );
  await assert.rejects(api(2).directory.saveCompany("其他公司", 2), {
    code: 403,
  });
  const created = await api().directory.saveCompany("新建子公司");
  assert.equal(created.data.type, "subsidiary");
  await api().directory.saveCompany("示范科技", 2);
  assert.ok(
    api(2)
      .people.list()
      .data.list.every(({ company }) => company?.name === "示范科技"),
  );
  assert.equal(api(2).schedules.get(1).data.companyName, "示范科技");

  assert.equal(api(2).schedules.list().data.total, 3);
  assert.equal(api(3).schedules.list().data.total, 3);
  assert.equal(api(4).schedules.list().data.total, 2);
  assert.equal(api(5).schedules.list().data.total, 0);
  assert.throws(() => api(4).schedules.get(3), { code: 404 });
  assert.deepEqual(
    api(4)
      .schedules.exportRows()
      .data.map(({ id }) => id),
    [2, 1],
  );
  assert.deepEqual(
    api(2)
      .schedules.exportRows({
        leaderId: 6,
        companyId: 3,
        status: "published",
        categoryId: 1,
        startDate: date,
        endDate: date,
      })
      .data.map(({ id }) => id),
    [3],
  );
});

test("行程直接发布，冲突提示可继续，越权或校验失败不产生行程及审计", async () => {
  const { api, reopen, storage } = fixture();
  const subsidiary = api(2);
  assert.equal(
    subsidiary.schedules.conflicts(scheduleInput).data.hasConflict,
    true,
  );
  const saved = await subsidiary.schedules.create(scheduleInput);
  assert.equal(saved.data.status, "published");
  assert.equal(
    reopen().schedules.get(saved.data.id).data.title,
    scheduleInput.title,
  );
  const snapshot = storage.getItem(MOCK_STORAGE_KEY);
  await assert.rejects(subsidiary.schedules.update(3, { title: "越权修改" }), {
    code: 403,
  });
  await assert.rejects(subsidiary.schedules.update(1, { leaderId: 6 }), {
    code: 403,
  });
  await assert.rejects(
    api(3).schedules.create({ ...scheduleInput, leaderId: 6 }),
    { code: 403 },
  );
  await assert.rejects(api(4).schedules.create(scheduleInput), { code: 403 });
  await assert.rejects(
    subsidiary.schedules.update(saved.data.id, {
      endTime: scheduleInput.startTime,
    }),
    { code: 400 },
  );
  assert.equal(storage.getItem(MOCK_STORAGE_KEY), snapshot);

  await subsidiary.directory.saveCategory(
    { ...categoryUpdate, isActive: false },
    1,
  );
  await assert.rejects(subsidiary.schedules.create(scheduleInput), {
    code: 400,
  });
  await subsidiary.schedules.update(saved.data.id, { location: "新会议室" });
  const row = reopen().schedules.get(saved.data.id).data;
  assert.equal(row.categoryId, 1);
  assert.equal(row.location, "新会议室");
  assert.equal(row.startTime, scheduleInput.startTime);
  const update = reopen().logs.changes({
    operatorId: 2,
    startDate: date,
    endDate: date,
    action: "update",
  }).data.list[0];
  assert.deepEqual(update.changes?.old, saved.data);
  assert.equal(
    reopen().logs.operations({ operatorId: 2, action: "create" }).data.total,
    1,
  );
});

test("管理员不可降级自己，安排领导角色后补齐领导档案", async () => {
  const { api, reopen } = fixture();
  await assert.rejects(api().people.update(1, "leader"), { code: 400 });
  await api(2).people.update(5, "leader");
  assert.ok(
    reopen(2)
      .schedules.filterOptions()
      .data.editableLeaders.some(({ userId }) => userId === 5),
  );
  assert.throws(() => api(3).people.list(), { code: 403 });
  assert.throws(() => api(3).logs.operations(), { code: 403 });
  assert.equal(api(3).logs.changes().data.total, 1);
});

test("每日总结生成成功、失败、跳过结果，已发送记录不会重复创建", async () => {
  const { api, reopen, storage } = fixture();
  const permissions = api(2);
  const result = await permissions.deliveries.send(date);
  assert.deepEqual(result.data, {
    businessDate: date,
    recipientCount: 5,
    scheduleCount: 4,
    sentCount: 2,
    skippedCount: 2,
    failedCount: 1,
    mock: true,
  });
  const deliveries = reopen().deliveries.list({ businessDate: date }).data;
  assert.equal(deliveries.length, 4);
  assert.equal(deliveries.find(({ userId }) => userId === 3)?.attemptCount, 1);
  assert.equal(
    deliveries.find(({ userId }) => userId === 6)?.errorCode,
    "MOCK_FAILURE",
  );
  assert.equal(deliveries.find(({ userId }) => userId === 6)?.attemptCount, 2);
  await permissions.deliveries.send(date);
  const exhausted = await permissions.deliveries.send(date);
  assert.equal(exhausted.data.skippedCount, 5);
  const snapshot = storage.getItem(MOCK_STORAGE_KEY);
  await assert.rejects(api(3).deliveries.send(date), { code: 403 });
  await assert.rejects(api().deliveries.send("2026-02-30"), { code: 400 });
  assert.equal(storage.getItem(MOCK_STORAGE_KEY), snapshot);
});

test("浏览器存储失败不污染内存，重置还原种子，损坏状态可恢复", async () => {
  const { storage, reopen } = fixture();
  const failingStore = createMockStore(
    {
      ...storage,
      setItem() {
        throw new Error("存储已满");
      },
    },
    async (callback) => callback(),
  );
  const failingApi = createMockApi(failingStore, 1, date);
  await assert.rejects(
    failingApi.directory.saveCategory(categoryUpdate, 1),
    /存储已满/,
  );
  assert.equal(failingApi.directory.categories().data[0].color, "#1890ff");
  storage.setItem(MOCK_STORAGE_KEY, JSON.stringify({ categories: [] }));
  assert.throws(() => reopen().directory.categories(), /无法读取/);
  await failingStore.reset();
  assert.equal(reopen().directory.categories().data[0].color, "#1890ff");
});
