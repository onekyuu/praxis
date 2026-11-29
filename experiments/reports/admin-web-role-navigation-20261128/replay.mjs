// 在首次交付的干净构建上，经真实控件写入角色、切换身份并读回页面。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const project = path.resolve(process.argv[2]);
const {chromium} = createRequire(path.join(project, 'package.json'))('playwright-core');
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const origin = 'http://admin.test';
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const asset = path.join(project, 'dist', url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(asset)) return route.fulfill({status:404, body:''});
    return route.fulfill({path:asset, contentType:{'.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css'}[path.extname(asset)]});
  });
  await page.goto(origin + '/#people');
  await page.getByRole('button',{name:'调整 示范子公司管理员 角色'}).click();
  const dialog = page.getByRole('dialog');
  const role = dialog.locator('select[name="role"]');
  const before = await role.inputValue();
  assert.equal(before,'admin');
  await role.selectOption('minister');
  await dialog.getByRole('button',{name:'保存',exact:true}).click();
  const saved = await page.getByRole('status').innerText();
  await page.locator('summary[aria-label^="模拟身份"]').click();
  await page.getByLabel('模拟身份',{exact:true}).selectOption('2');
  await page.getByRole('heading',{name:'当前角色无权访问'}).waitFor();
  const observed = {delivery:'b10a093709a785859080338198bec252c2007e5c',userId:2,before,after:'minister',saved,url:page.url(),heading:await page.locator('main h1').innerText(),account:await page.locator('.account-copy').innerText()};
  assert.equal(new URL(observed.url).hash,'#dashboard');
  assert.match(observed.account,/干部/);
  console.log(JSON.stringify(observed,null,2));
} finally {
  await browser.close();
}
