import { archiveItems } from './archive';
import { isPublishedArchiveItem } from './archive-view';
import { manualsCatalog } from './manuals-catalog';

// 只按正式说明书目录的已发布来源关系分流，不靠名称猜测，也不更改永久编号和收藏身份。
const manualByArchiveId = new Map<string, string>();
for (const document of manualsCatalog.documents) {
  if (document.archive_id && document.available && !manualByArchiveId.has(document.archive_id)) {
    manualByArchiveId.set(document.archive_id, '/manuals/' + document.manual_key + '/');
  }
}
export const manualHrefForArchive = (id: string) => manualByArchiveId.get(id);
export const discoverableArchiveItems = archiveItems.filter(item =>
  isPublishedArchiveItem(item) && !manualByArchiveId.has(item.core.item_id));
