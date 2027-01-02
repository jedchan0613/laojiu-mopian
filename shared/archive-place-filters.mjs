// 目录筛选的展示别名，不改变档案中的地点原文或地理层级。
// 只列明确同义的城市写法，避免用“去掉省市区县后缀”误合并不同地点。
const cityNames = [
  '北京', '天津', '上海', '重庆',
  '广州', '深圳', '珠海', '佛山', '肇庆', '汕头', '梅州',
  '大连', '秦皇岛', '哈尔滨', '厦门', '桂林', '长沙', '宜昌',
  '丽江', '昆明', '杭州', '南京', '苏州', '宁波', '连云港',
];
const cityAliases = new Map(cityNames.map(name => [`${name}市`, name]));
const placeFields = ['country', 'province', 'city', 'district', 'street_town', 'specific_place'];

// 纯场景词或泛指机位词（无专有地名前缀）保留在详情展示与全文检索中，但不升格为目录快捷“地点”筛选项。
const genericScenePlaces = new Set([
  '海滩', '海边', '沙滩', '海岸', '岸边', '江边', '河边', '湖边', '水边', '溪边',
  '山上', '山顶', '山脚', '山坡', '林间', '树林', '草地', '草坪', '田野', '郊外',
  '室内', '室外', '户外', '家里', '家中', '宅内', '屋内', '房间', '客厅', '卧室', '阳台', '天台', '楼顶', '院内', '院子', '庭院', '门口', '门前', '楼下', '走廊',
  '宿舍', '寝室', '教室', '操场', '校园', '学校', '礼堂', '图书馆', '食堂',
  '办公室', '会议室', '车间', '厂房', '工地', '商场', '商店', '市场', '餐厅', '饭店', '酒店', '旅馆', '照相馆', '影楼',
  '医院', '病房', '车站', '火车站', '汽车站', '码头', '港口', '机场', '广场', '公园', '花园', '街头', '街道', '路边', '街边', '桥上',
  '车上', '车内', '车厢', '客车车厢', '火车车厢', '船上', '甲板', '船舱', '机舱',
]);
const numberedCameraSpotPattern = /^(?:机位|点位|拍摄点|场景|位置|地点|镜头|画面)\s*#?\d+[号处]?$/u;

const isGenericSceneOrSpot = text => {
  if (genericScenePlaces.has(text) || numberedCameraSpotPattern.test(text)) return true;
  const numberedMatch = text.match(/^(.+?)\s*#?\d+[号栋楼层室处]?$/u);
  return Boolean(numberedMatch && genericScenePlaces.has(numberedMatch[1].trim()));
};

const placeText = value => typeof value === 'string' ? value.trim() : '';

/** 仅统一明确同义写法；历史地名、区县和其他未登记名称保留。 */
export const normalizeArchivePlace = value => {
  const text = placeText(value).normalize('NFKC').replace(/\s+/g, ' ');
  return cityAliases.get(text) ?? text;
};

/** 未知值、泛指场景/机位词、多地点清单和考证说明仍可检索，但不成为常规地点选项。 */
export const isBrowseableArchivePlace = value => {
  const text = normalizeArchivePlace(value);
  if (!text || text.length > 48) return false;
  if (/^(?:(?:地点)?(?:未知|不详|不明|未详|待核|待考|不确定|无法判断|无法确定)(?:地点)?|不适用|无|unknown(?: place| location)?|location unknown|not known|unidentified(?: place| location)?|undetermined|n\/a|none|[-—])$/i.test(text)) return false;
  if (isGenericSceneOrSpot(text)) return false;
  if (/[，,；;、。\r\n|]/.test(placeText(value))) return false;
  if (/待核|待考|未确认|未核实|无法确认|推定|可能|仅本|详见|见照片档案|原照片题字|历史题字|第\s*[一二三四五六七八九十\d]+\s*[图页]/.test(text)) return false;
  if (/https?:\/\/|^\d[\d\s.\-]*$/i.test(text)) return false;
  return true;
};

/**
 * 为目录生成地点选项与兼容旧链接的匹配值。
 * 原始字符串保留在 matchingValues，显示用 values 只包含可浏览的规范地点。
 * @param {Record<string, unknown> | null | undefined} core
 * @param {Record<string, unknown> | null | undefined} [localizedCore]
 * @returns {{ values: string[], labels: Record<string, string>, matchingValues: string[] }}
 */
export const createArchivePlaceFacets = (core, localizedCore = core) => {
  const values = new Set();
  const rawValues = new Set();
  const labels = new Map();
  for (const field of placeFields) {
    const raw = placeText(core?.[field]);
    if (!raw) continue;
    rawValues.add(raw);
    const value = normalizeArchivePlace(raw);
    if (!isBrowseableArchivePlace(raw)) continue;
    values.add(value);
    const translated = placeText(localizedCore?.[field]);
    const label = !translated || normalizeArchivePlace(translated) === value ? value : translated;
    if (!labels.has(value) || labels.get(value) === value) labels.set(value, label);
  }
  return {
    values: [...values],
    labels: Object.fromEntries(labels),
    matchingValues: [...new Set([...values, ...rawValues, ...[...rawValues].map(normalizeArchivePlace)])],
  };
};
