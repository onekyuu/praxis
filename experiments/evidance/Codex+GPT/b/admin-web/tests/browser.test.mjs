import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const origin = process.env.ADMIN_WEB_URL ?? "http://127.0.0.1:15173/";
const screenshotDir = process.env.ADMIN_WEB_SCREENSHOTS;
let browser;

before(async () => {
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  browser = await chromium.launch({
    channel: process.env.ADMIN_WEB_BROWSER ?? "chrome",
  });
});

after(async () => {
  await browser?.close();
});

async function scenario(t, path = "", viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  context.setDefaultTimeout(5000);
  t.after(() => context.close());
  const errors = [];
  const externalRequests = [];
  context.on("page", (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
  });
  context.on("request", (request) => {
    if (new URL(request.url()).origin !== new URL(origin).origin)
      externalRequests.push(request.url());
  });
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(externalRequests, []);
  });
  const page = await context.newPage();
  await page.goto(new URL(path, origin).href);
  await page.getByRole("main").waitFor();
  return page;
}

async function visibleText(locator, expected) {
  await locator.filter({ hasText: expected }).waitFor({ state: "visible" });
  assert.match(await locator.innerText(), expected);
}

async function go(page, label) {
  await page
    .getByRole("navigation", { name: "业务导航" })
    .getByRole("link", { name: label, exact: true })
    .click();
}

