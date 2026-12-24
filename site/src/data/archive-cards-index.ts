import { createHash } from 'node:crypto';
import { localeDefinitions } from '../../../shared/locale-config.mjs';
import { discoverableArchiveItems } from './archive-discovery';
import { createArchiveRecordView } from './archive-view';
import { getResponsiveImage } from './responsive-images';
import type { Locale } from '../i18n/ui';

const filterDisplayTags = (tags: string[], placeDisplay: string, placeFilters: string[]) =>
	tags.filter((tag) => !placeFilters.includes(tag) && !placeDisplay.includes(tag));

const buildLocaleCardData = (locale: Locale) => {
	const slug = locale.toLowerCase();
	const entries = discoverableArchiveItems.map((item) => {
		const view = createArchiveRecordView(item, locale);
		const coverImage = view.images[0] ? getResponsiveImage(view.images[0]) : undefined;
		return [
			view.id,
			{
				description: view.description,
				date: view.dateDisplay,
				place: view.placeDisplay,
				tags: filterDisplayTags(view.tags, view.placeDisplay, view.placeFilters),
				image: coverImage ? { ...coverImage, alt: view.imageDescriptions[0] } : undefined,
			},
		] as const;
	});
	const json = JSON.stringify(Object.fromEntries(entries));
	const version = createHash('sha256').update(json).digest('hex').slice(0, 16);
	const id = `${slug}-${version}`;
	return {
		id,
		locale,
		slug,
		version,
		json,
		url: `/archive-cards/${id}.json`,
	};
};

export const archiveCardsByLocale = new Map(
	localeDefinitions.map((entry) => {
		const locale = entry.locale as Locale;
		return [locale, buildLocaleCardData(locale)] as const;
	}),
);

export const archiveCardsById = new Map(
	[...archiveCardsByLocale.values()].map((entry) => [entry.id, entry] as const),
);

export const archiveCardsUrlForLocale = (locale: Locale) =>
	archiveCardsByLocale.get(locale)?.url ?? archiveCardsByLocale.get('zh-CN')!.url;
