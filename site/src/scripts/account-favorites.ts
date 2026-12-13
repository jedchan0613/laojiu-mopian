import { clientText as ct, clientLocale, clientPath, clientError } from '../i18n/client';
// 我的收藏：读取自己的收藏编号，与公开档案摘要合并展示。
// 摘要来自公开数据；不在摘要里的编号（例如已经撤下）显示为「暂不可查看」，不展示任何缓存图片。

import { accountFetch, setStatus, showAccountLoadError, toggle } from './account-client';

interface PublicRecord {
	id: string;
	title: string;
	type_label: string;
	date_display: string;
	cover: string | null;
	href: string;
}

const loading = document.querySelector('#favorites-loading');
const unauthenticated = document.querySelector('#favorites-unauth');
const content = document.querySelector('#favorites-content');
const list = document.querySelector('#favorites-list');
const empty = document.querySelector('#favorites-empty');
const counter = document.querySelector('#favorites-count');
const status = document.querySelector('#favorites-status');

const renderCard = (itemId: string, record: PublicRecord | undefined, createdAt: string) => {
	const card = document.createElement('li');
	card.className = 'account-card';
	card.dataset.itemId = itemId;

	if (record?.cover) {
		const image = document.createElement('img');
		image.className = 'account-card-image';
		image.src = record.cover;
		image.alt = record.title ? ct("{0} 的封面", {"0": (record.title)}) : ct('档案封面');
		image.loading = 'lazy';
		image.decoding = 'async';
		const cover = document.createElement('a');
		cover.href = record.href;
		cover.className = 'account-card-cover';
		cover.tabIndex = -1;
		cover.append(image);
		card.append(cover);
	} else {
		const placeholder = document.createElement('span');
		placeholder.className = 'account-card-placeholder';
		placeholder.textContent = record ? ct('暂无封面') : ct('暂不可查看');
		card.append(placeholder);
	}

	const title = document.createElement('h3');
	if (record) {
		const link = document.createElement('a');
		link.href = record.href;
		link.textContent = record.title;
		title.append(link);
	} else {
		title.textContent = ct('暂不可查看');
	}
	card.append(title);

	const meta = document.createElement('p');
	meta.textContent = record
		? [record.type_label, record.date_display].filter(Boolean).join(' · ')
		: ct('这份档案当前不在公开列表中');
	card.append(meta);

	const hint = document.createElement('p');
	hint.className = 'account-hint';
	hint.textContent = ct("收藏于 {0}", {"0": (new Date(createdAt).toLocaleDateString(clientLocale()))});
	card.append(hint);

	const actions = document.createElement('div');
	actions.className = 'account-card-actions';
	const remove = document.createElement('button');
	remove.type = 'button';
	remove.textContent = ct('取消收藏');
	remove.addEventListener('click', async () => {
		remove.disabled = true;
		try {
			await accountFetch('/api/account/favorites', { method: 'POST', body: { item_id: itemId, action: 'remove' } });
			card.remove();
			const remaining = list ? list.children.length : 0;
			if (counter) counter.textContent = String(remaining);
			toggle(empty, remaining === 0);
			setStatus(status, ct('已取消收藏。'), 'ok');
		} catch (error) {
			remove.disabled = false;
			setStatus(status, error instanceof Error ? clientError(error.message) : ct('暂时无法取消收藏。'), 'error');
		}
	});
	actions.append(remove);
	card.append(actions);
	return card;
};

const load = async () => {
	try {
		const favorites = await accountFetch('/api/account/favorites');
		const items = (favorites.items ?? []) as Array<{ item_id: string; created_at: string }>;
		const index = new Map<string, PublicRecord>();
		if (items.length) {
			// 摘要加载失败时不能据此判定收藏已被撤下。
			const response = await fetch(clientPath('/records.json'), { signal: AbortSignal.timeout(15000) }).catch(() => null);
			const summary = response?.ok ? await response.json().catch(() => null) : null;
			if (!Array.isArray(summary?.records)) throw new Error(ct('暂时无法读取收藏。'));
			for (const record of summary.records) index.set(record.id, record);
		}
		toggle(loading, false);
		toggle(content, true);
		if (counter) counter.textContent = String(items.length);
		toggle(empty, items.length === 0);
		if (!items.length || !list) return;
		for (const item of items) list.append(renderCard(item.item_id, index.get(item.item_id), item.created_at));
	} catch (error) {
		toggle(loading, false);
		const errorStatus = (error as Error & { status?: number }).status;
		if (errorStatus === 401) {
			toggle(unauthenticated, true);
			return;
		}
		toggle(loading?.parentElement ?? null, false);
		showAccountLoadError(error instanceof Error ? error.message : ct('暂时无法读取收藏。'));
	}
};

void load();

export {};