test("工作台人数、人员分配、分类更新、身份切换及重置", async (t) => {
  const page = await scenario(t);
  const users = page.getByRole("region", { name: "已绑定用户数" });
  await visibleText(users, /5 人/);
  await visibleText(page.getByRole("region", { name: "今日行程数" }), /2 项/);
  if (screenshotDir)
    await page.screenshot({
      path: join(screenshotDir, "dashboard.png"),
      fullPage: true,
    });

  const actor = page.getByLabel("模拟身份");
  await actor.selectOption("2");
  await visibleText(users, /3 人/);
  await go(page, "人员与角色");
  await page.getByLabel("人员角色").selectOption("pending");
  await page.getByRole("button", { name: "分配角色", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("角色", { exact: true }).selectOption("minister");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await visibleText(page.getByRole("status"), /人员角色与单位已保存/);
  await go(page, "工作台");
  await page.reload();
  await visibleText(users, /4 人/);

  await go(page, "单位与分类");
  assert.equal(
    await page
      .getByRole("table", { name: "单位列表" })
      .getByRole("row")
      .count(),
    2,
  );
  assert.equal(await page.getByRole("button", { name: /新增单位/ }).count(), 0);
  await page
    .getByRole("row", { name: /会议/ })
    .getByRole("button", { name: "编辑" })
    .click();
  await dialog.getByLabel("色标", { exact: true }).fill("#006699");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await visibleText(page.getByRole("row", { name: /会议/ }), /#006699/);
  await page.reload();
  await visibleText(page.getByRole("row", { name: /会议/ }), /#006699/);
  await actor.selectOption("4");
  await visibleText(page.getByRole("row", { name: /会议/ }), /#006699/);
  assert.equal(
    await page
      .getByRole("row", { name: /会议/ })
      .getByRole("button", { name: "编辑" })
      .count(),
    0,
  );
  if (screenshotDir)
    await page.screenshot({
      path: join(screenshotDir, "directory.png"),
      fullPage: true,
    });

  await page.getByRole("button", { name: "重置样本", exact: true }).click();
  await dialog.getByRole("button", { name: "确认重置" }).click();
  await visibleText(page.getByRole("row", { name: /会议/ }), /#1890ff/);
  await actor.selectOption("1");
  await go(page, "工作台");
  await visibleText(users, /5 人/);
});

test("发布和编辑行程、冲突确认、组合查询与可用范围导出", async (t) => {
  const page = await scenario(t, "?user=2#schedules");
  const scheduleTable = page.getByRole("table", { name: "行程台账" });
  const otherCompanyRow = scheduleTable.getByRole("row", { name: /项目讨论/ });
  await visibleText(otherCompanyRow, /对照子公司/);
  assert.equal(
    await otherCompanyRow.getByRole("button", { name: "编辑" }).count(),
    0,
  );
  const addButton = page.getByRole("button", { name: /新增行程/ });
  await addButton.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("领导", { exact: true }).selectOption("3");
  await dialog.getByLabel("分类", { exact: true }).selectOption("1");
  await dialog.getByLabel("事由", { exact: true }).fill("桌面验收会议");
  await dialog.getByLabel("地点", { exact: true }).fill("验收会场");
  await dialog.getByLabel("行程内容", { exact: true }).fill("执行六模块联测");
  await dialog.getByRole("button", { name: "发布行程", exact: true }).click();
  await visibleText(dialog.getByRole("alert"), /园区调研.*时间重叠/);
  await dialog.getByRole("button", { name: "仍然发布" }).click();
  const row = scheduleTable.getByRole("row", { name: /桌面验收会议/ });
  await visibleText(row, /已发布/);
  await row.getByRole("button", { name: "详情", exact: true }).click();
  await visibleText(dialog, /执行六模块联测/);
  await page.keyboard.press("Escape");
  assert.equal(await dialog.count(), 0);
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent),
    "详情",
  );
  await row.getByRole("button", { name: "编辑", exact: true }).click();
  await dialog.getByLabel("地点", { exact: true }).fill("变更后会场");
  await dialog.getByRole("button", { name: "发布行程", exact: true }).click();
  await dialog.getByRole("button", { name: "仍然发布" }).click();
  await visibleText(row, /变更后会场/);
  await page.reload();
  await visibleText(row, /变更后会场/);

  await page.getByLabel("领导", { exact: true }).selectOption("6");
  await page.getByLabel("单位", { exact: true }).selectOption("3");
  await page.getByLabel("起始日期", { exact: true }).fill("2026-11-26");
  await page.getByLabel("结束日期", { exact: true }).fill("2026-11-26");
  await page.getByLabel("分类", { exact: true }).selectOption("1");
  await page.getByLabel("状态", { exact: true }).selectOption("published");
  await visibleText(page.getByRole("navigation", { name: "分页" }), /共 1 条/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出筛选结果" }).click(),
  ]);
  const csv = await readFile(await download.path(), "utf8");
  assert.match(csv, /项目讨论/);
  assert.doesNotMatch(csv, /桌面验收会议|园区调研/);

  await page.getByLabel("模拟身份").selectOption("4");
  await visibleText(scheduleTable, /园区调研/);
  assert.equal(await otherCompanyRow.count(), 0);
  assert.equal(await addButton.count(), 0);
});

test("操作日志和变更明细、日志导出、推送结果以及窄视口", async (t) => {
  const page = await scenario(t, "?user=2#logs", { width: 800, height: 900 });
  await page.getByLabel("操作人", { exact: true }).selectOption("1");
  await page.getByLabel("操作类型", { exact: true }).selectOption("update");
  await page.getByLabel("起始日期").fill("2026-11-25");
  await page.getByLabel("结束日期").fill("2026-11-25");
  await visibleText(
    page.getByRole("table", { name: "操作日志" }),
    /更新周例会地点/,
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出筛选结果" }).click(),
  ]);
  assert.match(await readFile(await download.path(), "utf8"), /更新周例会地点/);
  await page.getByRole("button", { name: "行程变更记录" }).click();
  await page.getByRole("button", { name: "查看明细" }).click();
  const dialog = page.getByRole("dialog");
  await visibleText(
    dialog.getByRole("row", { name: /地点/ }),
    /原会场.*示例会场/s,
  );
  await page.keyboard.press("Escape");

  await go(page, "服务号推送");
  await page.getByLabel("接收人").selectOption("6");
  const deliveries = page.getByRole("table", { name: "每日总结推送记录" });
  await visibleText(deliveries, /对照领导.*模拟发送失败/s);
  await page.getByRole("button", { name: "模拟触发每日总结" }).click();
  await dialog.getByRole("button", { name: "开始模拟" }).click();
  await visibleText(
    page.getByRole("status"),
    /成功 2 条，失败 1 条，跳过 2 条/,
  );
  await page.reload();
  await visibleText(deliveries, /示范子公司管理员/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.getByLabel("模拟身份").selectOption("3");
  await visibleText(page.getByRole("heading", { level: 1 }), /无权访问/);
});

test("同一浏览器的两页并发保存不同分类，均可读回", async (t) => {
  const page = await scenario(t, "?user=1#directory");
  const otherPage = await page.context().newPage();
  await otherPage.goto(new URL("?user=2#directory", origin).href);
  const forms = await Promise.all([
    editCategory(page, "会议", "#164b87"),
    editCategory(otherPage, "出差", "#14532d"),
  ]);
  await Promise.all(
    forms.map((form) =>
      form.getByRole("button", { name: "保存", exact: true }).click(),
    ),
  );
  await visibleText(page.getByRole("row", { name: /会议/ }), /#164b87/);
  await visibleText(page.getByRole("row", { name: /出差/ }), /#14532d/);
  await otherPage.reload();
  await visibleText(otherPage.getByRole("row", { name: /会议/ }), /#164b87/);
  await visibleText(otherPage.getByRole("row", { name: /出差/ }), /#14532d/);
});

async function editCategory(page, category, color) {
  await page
    .getByRole("row", { name: new RegExp(category) })
    .getByRole("button", { name: "编辑" })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("色标", { exact: true }).fill(color);
  return dialog;
}
