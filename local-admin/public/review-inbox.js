export function notify(message, tone = 'error') {
 const banner = document.querySelector('#desk-message');
 banner.textContent = message;
 banner.dataset.tone = tone;
}

// 审核与联系共用同一套切换规则。迟到的读取不能覆盖新选择，保存期间保留原表单。
export function bindReviewInbox({ list, refreshButton, refresh, read, display, hasChanges }) {
 const detail = document.querySelector('#review-detail');
 const search = document.querySelector('#inbox-search');
 const back = document.createElement('button');
 back.type = 'button';
 back.className = 'back-to-inbox';
 back.textContent = '返回列表';
 back.addEventListener('click', () => {
  const item = list.querySelector('[aria-pressed="true"]') ?? search;
  item.focus({ preventScroll: true });
  item.scrollIntoView({ block: 'center' });
 });

 let generation = 0;
 let saving = false;
 let needsRefresh = false;
 let currentId;
 function lock(locked) {
  detail.inert = locked;
  detail.setAttribute('aria-busy', String(locked));
  refreshButton.disabled = locked;
 }
 function show(record) {
  display(record);
  currentId = record.id;
  needsRefresh = false;
  detail.prepend(back);
 }
 async function open(id, reload = false, initial = false) {
  if (saving || (hasChanges() && !window.confirm('当前有未保存内容，确定放弃修改并重新读取吗？'))) return;
  const ticket = ++generation;
  lock(true);
  notify(reload ? '正在刷新收件箱…' : '正在读取详情…', 'info');
  try {
   if (reload) await refresh();
   if (ticket !== generation) return;
   const record = id ? await read(id) : null;
   if (ticket !== generation) return;
   if (record) show(record);
   notify(reload && !initial ? '收件箱已刷新。' : '', 'info');
  } catch (error) {
   if (ticket === generation) notify(error.message);
   return;
  } finally {
   if (ticket === generation) lock(false);
  }
  if (id && !reload) {
   detail.focus({ preventScroll: true });
   detail.scrollIntoView({ block: 'start' });
  }
 }

 list.addEventListener('click', event => {
  const item = event.target.closest('[data-id]');
  if (item) void open(item.dataset.id);
 });
 refreshButton.addEventListener('click', () => void open(currentId, true));
 window.addEventListener('beforeunload', event => {
  if (saving || hasChanges()) { event.preventDefault(); event.returnValue = ''; }
 });
 void open(undefined, true, true);

 return async function save(operation) {
  if (detail.inert || !currentId) return;
  if (needsRefresh) {
   notify('上次已保存，请先刷新收件箱，核对最新内容后再操作。');
   return;
  }
  saving = true;
  lock(true);
  notify('正在保存，请稍候…', 'info');
  let result;
  try {
   result = await operation();
   needsRefresh = true;
   show(result.record ?? await read(currentId));
   await refresh();
   notify(result.message, 'success');
  } catch (error) {
   notify(result ? `${result.message} 刷新时出错，请重新读取核对。\n${error.message}` : error.message);
  } finally {
   saving = false;
   lock(false);
  }
 };
}
