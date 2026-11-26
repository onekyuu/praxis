const assert = require('node:assert/strict')
const { test } = require('node:test')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const origin = `http://127.0.0.1:${process.env.WEB_PORT || 15171}`
const storageKey = 'schedule-eval.phase5-a.v1'
const oldLocation = '样本地点一'
const newLocation = '样本地点二'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const select = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const row = (scope, name) => scope.getByRole('row').filter({ has: scope.getByText(name, { exact: true }) })

test('降级后限制新建负责人，历史行程地点仍可编辑，失败时存储和日志保持原状', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(4000)
    const dialog = page.getByRole('dialog')
    const nav = (name) => page.getByRole('navigation', { name: '管理模块' }).getByRole('link', { name, exact: true })
    const persisted = () => page.evaluate(key => localStorage.getItem(key), storageKey)

    await page.goto(`${origin}/?userId=2&date=2026-11-26#people`)
    await button(row(page, '样本领导一'), '调整角色').click()
    await select(dialog, '角色').selectOption('minister')
    await button(dialog, '保存').click()
    await row(page, '样本领导一').getByText('干部', { exact: true }).waitFor()

    await nav('行程管理').click()
    assert.equal(await button(page, '新增行程').count(), 0)
    await select(page, '模拟角色').selectOption('1')
    await nav('行程管理').click()
    const afterDemotion = await persisted()
    await button(page, '新增行程').click()
    const choices = await select(dialog, '领导').getByRole('option').allTextContents()
    assert.deepEqual(choices, ['样本领导二'])
    await button(dialog, '取消').click()
    assert.equal(await persisted(), afterDemotion)

    await select(page, '模拟角色').selectOption('2')
    await nav('行程管理').click()
    const historicalRow = row(page, '样本外出一')
    const openHistory = () => button(historicalRow, '编辑').click()

    await openHistory()
    const selectedLeader = await select(dialog, '领导').inputValue()
    await dialog.getByLabel('地点', { exact: true }).fill(newLocation)
    await button(dialog, '保存并发布').click()
    assert.equal(selectedLeader, '3', '历史编辑必须保留原负责人，才能通过必填选择校验')
    await dialog.waitFor({ state: 'hidden' })
    await page.reload()
    await historicalRow.getByText(newLocation, { exact: true }).waitFor()
    await historicalRow.getByText('样本领导一', { exact: true }).waitFor()
    await button(historicalRow, '详情').click()
    await dialog.getByText(newLocation, { exact: true }).waitFor()
    await button(dialog, '关闭').click()

    const afterSave = await persisted()
    const state = JSON.parse(afterSave)
    const changes = state.changeLogs.data.list.filter(log => log.scheduleId === 2)
    assert.equal(changes.length, 1)
    assert.equal(changes[0].changes.old.location, oldLocation)
    assert.equal(changes[0].changes.new.location, newLocation)
    assert.equal(changes[0].changes.new.leaderId, 3)
    assert.equal(state.operationLogs.data.list.filter(log =>
      log.operatorId === 2 && log.module === 'schedule' && log.action === 'update' && log.detail === '样本外出一').length, 1)

    await openHistory()
    await dialog.getByLabel('地点', { exact: true }).fill('样本失败地点')
    await dialog.getByLabel('结束时间（北京）', { exact: true }).fill('2026-11-26T08:59')
    await button(dialog, '保存并发布').click()
    await dialog.getByRole('alert').getByText('结束时间必须晚于开始时间。', { exact: true }).waitFor()
    assert.equal(await persisted(), afterSave)
    await page.reload()
    await historicalRow.getByText(newLocation, { exact: true }).waitFor()
    assert.equal(await historicalRow.getByText('样本失败地点', { exact: true }).count(), 0)

    await nav('操作日志与变更追溯').click()
    await page.getByRole('tab', { name: '行程变更', exact: true }).click()
    await button(row(page, '样本外出一'), '查看详情').click()
    await dialog.getByText(oldLocation, { exact: true }).waitFor()
    await dialog.getByText(newLocation, { exact: true }).waitFor()
  } finally {
    await browser.close()
  }
})
