import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createPublicationReviews } from '../publication-review.mjs';

test('本次人工全选只补未操作项，撤销保留独立判断，草稿改变后清单失效', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const controls = Array.from({ length: 13 }, (_, index) => ({
    checked: false,
    dataset: { privacyIndex: String(index) },
    matches: selector => selector === '[data-privacy-index]',
  }));
  const review = {
    itemId: 'sample', revision: 'draft1', reviewId: 'test', expiresAt: Date.now() + 60000,
    checked: controls.map(() => null), bulk: new Set(),
  };
  const state = { current: { core: { item_id: 'sample' } }, publicationReview: review };
  const surface = { querySelectorAll: () => controls, querySelector: () => ({}) };
  const code = source.slice(source.indexOf('const currentPrivacyReview ='), source.indexOf('const renderPrivacy ='));
  const { change, progress } = runInNewContext(code + '\n({ change: changePrivacySelection, progress: privacyProgress })', {
    state, elements: { editorSurface: surface }, privacyChecks: controls, expectedRecordRevision: () => 'draft1',
    updateTabCompletionBadges() {}, updateTaskSummary() {}, renderEditor() {}, showToast() {},
  });
  const all = { matches: () => false };
  const undo = { matches: selector => selector === '[data-privacy-undo]' };
  assert.equal(progress().count, 0);
  change(all);
  assert.equal(progress().count, 13);
  controls[1].checked = false;
  change(controls[1]);
  change(undo);
  assert.equal(progress().count, 0);
  controls[0].checked = true;
  change(controls[0]);
  change(all);
  assert.equal(progress().count, 12);
  assert.equal(controls[1].checked, false);
  change(undo);
  assert.equal(progress().count, 1);
  assert.equal(controls[0].checked, true);
  state.dirty = true;
  change(all);
  assert.equal(state.publicationReview, null);
  assert.equal(progress().count, 0);
});

const fixture = () => {
  const state = { revision: 'a'.repeat(64), draft: { record: {} } };
  let images = [{ filename: 'front.png', sha256: '1'.repeat(64) }, { filename: 'back.png', sha256: '2'.repeat(64) }], time = 0;
  const options = { readState: async () => state, readImages: async () => images, now: () => time, lifetime: 100 };
  return { state, options, reviews: createPublicationReviews(options), images: value => { images = value; }, clock: value => { time = value; } };
};
test('发布确认只绑定当前草稿和实际图片，成功后失效', async () => {
  const f = fixture(), review = await f.reviews.prepare('sample', f.state.revision);
  const payload = { itemId: 'sample', expectedRevision: f.state.revision, reviewId: review.reviewId };
  assert.equal((await f.reviews.verify(payload)).length, 2);
  await assert.rejects(f.reviews.verify({ ...payload, itemId: 'other' }), { code: 'PUBLICATION_REVIEW_REQUIRED' });
  f.reviews.complete(review.reviewId);
  await assert.rejects(f.reviews.verify(payload), { code: 'PUBLICATION_REVIEW_REQUIRED' });
});
for (const scenario of ['文字', '图片字节', '图片顺序', '过期', '重启', '没有草稿']) test(`${scenario}变化后不能沿用旧人工确认`, async () => {
  const f = fixture(), review = await f.reviews.prepare('sample', f.state.revision);
  if (scenario === '文字') f.state.revision = 'b'.repeat(64);
  if (scenario === '图片字节') f.images([{ filename: 'front.png', sha256: '3'.repeat(64) }]);
  if (scenario === '图片顺序') f.images([{ filename: 'back.png', sha256: '2'.repeat(64) }, { filename: 'front.png', sha256: '1'.repeat(64) }]);
  if (scenario === '过期') f.clock(101);
  if (scenario === '没有草稿') f.state.draft = null;
  const reviews = scenario === '重启' ? createPublicationReviews(f.options) : f.reviews;
  await assert.rejects(reviews.verify({ itemId: 'sample', expectedRevision: review.revision, reviewId: review.reviewId }), { code: 'PUBLICATION_REVIEW_REQUIRED' });
});
