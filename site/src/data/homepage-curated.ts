import curatedConfig from './homepage-curated.json';
import type { AlbumBrowseView } from './album-browse';
import type { createArchiveRecordView } from './archive-view';

type RecordView = ReturnType<typeof createArchiveRecordView>;

export const DEFAULT_DALIAN_HERO_ID = 'LJM-20261018-PHO-001';

export interface HomepageCuration {
	primaryItemId: string;
	primaryAlbum: AlbumBrowseView | undefined;
	primaryRecord: RecordView | undefined;
	isPrimaryConfigured: boolean;
	isDalianHero: boolean;
	selections: AlbumBrowseView[];
}

export function resolveHomepageCuration(
	albums: AlbumBrowseView[],
	records: RecordView[],
): HomepageCuration {
	const primaryItemId = curatedConfig.primaryItemId;
	const configuredPrimaryAlbum = albums.find((album) => album.memberIds.includes(primaryItemId));
	const configuredPrimaryRecord = records.find((record) => record.id === primaryItemId && record.images[0]);
	const primaryAlbum = configuredPrimaryAlbum ?? (!configuredPrimaryRecord ? albums.find((album) => album.coverPath) : undefined);
	const primaryRecord = configuredPrimaryRecord ?? records.find((record) => record.images[0]);
	const isPrimaryConfigured = Boolean(configuredPrimaryAlbum || (!primaryAlbum && primaryRecord?.id === primaryItemId));
	const isDalianHero = primaryItemId === DEFAULT_DALIAN_HERO_ID && isPrimaryConfigured;

	const remainingAlbums = albums.filter((album) => album.href !== primaryAlbum?.href && album.coverPath);
	const configuredSelections = curatedConfig.selectedItemIds.map((itemId, index) => {
		const matched = remainingAlbums.find((album) => album.memberIds.includes(itemId));
		if (matched) return matched;
		return index === 0
			? remainingAlbums.find((album) => !album.isCorrespondence)
			: remainingAlbums.find((album) => album.isCorrespondence);
	});
	const maxSelections = Math.max(1, curatedConfig.maxSelections ?? 3);
	const selections = [
		...new Map(
			[...configuredSelections, ...remainingAlbums]
				.filter((album): album is AlbumBrowseView => Boolean(album))
				.map((album) => [album.href, album]),
		).values(),
	].slice(0, maxSelections);

	return {
		primaryItemId,
		primaryAlbum,
		primaryRecord,
		isPrimaryConfigured,
		isDalianHero,
		selections,
	};
}
