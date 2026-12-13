import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as nextTask } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../public/review-inbox.js', import.meta.url), 'utf8');

// 模拟管理员连续点选，不向真实审核接口发请求。
async function setup(read) {
 const element = () => ({
  dataset: {},
  addEventListener(name, listener) { this[name] = listener; },
  setAttribute() {}, prepend() {}, focus() {}, scrollIntoView() {},
 });
 const list = element(), refreshButton = element(), detail = element(), banner = element();
 const shown = [];
 const document = {
  createElement: element,
  querySelector: selector => selector === '#review-detail' ? detail : banner,
 };
 const bind = vm.runInNewContext(source.replaceAll('export function', 'function') + '\nbindReviewInbox;', {
  document, window: element(),
 });
 const save = bind({
  list, refreshButton, read, refresh: async () => {}, hasChanges: () => false,
  display: record => shown.push(record.id),
 });
 const open = id => list.click({ target: { closest: () => ({ dataset: { id } }) } });
 await nextTask();
 return { detail, banner, shown, save, open, refreshButton };
}

test('迟到的详情和错误提示均不能覆盖管理员新选中的来信', async () => {
 const slow = Promise.withResolvers(), failed = Promise.withResolvers();
 const desk = await setup(id => ({ first: slow.promise, second: failed.promise })[id] ?? { id });
 desk.open('first');
 desk.open('second');
 desk.open('last');
 await nextTask();
 slow.resolve({ id: 'first' });
 failed.reject(new Error('旧请求失败'));
 await nextTask();
 assert.deepEqual(desk.shown, ['last']);
 assert.equal(desk.banner.textContent, '');
 assert.equal(desk.detail.inert, false);
});

test('保存期间保留原表单，失败可重试，已保存但读取失败时防止重复提交', async () => {
 let unavailable = false;
 const desk = await setup(async id => {
  if (unavailable) throw new Error('模拟断网');
  return { id };
 });
 desk.open('A');
 await nextTask();
 const failed = Promise.withResolvers();
 const saving = desk.save(() => failed.promise);
 assert.ok(desk.detail.inert);
 desk.open('B');
 failed.reject(new Error('保存失败'));
 await saving;
 assert.deepEqual(desk.shown, ['A']);
 assert.equal(desk.detail.inert, false);
 assert.equal(desk.banner.textContent, '保存失败');

 let writes = 0;
 const write = async () => { writes++; return { message: '保存成功。' }; };
 unavailable = true;
 await desk.save(write);
 assert.match(desk.banner.textContent, /保存成功.*刷新/);
 await desk.save(write);
 assert.equal(writes, 1);
 unavailable = false;
 desk.refreshButton.click();
 await nextTask();
 await desk.save(write);
 assert.equal(writes, 2);
 assert.equal(desk.banner.dataset.tone, 'success');
});
