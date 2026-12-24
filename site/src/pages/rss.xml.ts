import type { APIRoute } from 'astro';
import { discoverableArchiveItems } from '../data/archive-discovery';
import { createArchiveRecordView } from '../data/archive-view';

const escapeXml = (value: string) =>
	value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');

const toRfc2822Date = (value: string | undefined) => {
	if (!value) return undefined;
	const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (!match) return undefined;
	const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
	return Number.isNaN(date.getTime()) ? undefined : date.toUTCString();
};

export const GET: APIRoute = ({ site }) => {
	const baseUrl = site?.href ?? 'https://laojiumopian.com/';
	const items = discoverableArchiveItems
		.map((item) => createArchiveRecordView(item, 'zh-CN'))
		.sort((left, right) => {
			const leftDate = left.item.core.created_date?.trim() || left.item.core.accession_date?.trim() || '';
			const rightDate = right.item.core.created_date?.trim() || right.item.core.accession_date?.trim() || '';
			const dateOrder = rightDate.localeCompare(leftDate);
			if (dateOrder !== 0) return dateOrder;
			const updatedOrder = (right.item.core.updated_date ?? '').localeCompare(left.item.core.updated_date ?? '');
			if (updatedOrder !== 0) return updatedOrder;
			return right.id.localeCompare(left.id, 'zh-CN', { numeric: true, sensitivity: 'base' });
		})
		.slice(0, 30);

	const rssItems = items
		.map((view) => {
			const link = new URL(`/archive/${view.id}/`, baseUrl).href;
			const pubDate = toRfc2822Date(view.item.core.created_date || view.item.core.accession_date || view.item.core.updated_date);
			const summaryParts = [
				`${view.typeLabel} · ${view.dateDisplay}`,
				view.placeDisplay ? `地点：${view.placeDisplay}` : '',
				view.description,
			].filter(Boolean);
			return [
				'    <item>',
				`      <title>${escapeXml(view.title)}</title>`,
				`      <link>${escapeXml(link)}</link>`,
				`      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
				`      <category>${escapeXml(view.typeLabel)}</category>`,
				pubDate ? `      <pubDate>${pubDate}</pubDate>` : '',
				`      <description>${escapeXml(summaryParts.join(' — '))}</description>`,
				'    </item>',
			]
				.filter(Boolean)
				.join('\n');
		})
		.join('\n');

	const feedUrl = new URL('/rss.xml', baseUrl).href;
	const xml = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
		'  <channel>',
		'    <title>老旧默片｜普通人的生活档案</title>',
		`    <link>${escapeXml(baseUrl)}</link>`,
		`    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
		'    <description>老旧默片——从一张照片、一封信和一件旧物开始，保存普通人的生活痕迹。</description>',
		'    <language>zh-CN</language>',
		rssItems,
		'  </channel>',
		'</rss>',
		'',
	].join('\n');

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/rss+xml; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
		},
	});
};
