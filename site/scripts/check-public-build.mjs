import {localeDefinitions,pathForLocale} from '../../shared/locale-config.mjs';
import { access, readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontace } from 'fontace';
import {createHash} from 'node:crypto';
import { pointsInRanges, readCompleteFontCoverage } from './complete-font-coverage.mjs';
import { collectVisibleHan } from '../../shared/public-build-text.mjs';
import { checkLocalizedPageSeo } from './public-build-seo.mjs';
import { checkManualsPublicBuild } from './manuals-public-build.mjs';

const siteRoot = fileURLToPath(new URL('..', import.meta.url));
const distRoot = join(siteRoot, 'dist');
const homeSource = await readFile(join(siteRoot, 'src', 'pages', 'index.astro'), 'utf8');
const homeEditorialSource = await readFile(join(siteRoot, 'src', 'components', 'HomeEditorial.astro'), 'utf8');
const archiveIndexSource = await readFile(join(siteRoot, 'src', 'pages', 'archive', 'index.astro'), 'utf8');
const archiveDetailSource = await readFile(join(siteRoot, 'src', 'pages', 'archive', '[id].astro'), 'utf8');
const archiveLikesSource = await readFile(join(siteRoot, 'src', 'scripts', 'archive-likes.ts'), 'utf8');
const baseLayoutSource = await readFile(join(siteRoot, 'src', 'layouts', 'BaseLayout.astro'), 'utf8');
const issues = [];
const check = (condition, message) => {
	if (!condition) issues.push(message);
};

const exists = async (path) => {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
};

const listFiles = async (directory) => {
	const entries = await readdir(directory, { withFileTypes: true });
	const nested = await Promise.all(entries.map((entry) => {
		const fullPath = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
	}));
	return nested.flat();
};

const distFiles = await listFiles(distRoot);
check(!distFiles.some(file => file.includes('_冲突文件_')), '公开构建包含同步冲突副本，必须排除后重新构建。');
const htmlFiles = distFiles.filter((path) => path.endsWith('.html'));
const allHtmlEntries = await Promise.all(htmlFiles.map(async (path) => ({
	path,
	relativePath: relative(distRoot, path).split(sep).join('/'),
	html: await readFile(path, 'utf8'),
})));
// 旧号去向页是只读导航，不是另一件档案；仍单独检查其隐私/目标/索引约束。
const aliasPages=allHtmlEntries.filter(page=>page.html.includes('data-archive-merge-alias='));
const htmlEntries=allHtmlEntries.filter(page=>!page.html.includes('data-archive-merge-alias='));
for(const page of aliasPages){
 const data=page.html.match(/id="merge-link-data">([\s\S]*?)<\/script>/)?.[1];
 let value;try{value=JSON.parse(data);}catch{check(false,page.relativePath+' 合并去向数据格式无效。');continue;}
 check(page.html.includes('name="robots" content="noindex, follow"'),page.relativePath+' 旧号不能进入搜索索引。');
 check(!/data-archive-id=|data-record-citation|data-archive-like|"@type":"CreativeWork"/.test(page.html),page.relativePath+' 旧号不得冒作独立档案。');
 check(htmlEntries.some(row=>'/'+row.relativePath.replace(/index\.html$/,'')===value.target),page.relativePath+' 合并目标必须仍公开。');
 check(Object.keys(value).sort().join(',')==='images,records,sourceId,target',page.relativePath+' 合并去向含多余私密字段。');
}

// 缺页会复用于任意不存在网址，不能把构建时的/404/当成标准页面或翻译对应页。
for (const { prefix, locale } of localeDefinitions) {
	const filename = prefix ? `${prefix}/404/index.html` : '404.html';
	const page = htmlEntries.find(entry => entry.relativePath === filename);
	check(Boolean(page), `缺少${locale}错误页面：${filename}。`);
	if (!page) continue;
	check(/<meta\b[^>]*name="robots"[^>]*content="noindex, follow"/.test(page.html), `${filename}必须禁止搜索收录。`);
	check(!/<link\b[^>]*rel="(?:canonical|alternate)"|<meta\b[^>]*property="og:url"/.test(page.html), `${filename}不应输出标准地址或错误的语言自引用。`);
	for (const target of localeDefinitions) {
		const home = pathForLocale('/', target.locale);
		check(page.html.includes(`data-language-target="${home}"`), `${filename}的${target.locale}语言入口必须返回对应首页。`);
	}
}

// 公共页面正文统一使用本地宋体。直接读取字体文件的真实字形范围，避免
// 子集缺字时浏览器悄悄回退到另一种宋体，造成同一标题内粗细不一致。
const brandFontFiles = [
	'noto-serif-sc-base.woff2',
	'noto-serif-sc-extended.woff2',
	'noto-serif-sc-public-supplement.woff2',
	'noto-serif-sc-brand-supplement.woff',
];
const brandFontRanges = (await Promise.all(brandFontFiles.map(async (fileName) => {
	const fontBuffer = await readFile(join(siteRoot, 'src', 'assets', 'fonts', fileName));
	return fontace(fontBuffer).unicodeRangeArray.map((range) => {
		const [start, end = start] = range.slice(2).split('-').map((value) => Number.parseInt(value, 16));
		return [start, end];
	});
}))).flat();
const brandFontPoints = await readCompleteFontCoverage(
	join(siteRoot, 'src', 'assets', 'fonts', 'complete'),
	pointsInRanges(brandFontRanges),
	check,
);
const zhCnSerifStyles = await readFile(join(siteRoot, 'src', 'assets', 'fonts', 'zh-cn-serif.css'), 'utf8');
check(
	baseLayoutSource.includes("zh-cn-serif.css?url") &&
		zhCnSerifStyles.includes("./complete/complete.css") &&
		zhCnSerifStyles.includes("./brand-subsets.css"),
	'完整字库没有接入公开页面。',
);
const brandFontHasGlyph = (character) => brandFontPoints.has(character.codePointAt(0));
// 部署使用服务器正式档案，不应因本地样例较少而缩减既有字库覆盖。
const originalBrandFont = fontace(await readFile(join(siteRoot, 'src', 'assets', 'fonts', 'noto-serif-sc-brand.woff2')));
const originalGlyphsPreserved = originalBrandFont.unicodeRangeArray.every((range) => {
	const [start, end = start] = range.slice(2).split('-').map((value) => Number.parseInt(value, 16));
	for (let point = start; point <= end; point += 1) {
		if (!brandFontHasGlyph(String.fromCodePoint(point))) return false;
	}
	return true;
});
check(originalGlyphsPreserved, '拆分字体遗漏原字库字形，可能导致服务器既有公开档案缺字。');
const requiredBrandCharacters = new Set([
	// 来自已发布页面截图；即使本地样例数据暂未同步，也必须防止再次回退。
	...'搞玩都困难暗室',
	// 2026-10-11：服务器草稿发布曾因这四字缺失而回滚，字体更新不能再次遗漏。
	...'杯闹胸桌',
	// 完整字库保留常用繁体和基本区生僻字，新增内容不再逐字补字体。
	...'繁體龘',
	// 服务器正式公开原文的缺字回归；不能只验证本地六件样例。
	...'啊哎唉矮傲爸吧佰半伴饱抱倍辈奔俾舶踩惭婵畅吵趁乘吃迟抽匆粗答诞蛋挡弟睇掂颠惦叮懂唞豆毒盾耳帆凡犯饭芳飞奋逢父妇负赶糕咯哥耕顾怪孩害咁憾豪恨厚乎诲慧伙棘几季嫁健奖骄叫颈竟敬举倔嘅颗苦愧啦篮懒牢唠涝叻励俩谅聆履虑乱啰妈吗嘛慢忙矛锚冇妹闷猛眠乜咩母耐男恼脑呢嗯溺廿嬲努哦怕盼抛跑陪碰疲辟贫企气弃歉倾球屈佢却扰森啥衫捎婶甚食叔蔬瞬虽岁碎嗦琐她踏坦讨厅痛偷透忘委胃喂慰吻揾握屋唔午吸媳暇卸兄眼药爷嘢遗椅饮勇忧又娱渔愉愚院责掌啫争侄衷嘱抓仔租阻尊琢坐做咗㗎',
]);
for (const { html } of htmlEntries) collectVisibleHan(html, requiredBrandCharacters);
const missingBrandCharacters = [...requiredBrandCharacters]
	.filter((character) => !brandFontHasGlyph(character))
	.sort((left, right) => left.localeCompare(right, 'zh-CN'));
check(
	missingBrandCharacters.length === 0,
	`完整宋体仍未收录公开页面用字：${missingBrandCharacters.join('、')}。这些罕见字需另行处理。`,
);
check(
	baseLayoutSource.includes("noto-serif-sc-brand-supplement.woff") &&
		baseLayoutSource.includes('U+56F0, U+5BA4, U+641E, U+6697, U+73A9'),
	'补充字库没有正确接入公开页面。',
);
const brandSubsetStyles = await readFile(join(siteRoot, 'src', 'assets', 'fonts', 'brand-subsets.css'), 'utf8');
check(brandSubsetStyles.includes('noto-serif-sc-public-supplement.woff2') && brandSubsetStyles.includes('U+35CE'), '服务器公开原文补充字库没有接入字体样式。');
const completeFontManifest = JSON.parse(await readFile(join(siteRoot, 'src', 'assets', 'fonts', 'complete', 'manifest.json'), 'utf8'));
const emittedCompleteFonts = distFiles.filter((file) => /noto-serif-sc-full-[\da-f]+\.[^/\\]+\.woff2$/.test(file));
check(emittedCompleteFonts.length === completeFontManifest.shards.length, '完整字体分片必须全部独立输出，不能内嵌到全站样式中。');
const builtStyles = (await Promise.all(distFiles.filter((file) => file.endsWith('.css')).map((file) => readFile(file, 'utf8')))).join('\n');
check(!builtStyles.includes('data:font/woff2') && !builtStyles.includes('fonts.googleapis.com') && !builtStyles.includes('fonts.gstatic.com'), '公开字体必须本地按需加载，不得内嵌完整分片或请求外部字体服务。');
const scriptEntries = await Promise.all(
	distFiles.filter((path) => path.endsWith('.js')).map(async (path) => ({
		publicPath: `/${relative(distRoot, path).split(sep).join('/')}`,
		contents: await readFile(path, 'utf8'),
	})),
);
const scriptsByPublicPath = new Map(scriptEntries.map((entry) => [entry.publicPath, entry.contents]));
const normalizePublicPath = (value, basePath = '/') =>
	new URL(value, `https://public-build.invalid${basePath}`).pathname;
const scriptTreeIncludes = (scriptPath, marker, visited = new Set()) => {
	const normalizedPath = normalizePublicPath(scriptPath);
	if (visited.has(normalizedPath)) return false;
	visited.add(normalizedPath);
	const contents = scriptsByPublicPath.get(normalizedPath);
	if (!contents) return false;
	if (contents.includes(marker)) return true;
	const basePath = normalizedPath.slice(0, normalizedPath.lastIndexOf('/') + 1);
	const importPaths = [
		// 打包器会将具名导入压缩为 import{a as b}from"./module.js"。
		...[...contents.matchAll(/\bimport\s*(?:[^"'();]*?\bfrom\s*)?["']([^"']+)["']/g)].map((match) => match[1]),
		...[...contents.matchAll(/\bimport\s*\(\s*[`"']([^`"']+)[`"']/g)].map((match) => match[1]),
	];
	return importPaths.some((importPath) => scriptTreeIncludes(normalizePublicPath(importPath, basePath), marker, visited));
};
const pageLoadsScriptMarker = (page, marker) => {
	if (page.html.includes(marker)) return true;
	const scriptSources = [...page.html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"[^>]*>/g)]
		.map((match) => match[1]);
	return scriptSources.some((source) => scriptTreeIncludes(source, marker));
};
const pageDirectlyLoadsScriptMarker = (page, marker) => {
  const scriptSources = [...page.html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"[^>]*>/g)]
    .map((match) => normalizePublicPath(match[1]));
  return scriptSources.some((source) => scriptsByPublicPath.get(source)?.includes(marker));
};
// 读取页面内嵌的「随手翻一件」随机档案编号索引。
const extractRandomIndexIds = (html) => {
  const match = html.match(/id="random-record-index"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
  } catch {
    return [];
  }
};
const home = htmlEntries.find((entry) => entry.relativePath === 'index.html');
const archiveIndex = htmlEntries.find((entry) => entry.relativePath === 'archive/index.html');
const notFoundPage = htmlEntries.find((entry) => entry.relativePath === '404.html');
const correctionsPage = htmlEntries.find((entry) => entry.relativePath === 'corrections/index.html');
const detailPages = htmlEntries.filter((entry) => /^archive\/[^/]+\/index\.html$/.test(entry.relativePath));
const englishHome = htmlEntries.find((entry) => entry.relativePath === 'en/index.html');
const englishArchiveIndex = htmlEntries.find((entry) => entry.relativePath === 'en/archive/index.html');
const englishDetailPages = htmlEntries.filter((entry) => /^en\/archive\/[^/]+\/index\.html$/.test(entry.relativePath));
const retiredBackgroundMusicPublicPaths = [
	'/audio/lullaby-summer-cicadas.ogg',
	'/audio/last-reunion.mp3',
];

check(Boolean(home), '缺少公开首页。');
check(Boolean(archiveIndex), '缺少档案列表页。');
check(Boolean(notFoundPage), '缺少友好的 404 页面。');
check(Boolean(correctionsPage), '缺少纠错与撤下说明页。');
check(detailPages.length > 0, '没有生成任何公开档案详情页。');
check(Boolean(englishHome), '缺少英语首页。');
check(Boolean(englishArchiveIndex), '缺少英语档案列表。');
check(englishDetailPages.length === detailPages.length, '中英文公开档案详情页数量不一致。');
const chineseRecordIds = new Set(detailPages.map((page) => page.relativePath.split('/')[1]));
const builtPagePaths = new Set(htmlEntries.map((page) => page.relativePath));
const manualBridges = new Map();
const bridgeTag = /<a\b(?=[^>]*\bdata-manual-destination(?:\s|=|>))[^>]*\bhref="(\/manuals\/[a-z0-9-]+\/)"[^>]*>/;
for (const page of detailPages) {
 const match = page.html.match(bridgeTag);
 if (!match) continue;
 const id = page.relativePath.split('/')[1];
 manualBridges.set(id, match[1]);
 check(builtPagePaths.has(match[1].slice(1) + 'index.html'), id + ' 缺少迁入后的说明书详情。');
}
const discoveryIds = new Set([...chineseRecordIds].filter(id => !manualBridges.has(id)));
const isDiscoverySet = ids => ids.length === discoveryIds.size && new Set(ids).size === ids.length && ids.every(id => discoveryIds.has(id));
for (const definition of localeDefinitions) {
 const prefix = definition.prefix ? definition.prefix + '/' : '';
 for (const [id, href] of manualBridges) {
  const legacy = htmlEntries.find(page=>page.relativePath===prefix+'archive/'+id+'/index.html');
  check(legacy?.html.match(bridgeTag)?.[1]===href && /name="robots"[^>]*content="noindex,follow"/.test(legacy.html), id+' 缺少同一说明书入口或旧链接去索引标记。');
 }
}
if (archiveIndex) {
 const match = archiveIndex.html.match(/id="archive-search-index"[^>]*>([^<]+)<\/script>/);
 const file = match && JSON.parse(match[1]).url;
 check(typeof file === 'string' && /^\/archive-search\/[0-9a-f]+\.json$/.test(file), '缺少有效的档案搜索索引。');
 if (typeof file === 'string' && /^\/archive-search\/[0-9a-f]+\.json$/.test(file)) {
  const records = JSON.parse(await readFile(join(distRoot, file.slice(1)), 'utf8'));
  check(isDiscoverySet(records.map(row=>row.id)), '档案搜索索引与普通目录集合不一致。');
 }
}
for (const page of englishDetailPages) {
	const itemId = page.relativePath.split('/')[2];
	check(chineseRecordIds.has(itemId), `${page.relativePath} 没有对应中文档案，可能改变了档案身份。`);
	check(page.html.includes('data-record-citation') && page.html.includes('data-record-usage'), `${page.relativePath} 缺少引用或权利政策。`);
	check(page.html.includes('"@type":"CreativeWork"'), `${page.relativePath} 缺少结构化档案信息。`);
	const likes = [...page.html.matchAll(/data-archive-like[^>]*data-item-id="([^"]+)"/g)].map((match) => match[1]);
	check(likes.length === 1 && likes[0] === itemId, `${page.relativePath} 的点赞身份与中文不一致。`);
	check(pageLoadsScriptMarker(page, '/api/likes?items='), `${page.relativePath} 缺少点赞计数程序。`);
	const usageSection = page.html.match(/<section\s+class="record-usage"[\s\S]*?<\/section>/)?.[0] ?? '';
	check(usageSection.includes('data-download-available="true"') === usageSection.includes('data-download-publication-copy'), `${page.relativePath} 的下载入口与权利策略不一致。`);
	check(!/<section[^>]*class="record-section"[^>]*>\s*<\/section>/s.test(page.html), `${page.relativePath} 出现空内容区块。`);
}
if (englishHome) check(isDiscoverySet(extractRandomIndexIds(englishHome.html)), '英语首页随机索引改变了档案集合。');
if (englishArchiveIndex) {
	const ids = [...englishArchiveIndex.html.matchAll(/data-archive-id="([^"]+)"/g)].map((match) => match[1]);
	check(isDiscoverySet(ids), '英语档案列表与中文公开集合不一致。');
	check(englishArchiveIndex.html.includes('id="archive-search-index"'), '英语档案列表缺少搜索索引。');
}
// 每个语言版本共用同一资料、图片与权限身份；缺译文页按语言独立禁止收录。
for(const definition of localeDefinitions.filter(entry=>entry.prefix)){
 const prefix=definition.prefix+'/',translatedHome=htmlEntries.find(entry=>entry.relativePath===prefix+'index.html'),translatedIndex=htmlEntries.find(entry=>entry.relativePath===prefix+'archive/index.html');
 const translatedDetails=htmlEntries.filter(entry=>entry.relativePath.startsWith(prefix+'archive/')&&/^LJM-[^/]+\/index\.html$/.test(entry.relativePath.slice((prefix+'archive/').length)));
 check(Boolean(translatedHome)&&Boolean(translatedIndex),definition.locale+' 缺少首页或目录');
 check(translatedDetails.length===detailPages.length,definition.locale+' 档案详情数量不一致');
 for(const page of translatedDetails){
  const id=page.relativePath.split('/')[2];check(chineseRecordIds.has(id),page.relativePath+' 资料身份不一致');
  check(page.html.includes('lang="'+definition.locale+'"'),page.relativePath+' 页面语言不正确');
  check(page.html.includes('data-record-citation')&&page.html.includes('data-record-usage'),page.relativePath+' 缺少引用或使用说明');
 }
 const accounts=htmlEntries.filter(entry=>entry.relativePath===prefix+'login/index.html'||entry.relativePath.startsWith(prefix+'me/'));
 check(accounts.length===htmlEntries.filter(entry=>entry.relativePath==='login/index.html'||entry.relativePath.startsWith('me/')).length,definition.locale+' 账户页不完整');
 for(const page of accounts)check(page.html.includes('name="robots"')&&page.html.includes('noindex'),page.relativePath+' 账户页未禁止收录');
 if(translatedHome)check(isDiscoverySet(extractRandomIndexIds(translatedHome.html)),definition.locale+' 随机档案集合不一致');
}
check(homeSource.includes('HomeEditorial'), '首页没有接入已选定的暖白编辑式版式。');
check(
	archiveIndexSource.includes("fetchpriority={originalIndex === 0 ? 'high' : undefined}"),
	'档案列表首张封面缺少高优先级加载设置。',
);
check(archiveLikesSource.includes("window.addEventListener('load'"), '点赞计数应在页面主要资源完成后再读取。');
check(!archiveLikesSource.includes('likePreloadItems'), '首页不应提前读取尚未显示的轮播档案点赞计数。');
check(archiveLikesSource.includes('archive-likes-updated'), '点赞计数更新缺少页面通知事件，列表页无法按最多点赞排序。');
check(archiveLikesSource.includes('data-archive-id'), '点赞计数应同时读取列表中的档案编号，供最多点赞排序使用。');
check(archiveDetailSource.includes("item.core.object_type === 'LET'"), '详情页缺少信件类型专属判断。');
for (const marker of ['data-letter-reader', '文字阅读', '原件对照', '只看原件', '原件图片是最终核对依据']) {
  check(archiveDetailSource.includes(marker), `信件阅读模板缺少必要内容：${marker}。`);
}
check(archiveDetailSource.includes('data-letter-size-select'), '信件阅读缺少字号调节控件。');
check(archiveDetailSource.includes('record-view-data'), '详情页缺少浏览足迹记录数据。');
for (const page of htmlEntries.filter(entry => /^(?:[^/]+\/)?archive\/LJM-[^/]+\/index\.html$/.test(entry.relativePath))) {
  check(/<body\b[^>]*\barchive-editorial\b/.test(page.html), `${page.relativePath} 的详情页未使用暖白版式。`);
  if (!page.html.includes('data-letter-reader=')) continue;
  const hasText = page.html.includes('data-letter-text ');
  const images = Number(page.html.match(/data-record-image-count="(\d+)"/)?.[1] ?? 0);
  const pages = [...page.html.matchAll(/\bdata-letter-page="(\d+)"/g)].map(match => Number(match[1]));
  check(!pages.length || (pages.length === images && pages.every((number, index) => number === index + 1)),
    `${page.relativePath} 的释文页码与公开影像顺序不符。`);
  const picker = page.html.match(/<select\b[^>]*\bdata-letter-position\b[^>]*>([\s\S]*?)<\/select>/);
  const selectablePages = [...(picker?.[1] ?? '').matchAll(/<option\b[^>]*\bvalue="(\d+)"/g)].map(match => Number(match[1]));
  const originalLinks = [...page.html.matchAll(/\bdata-letter-original-page="(\d+)"/g)].map(match => Number(match[1]));
  check(Boolean(picker) === Boolean(pages.length) && selectablePages.join(',') === pages.join(',')
    && originalLinks.join(',') === pages.join(',') && page.html.includes('data-letter-read-page') === Boolean(pages.length),
    `${page.relativePath} 的信页选择或图文互跳与已核实的逐页释文不符。`);
  check(page.html.includes('data-letter-mode-select="compare"') === Boolean(hasText && images),
    `${page.relativePath} 的图文对照入口与公开内容不一致。`);
}

if (notFoundPage) {
  check(notFoundPage.html.includes('这页目前找不到'), '404 页面缺少清晰的不可访问说明。');
  check(notFoundPage.html.includes('href="/archive/"'), '404 页面缺少返回档案列表的入口。');
  check(notFoundPage.html.includes('href="/corrections/"'), '404 页面缺少纠错与撤下说明入口。');
  check(notFoundPage.html.includes('id="not-found-search-input"'), '404 页面缺少关键词搜索框。');
  check(notFoundPage.html.includes('action="/archive/"'), '404 页面搜索框没有指向档案列表页。');
  check(notFoundPage.html.includes('data-random-record-button'), '404 页面缺少「随手翻一件」随机浏览入口。');
  check(
    isDiscoverySet(extractRandomIndexIds(notFoundPage.html)),
    '404 页随机浏览索引与公开详情页数量不一致。',
  );
}

if (correctionsPage) {
	check(correctionsPage.html.includes('id="correction-request-template"'), '纠错页缺少可复制的申请模板。');
	check(!correctionsPage.html.includes('id="correction-online-form"'), '纠错说明页不应增加独立在线表单；统一使用全站联系挂件。');
	const configuredContactEmail = process.env.PUBLIC_CONTACT_EMAIL?.trim() ?? '';
	const validContactEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredContactEmail);
	check(
		correctionsPage.html.includes('mailto:') === validContactEmail,
		'纠错页邮件入口与 PUBLIC_CONTACT_EMAIL 配置状态不一致。',
	);
}

// 六语言共用暖白版式。检查实际生成的阅读入口、公开图片与分类，
// 不再把上一版的分类轮播、圆点数量或某条CSS写法当作发布条件。
if (archiveIndex) {
	const availableCategories = new Set([...archiveIndex.html.matchAll(/data-archive-category="([^"]+)"/g)].map((match) => match[1]));
	const expectedCategories = ['photos', 'postcards', 'letters', 'credentials', 'cards', 'notes', 'other'].filter((category) => availableCategories.has(category));
	const builtPaths = new Set(htmlEntries.map((entry) => `/${entry.relativePath.replace(/index\.html$/, '')}`));
	const publicAssetPaths = new Set(distFiles.map((file) => `/${relative(distRoot, file).split(sep).join('/')}`));
	const decodeAttribute = (value = '') => value.replace(/&(quot|amp|lt|gt|apos|#39);/g, (_, key) => ({ quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", '#39': "'" })[key]);
	const readAttribute = (tag, name) => decodeAttribute(tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]);
	const combinedHomeSource = homeSource + homeEditorialSource;
	check(combinedHomeSource.includes('data-view-history-clear'), '首页浏览足迹缺少清空入口。');
	check(homeSource.includes("item.className = 'view-history-item'"), '首页浏览足迹缺少受控列表项样式标记。');
	check(combinedHomeSource.includes(':global(.view-history-image img)'), '首页浏览足迹的动态图片没有进入尺寸约束。');
	for (const definition of localeDefinitions) {
		const relativeHome = definition.prefix ? `${definition.prefix}/index.html` : 'index.html';
		const localeHome = htmlEntries.find((page) => page.relativePath === relativeHome);
		if (!localeHome) continue;
		const markup = localeHome.html;
		check(markup.includes('data-home-editorial="warm"'), `${relativeHome} 没有使用已选定的暖白首页。`);
		check((markup.match(/<h1\b/g) ?? []).length === 1, `${relativeHome} 应有一个明确的主阅读标题。`);
		const featuredSections = [...markup.matchAll(/<section\b[^>]*\bdata-home-featured-(?:album|record)="[^"]+"[^>]*>[\s\S]*?<\/section>/g)].map((match) => match[0]);
		check(featuredSections.length === 1, `${relativeHome} 应有且仅有一个主推阅读区。`);
		const featured = featuredSections[0] ?? '';
		const featuredTag = featured.slice(0, featured.indexOf('>') + 1);
		const albumHref = readAttribute(featuredTag, 'data-home-featured-album');
		const recordId = readAttribute(featuredTag, 'data-home-featured-record');
		const target = albumHref ? pathForLocale(albumHref, definition.locale) : recordId ? pathForLocale(`/archive/${recordId}/`, definition.locale) : '';
		check(Boolean(target) && builtPaths.has(target), `${relativeHome} 的首屏阅读入口没有对应公开页面。`);
		check(!albumHref || !recordId, `${relativeHome} 的主推区混用了相册与单件身份。`);
		const primaryLinks = [...featured.matchAll(/<a\b[^>]*\bdata-home-primary-link(?:="[^"]*")?[^>]*>/g)].map((match) => match[0]);
		check(primaryLinks.length === 1 && readAttribute(primaryLinks[0] ?? '', 'href') === target, `${relativeHome} 的主要阅读链接与主推对象不一致。`);
		const actions = featured.match(/<div\b[^>]*class="feature-actions"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
		const directoryLinks = [...actions.matchAll(/<a\b[^>]*\bdata-home-directory-link\b[^>]*>/g)];
		check(actions.includes('data-home-primary-link') && directoryLinks.length === 1
			&& readAttribute(directoryLinks[0]?.[0] ?? '', 'href') === pathForLocale('/archive/', definition.locale),
			`${relativeHome} 的主推题签应可直接打开当前语言的档案目录。`);
		const featuredFigure = featured.match(/<figure\b[^>]*>[\s\S]*?<\/figure>/)?.[0] ?? '';
		check(featuredFigure.includes('<img'), `${relativeHome} 的首屏缺少公开原件图。`);
		const photoLink = featuredFigure.match(/<a\b[^>]*>/)?.[0] ?? '';
		check(readAttribute(photoLink, 'href') === target, `${relativeHome} 的首屏图片与阅读入口指向不同对象。`);
		const headingLink = featured.match(/<h1\b[^>]*>[\s\S]*?<a\b[^>]*>/)?.[0] ?? '';
		check(readAttribute(headingLink, 'href') === target, `${relativeHome} 的首屏标题缺少对应阅读链接。`);
		const cards = [...markup.matchAll(/<a\b[^>]*\bdata-home-album-card="[^"]+"[^>]*>/g)].map((match) => match[0]);
		const cardHrefs = cards.map((card) => readAttribute(card, 'data-home-album-card'));
		check(cards.length <= 3 && new Set(cardHrefs).size === cards.length, `${relativeHome} 的精选相册应至多三组且不得重复。`);
		check(!cardHrefs.includes(albumHref), `${relativeHome} 的精选区重复展示首屏专题。`);
		for (const card of cards) {
			const href = pathForLocale(readAttribute(card, 'data-home-album-card'), definition.locale);
			check(readAttribute(card, 'href') === href && builtPaths.has(href), `${relativeHome} 的精选卡没有对应语言的公开相册。`);
		}
		const albumsPosition = markup.indexOf('id="home-albums-heading"');
		const categories = markup.match(/<nav\b[^>]*\bdata-home-category-nav(?:="[^"]*")?[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
		check(albumsPosition >= 0, `${relativeHome} 缺少相册与专题区。`);
		check(Boolean(categories) && markup.indexOf(categories) > albumsPosition, `${relativeHome} 的馆藏入口应在选读区之后。`);
		const categoryLinks = [...categories.matchAll(/<a\b[^>]*>/g)].map((match) => readAttribute(match[0], 'href'));
		const actualCategories = categoryLinks.map((href) => new URL(href, 'https://public-build.invalid').searchParams.get('category')).filter(Boolean);
		check(JSON.stringify(actualCategories) === JSON.stringify(expectedCategories), `${relativeHome} 的馆藏分类遗漏、重复或顺序有误。`);
		for (const href of categoryLinks) {
			const url = new URL(href, 'https://public-build.invalid');
			check(url.pathname === pathForLocale('/archive/', definition.locale), `${relativeHome} 的馆藏分类没有进入对应语言目录。`);
		}
		for (const imageTag of markup.match(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/g) ?? []) {
			const source = readAttribute(imageTag, 'src');
			// 页尾社交二维码另有固定公开路径；藏品图必须来自发布副本目录。
			if (source.startsWith('/social/')) continue;
			check(/^\/archive(?:-responsive)?\//.test(source) && publicAssetPaths.has(source), `${relativeHome} 引用了缺失或非公开目录的藏品图：${source}。`);
		}
		check(!markup.includes('data-archive-like') && !pageLoadsScriptMarker(localeHome, '/api/likes?items='), `${relativeHome} 不应在阅读入口预先加载点赞。`);
		check(markup.includes('data-random-record-button'), `${relativeHome} 缺少随手翻一件入口。`);
		check(markup.includes('data-view-history') && markup.includes('data-view-history-clear'), `${relativeHome} 缺少浏览足迹或清空入口。`);
		const randomIds = extractRandomIndexIds(markup);
		check(isDiscoverySet(randomIds), `${relativeHome} 随机浏览索引与公开档案集合不一致。`);
	}
}

if (archiveIndex) {
	const archiveIds = [...archiveIndex.html.matchAll(/data-archive-id="([^"]+)"/g)].map((match) => match[1]);
	const albumMembers = new Map();
	const albumsWithNonLetters = new Set();
	for (const match of archiveIndex.html.matchAll(/<li\b[^>]*data-archive-id="([^"]+)"[^>]*>/g)) {
		const albumKey = match[0].match(/data-archive-album-key="([^"]+)"/)?.[1];
		if (!albumKey) continue;
		albumMembers.set(albumKey, (albumMembers.get(albumKey) ?? 0) + 1);
		if (!match[0].includes('data-archive-category="letters"')) albumsWithNonLetters.add(albumKey);
		check(/\shidden(?:\s|=|>)/.test(match[0]), `入册档案 ${match[1]} 在默认目录中没有收拢。`);
	}
	const albumKeys = [];
	for (const match of archiveIndex.html.matchAll(/<li\b[^>]*data-archive-album-card="([^"]+)"[^>]*>/g)) {
		albumKeys.push(match[1]);
		const declaredCount = Number(match[0].match(/data-album-record-count="(\d+)"/)?.[1]);
		check(declaredCount === albumMembers.get(match[1]), `相册 ${match[1]} 的公开总件数没有包含全部真实成员。`);
		const card = archiveIndex.html.slice(match.index, archiveIndex.html.indexOf('</a>', match.index));
		const letterUnit = match[0].includes('data-album-unit="letters"');
		const total = `共 ${declaredCount} ${letterUnit ? '封' : '件档案'}`;
		const countRows = [...card.matchAll(/<p\b[^>]*class="album-browse-count"[^>]*>([\s\S]*?)<\/p>/g)];
		check(!letterUnit || !albumsWithNonLetters.has(match[1]), `相册 ${match[1]} 含有其他类型档案，不能以信件计数。`);
		check(countRows.length === 1 && countRows[0][1].includes(total) && /<span\b[^>]*data-album-matches[^>]*\bhidden\b/.test(countRows[0][1]),
			`相册 ${match[1]} 的初始目录卡需要单一的真实总数，筛选提示应在筛选后才出现。`);
	}
	check(new Set(albumKeys).size === albumKeys.length, '档案目录重复展示同一个相册入口。');
	check(albumKeys.length === albumMembers.size, '相册入口与入册档案的归属不一致。');
	for (const mode of ['grouped', 'albums', 'items']) check(archiveIndex.html.includes(`data-archive-view="${mode}"`), `档案目录缺少 ${mode} 浏览方式。`);
	check(home?.html.includes('id="home-albums-heading"'), '首页缺少清楚的按相册浏览入口。');
	// 首页选读按相册去重；目录仍需包含每一件已公开档案。
	const likeIds = [...archiveIndex.html.matchAll(/data-archive-like[^>]*data-item-id="([^"]+)"/g)].map((match) => match[1]);
	check(isDiscoverySet(archiveIds), '档案列表与普通档案集合不一致。');
	check(likeIds.length === 0, '档案列表不应再显示点赞入口。');
	check(pageLoadsScriptMarker(archiveIndex, '/api/likes?items='), '档案列表缺少点赞计数程序。');
	check(archiveIndex.html.includes('id="archive-sort"'), '档案列表缺少排序控件。');
	check(!archiveIndex.html.includes('ARCHIVE INDEX'), '档案列表重新出现已移除的英文装饰标题。');
	check(!archiveIndex.html.includes('data-topic-link='), '档案列表在暂不设置专题时仍输出专题入口。');
	check(archiveIndex.html.includes('id="archive-search-suggestions"'), '档案列表缺少相关标签提示区域。');
	check(archiveIndex.html.includes('data-search-highlight'), '档案列表缺少关键词高亮目标。');
	check(archiveIndex.html.includes('id="archive-search-index"'), '档案列表缺少构建时生成的搜索索引数据。');
	try {
	 const config=JSON.parse(archiveIndex.html.match(/<script\b[^>]*id="archive-search-index"[^>]*>([\s\S]*?)<\/script>/)?.[1]??'null');
	 check(/^\/archive-search\/[a-f0-9]{24}\.json$/.test(config?.url),'检索文件网址不符合版本规则。');
	 const raw=await readFile(join(distRoot,config.url),'utf8'),entries=JSON.parse(raw);
	 check(config.url===`/archive-search/${createHash('sha256').update(raw).digest('hex').slice(0,24)}.json`,'检索文件版本与内容不一致。');
	 check(JSON.stringify(entries.map(entry=>entry.id).sort())===JSON.stringify([...archiveIds].sort()),'检索文件与公开编号集合不一致。');
	 for(const entry of entries)check(Object.keys(entry.fields??{}).sort().join(',')==='dateDisplay,description,identifiers,place,tags,title,transcription,typeLabel','检索文件丢失字段或包含额外字段。');
	 for(const definition of localeDefinitions){const prefix=definition.prefix;const page=htmlEntries.find(entry=>entry.relativePath===`${prefix?prefix+'/':''}archive/index.html`);if(page)check(page.html.includes(config.url),`${definition.locale} 检索文件未共用同一版本。`);}
	} catch(error){check(false,`检索静态文件校验失败：${error.message}`);}
	check(archiveIndex.html.includes('data-match-reason'), '档案列表缺少关键词匹配位置提示。');
	check(!archiveIndex.html.includes('data-search-text'), '档案列表重新使用扁平搜索文本而不是分字段搜索索引。');
	check(archiveIndex.html.includes('id="archive-pagination"'), '档案列表缺少条件式分页控件。');
	check(archiveIndexSource.includes('compareRecentEntries'), '档案列表缺少统一的最近收录排序规则。');
	check(archiveIndexSource.includes('item.core.created_date?.trim()'), '最近收录排序没有使用首次录入日期。');
	check(archiveIndexSource.includes('.archive-list > li[hidden]'), '档案列表缺少筛选结果卡片的明确隐藏样式。');
	for (const sortValue of ['recent', 'likes', 'date-asc', 'date-desc', 'type', 'relevance']) {
		check(archiveIndex.html.includes(`value="${sortValue}"`), `档案列表缺少排序方式：${sortValue}。`);
	}
}

// 六语目录的筛选入口共用轻量文字选项；选项与内部状态必须逐一对应。
for (const definition of localeDefinitions) {
	const relativePath = `${definition.prefix ? definition.prefix + '/' : ''}archive/index.html`;
	const page = htmlEntries.find(entry => entry.relativePath === relativePath);
	check(Boolean(page), `${relativePath} 缺少档案目录。`);
	if (!page) continue;
	check(isDiscoverySet([...page.html.matchAll(/data-archive-id="([^"]+)"/g)].map(match => match[1])), relativePath + " 普通档案集合不一致。");
	check(/<details\b[^>]*id="archive-more-filters"[^>]*data-archive-paths/.test(page.html), `${relativePath} 缺少合并的年代、地点与标签入口。`);
	check(/<details\b[^>]*data-sort-menu/.test(page.html), `${relativePath} 缺少轻量排序菜单。`);
	for (const id of ['archive-category', 'archive-decade', 'archive-place', 'archive-tag', 'archive-sort']) {
		const group = page.html.match(new RegExp(`data-archive-choices="${id}"[^>]*>([\\s\\S]*?)</select>([\\s\\S]*?)</div>`))?.[0] ?? '';
		const options = [...group.matchAll(/<option\b[^>]*value="([^"]*)"/g)].map(match => match[1]);
		const buttons = [...group.matchAll(/<button\b[^>]*data-filter-value="([^"]*)"/g)].map(match => match[1]);
		check(options.length > 0 && JSON.stringify(options) === JSON.stringify(buttons), `${relativePath} 的 ${id} 文字选项与筛选状态不一致。`);
		check(new Set(buttons).size === buttons.length, `${relativePath} 的 ${id} 包含重复入口。`);
		check(new RegExp(`<select\\b[^>]*id="${id}"[^>]*\\shidden(?:\\s|=|>)`).test(group), `${relativePath} 的 ${id} 仍展示原生下拉框。`);
		check(group.includes('aria-pressed="true"'), `${relativePath} 的 ${id} 缺少初始选中状态。`);
		if (id === 'archive-place' || id === 'archive-tag') check(group.includes('data-choice-search'), `${relativePath} 的 ${id} 缺少选项内搜索。`);
	}
	check(pageLoadsScriptMarker(page, 'data-filter-value'), `${relativePath} 缺少文字筛选交互程序。`);
}

for (const page of detailPages) {
	const itemId = page.relativePath.split('/')[1];
	const likeIds = [...page.html.matchAll(/data-archive-like[^>]*data-item-id="([^"]+)"/g)].map((match) => match[1]);
	const basicInformation = page.html.match(/<section\s+class="record-basic-information"[\s\S]*?<\/section>/)?.[0] ?? '';
	check(!page.html.includes('class="record-status"'), `${page.relativePath} 仍显示已取消的资料状态横栏。`);
	check(basicInformation.includes('class="record-sidebar-meta"'), `${page.relativePath} 的基本信息栏缺少末尾辅助信息。`);
	if (page.html.includes('class="record-tags')) {
		check(basicInformation.includes('record-tags--sidebar'), `${page.relativePath} 的标签没有移入图片右侧信息栏。`);
	}
	check(basicInformation.includes('最后更新'), `${page.relativePath} 的更新时间没有移入图片右侧信息栏。`);
	check(likeIds.length === 1 && likeIds[0] === itemId, `${page.relativePath} 缺少对应档案的唯一点赞入口。`);
	check(pageLoadsScriptMarker(page, '/api/likes?items='), `${page.relativePath} 缺少点赞计数程序。`);
	check(page.html.includes('data-record-citation'), `${page.relativePath} 缺少引用与复制入口。`);
	check(page.html.includes('data-record-usage'), `${page.relativePath} 缺少权利与下载说明。`);
	const managementInformation = page.html.match(/<details\s+class="management-information"[\s\S]*?<\/details>/)?.[0] ?? '';
	if (managementInformation) {
		check(managementInformation.includes('更多信息'), `${page.relativePath} 的补充信息区标题不是“更多信息”。`);
		check(!managementInformation.includes('发布副本'), `${page.relativePath} 的补充信息区仍显示“发布副本”字段。`);
	}
	const usageSection = page.html.match(/<section\s+class="record-usage"[\s\S]*?<\/section>/)?.[0] ?? '';
	const downloadAvailable = usageSection.includes('data-download-available="true"');
	check(
		downloadAvailable === usageSection.includes('data-download-publication-copy'),
		`${page.relativePath} 的下载入口与权利策略不一致。`,
	);
	check(page.html.includes('type="application/ld+json"'), `${page.relativePath} 缺少结构化档案信息。`);
	check(page.html.includes('"@type":"CreativeWork"'), `${page.relativePath} 的结构化信息类型不正确。`);
	check(!/<section[^>]*class="record-section"[^>]*>\s*<\/section>/s.test(page.html), `${page.relativePath} 出现空内容区块。`);
}

for (const page of htmlEntries) {
	const locale=localeDefinitions.find(entry=>entry.prefix&&page.relativePath.startsWith(entry.prefix+'/'))?.locale??'zh-CN';
	check(page.html.includes(`<html lang="${locale}"`), `${page.relativePath} 页面语言设置不正确。`);
	checkLocalizedPageSeo(page, locale, check);
	check(page.html.includes('<meta name="viewport"'), `${page.relativePath} 缺少手机端视口设置。`);
	check(page.html.includes('data-contact-widget'), `${page.relativePath} 缺少联系挂件。`);
	check(page.html.includes('data-contact-launcher'), `${page.relativePath} 缺少联系挂件入口。`);
	const privacyCategoryPosition = page.html.indexOf('data-contact-category-button="privacy"');
	const collaborationCategoryPosition = page.html.indexOf('data-contact-category-button="collab"');
	check(privacyCategoryPosition !== -1 && privacyCategoryPosition < collaborationCategoryPosition, `${page.relativePath} 没有把隐私问题放在联系类型首位。`);
	check(page.html.includes('name="category" value="privacy" data-contact-category'), `${page.relativePath} 没有默认选择隐私问题。`);
	check(page.html.includes('data-contact-category-button="privacy" aria-pressed="true"'), `${page.relativePath} 的隐私问题按钮缺少默认选中状态。`);
	check(pageLoadsScriptMarker(page, '/api/contact/config'), `${page.relativePath} 缺少联系通道可用性检查。`);
	check(pageLoadsScriptMarker(page, '/api/contact/lookup'), `${page.relativePath} 缺少联系回执查询程序。`);
	check(!pageDirectlyLoadsScriptMarker(page, '/api/contact/config'), `${page.relativePath} 在访客打开联系挂件前就加载了完整联系程序。`);
	check(!page.html.includes('data-background-music'), `${page.relativePath} 仍包含已下线的背景音乐播放器。`);
	for (const publicPath of retiredBackgroundMusicPublicPaths) {
		check(!page.html.includes(publicPath), `${page.relativePath} 仍引用已下线的背景音乐：${publicPath}。`);
	}
	check(!pageLoadsScriptMarker(page, 'ljm-background-music-preference'), `${page.relativePath} 仍加载已下线的背景音乐程序。`);
	// 属性内合法的尖括号不能被当作标签结尾（例如忠实展示含 </script> 的图片说明）。
	for (const imageTag of page.html.match(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/g) ?? []) {
		check(/\bwidth="\d+"/.test(imageTag) && /\bheight="\d+"/.test(imageTag), `${page.relativePath} 存在未声明尺寸的图片，可能引起页面跳动或异常拉长。`);
	}
	check(!/(?:localhost|127\.0\.0\.1)[^<"]*/i.test(
		(page.html.match(/<link rel="canonical"[^>]*>|<meta property="og:url"[^>]*>/g) ?? []).join(' '),
	), `${page.relativePath} 的公开规范地址包含本机网址。`);
}

for (const publicPath of retiredBackgroundMusicPublicPaths) {
	check(!(await exists(join(distRoot, publicPath.replace(/^\/+/, '')))), `公开构建仍携带已下线的音频副本：${publicPath}。`);
}

const publicTextIncludes = marker => htmlEntries.some(entry => entry.html.includes(marker));
for (const marker of ['LOCAL ARCHIVE DESK', '/api/bootstrap', 'data-admin-app', 'similar-record-button', 'STRUCTURED DATA ONLY', '/api/admin/contacts']) {
	check(!publicTextIncludes(marker), `公开构建混入管理端标记：${marker}。`);
}
for (const secretMarker of ['LJM_LIKE_HASH_SECRET', 'LJM_LIKE_DATA_FILE', 'X-LJM-Client-IP']) {
	check(!publicTextIncludes(secretMarker), `公开构建混入点赞服务私有配置：${secretMarker}。`);
}
check(!(await exists(join(distRoot, 'admin'))), '公开构建中不应存在 admin 目录。');

const contributionPage = htmlEntries.find((entry) => entry.relativePath === 'contribute/index.html');
check(Boolean(contributionPage), '缺少免注册投稿页面。');
if (contributionPage) {
	check(contributionPage.html.includes('id="submission-form"'), '投稿页缺少投稿表单。');
	check(contributionPage.html.includes('id="lookup-form"'), '投稿页缺少回执查询。');
	check(contributionPage.html.includes('action="/api/submissions"'), '投稿表单缺少明确的接收地址。');
	check(!/<form\b(?![^>]*method="post")/i.test(contributionPage.html), '投稿与查询表单必须使用 POST，避免联系方式或密钥进入网址。');
	check(pageLoadsScriptMarker(contributionPage, '/api/submissions/config'), '投稿页缺少通道可用性检查。');
	check(pageLoadsScriptMarker(contributionPage, '/api/submissions/lookup'), '投稿页缺少私密回执查询程序。');
}
const publicCodeIncludes = marker => publicTextIncludes(marker) || scriptEntries.some(entry => entry.contents.includes(marker));
for (const marker of ['/api/admin/submissions', '/api/admin/contacts', '/api/admin/translations', '/api/operations/', 'OPERATION_NEEDS_REVIEW', 'reviewed_by', 'confirmed_fields', 'LJM_SUBMISSION_DATA_DIR', 'key_hash', 'source_submission_id', 'PRIVATE-NOTE-ONLY', 'synthetic@example.invalid', 'synthetic-contact@example.invalid']) {
	check(!publicCodeIncludes(marker), `公开构建混入私密投稿信息或管理程序：${marker}。`);
}
for (const privateName of ['submissions', '_contacts', 'drafts', 'history', 'recycle-bin', 'local-admin', 'accounts', 'translations', 'operations']) {
	check(!distFiles.some((file) => relative(distRoot, file).split(sep).includes(privateName)), `公开构建混入私密目录：${privateName}。`);
}

// 账户页面（登录、用户中心）：必须禁止收录，且公开构建里不能出现任何账号私密信息。
const accountPages = htmlEntries.filter((entry) => entry.relativePath === 'login/index.html' || entry.relativePath.startsWith('me/'));
const englishAccountPages = htmlEntries.filter((entry) => entry.relativePath === 'en/login/index.html' || entry.relativePath.startsWith('en/me/'));
check(englishAccountPages.length === accountPages.length, '英语账户页面没有完整对应中文账户入口。');
check(accountPages.length >= 4, '账户页面没有完整构建出来：应有登录、我的投稿、我的收藏、账户设置四个页面。');
for (const page of [...accountPages, ...englishAccountPages]) {
	check(page.html.includes('name="robots"') && page.html.includes('noindex'), `${page.relativePath} 缺少禁止搜索引擎收录的设置。`);
	check(page.html.includes('data-ljm-account-page'), `${page.relativePath} 缺少账户页面标记，无法与公开内容区分。`);
}
for (const marker of ['ljm_account_session', 'LJM_ACCOUNT_DATA_DIR', 'LJM_ACCOUNT_IP_SALT', '/api/account-admin/', 'LJM_MANUAL_PDF_SOCKET', 'origin_attestation', 'attestation_public_key', 'signing-key.pem']) {
	check(!publicCodeIncludes(marker), `公开构建混入账户私密信息：${marker}。`);
}

const configuredSiteUrl = process.env.PUBLIC_SITE_URL?.trim();
const sitemapExists = await exists(join(distRoot, 'sitemap.xml'));
if (configuredSiteUrl) {
	check(sitemapExists, '配置正式域名后没有生成 sitemap.xml。');
	if (sitemapExists) {
		const sitemap = await readFile(join(distRoot, 'sitemap.xml'), 'utf8');
		for (const privatePath of localeDefinitions.flatMap(entry=>['/login/','/me/'].map(p=>pathForLocale(p,entry.locale)))) {
			check(!sitemap.includes(privatePath), `站点地图不应收录账户页面：${privatePath}。`);
		}
		check(sitemap.includes('hreflang="zh-CN"') && sitemap.includes('hreflang="en"') && sitemap.includes('hreflang="x-default"'), '站点地图缺少双语对应地址。');
	}
	const robots = await readFile(join(distRoot, 'robots.txt'), 'utf8');
	check(/^Sitemap:\s+https?:\/\//im.test(robots), '配置正式域名后 robots.txt 缺少站点地图地址。');
} else {
	check(!sitemapExists, '未配置正式域名时不应生成可能错误的 sitemap.xml。');
}

// 相册入口必须指向本次实际生成的页面；仅“编号有值”不能证明链接可用。

for (const page of htmlEntries) {
	for (const match of page.html.matchAll(/<a\b[^>]*href="(\/(?:(?:en|th|ja|ko|zh-hant)\/)?albums\/[^"?#]+)"/g)) {
		const target = decodeURIComponent(match[1]).replace(/^\//,'').replace(/\/$/,'') + '/index.html';
		check(builtPagePaths.has(target), `${page.relativePath} 的相册入口没有对应页面：${match[1]}。`);
	}
	if (!/^(?:(?:en|th|ja|ko|zh-hant)\/)?albums\//.test(page.relativePath)) continue;
	const photos = [...page.html.matchAll(/data-album-photo-id="([^"]+)"/g)].map((match) => match[1]);
	const letters = [...page.html.matchAll(/data-album-letter-id="([^"]+)"/g)].map((match) => match[1]);
	const correspondence = [...page.html.matchAll(/data-album-correspondence-id="([^"]+)"/g)].map(match => match[1]);
	const declaredCorrespondenceCount = Number(page.html.match(/data-album-correspondence-count="(\d+)"/)?.[1] ?? 0);
	check(correspondence.length === declaredCorrespondenceCount && new Set(correspondence).size === correspondence.length, `${page.relativePath} 的专题成员数量或唯一性不符。`);
	const declaredCount = Number(page.html.match(/data-album-photo-count="(\d+)"/)?.[1]);
	const declaredLetterCount = Number(page.html.match(/data-album-letter-count="(\d+)"/)?.[1]);
	const albumPages = [...page.html.matchAll(/data-album-page-owner="([^"]+)"\s+data-album-page-index="(\d+)"/g)].map(match => ({ owner: match[1], index: Number(match[2]) }));
	const declaredPageCount = Number(page.html.match(/data-album-page-count="(\d+)"/)?.[1] ?? 0);
	check(albumPages.length === declaredPageCount, `${page.relativePath} 的整册影像数量与附件目录不一致。`);
	check(new Set(albumPages.map(entry => `${entry.owner}:${entry.index}`)).size === albumPages.length, `${page.relativePath} 重复列出整册附件。`);
	check(!albumPages.length || (!photos.length && !letters.length && !correspondence.length), `${page.relativePath} 把整册附件与独立档案混计。`);
	check(photos.length === declaredCount, `${page.relativePath} 的照片数量与目录不一致。`);
	check(letters.length === declaredLetterCount, `${page.relativePath} 的信件数量与目录不一致。`);
	check(new Set(photos).size === photos.length, `${page.relativePath} 重复列出同一张照片。`);
	check(new Set(letters).size === letters.length, `${page.relativePath} 重复列出同一封信件。`);
	check(!(photos.length && letters.length), `${page.relativePath} 混合了照片与信件选览。`);
	check(page.html.includes('"@type":"CollectionPage"'), `${page.relativePath} 缺少相册结构化信息。`);
	const localePrefix = /^(en|th|ja|ko|zh-hant)\//.exec(page.relativePath)?.[0] ?? '';
	for (const id of new Set([...photos, ...letters, ...correspondence])) check(builtPagePaths.has(`${localePrefix}archive/${id}/index.html`), `${page.relativePath} 列出不存在的档案：${id}。`);
	for (const entry of albumPages) {
		const detailPath = `${localePrefix}archive/${entry.owner}/index.html`;
		const detail = htmlEntries.find(candidate => candidate.relativePath === detailPath);
		const ownerImages = Number(detail?.html.match(/data-record-image-count="(\d+)"/)?.[1]);
		check(Boolean(detail), `${page.relativePath} 的整册影像没有对应总册档案：${entry.owner}。`);
		check(Number.isInteger(entry.index) && entry.index >= 1 && Number.isFinite(ownerImages) && entry.index <= ownerImages, `${page.relativePath} 的整册影像页序无效。`);
	}
	if (localePrefix) {
		const chinesePage = htmlEntries.find((entry) => entry.relativePath === page.relativePath.slice(localePrefix.length));
		const chineseCorrespondence = [...(chinesePage?.html ?? '').matchAll(/data-album-correspondence-id="([^"]+)"/g)].map(match => match[1]);
		check(JSON.stringify(correspondence) === JSON.stringify(chineseCorrespondence), `${page.relativePath} 的专题成员或顺序与中文版不一致。`);
		const chinesePhotos = [...(chinesePage?.html ?? '').matchAll(/data-album-photo-id="([^"]+)"/g)].map((match) => match[1]);
		check(JSON.stringify(photos) === JSON.stringify(chinesePhotos), `${page.relativePath} 的照片数量或顺序与中文版不一致。`);
		const chineseLetters = [...(chinesePage?.html ?? '').matchAll(/data-album-letter-id="([^"]+)"/g)].map((match) => match[1]);
		check(JSON.stringify(letters) === JSON.stringify(chineseLetters), `${page.relativePath} 的信件数量或顺序与中文版不一致。`);
		const chineseAlbumPages = [...(chinesePage?.html ?? '').matchAll(/data-album-page-owner="([^"]+)"\s+data-album-page-index="(\d+)"/g)].map(match => ({ owner: match[1], index: Number(match[2]) }));
		check(JSON.stringify(albumPages) === JSON.stringify(chineseAlbumPages), `${page.relativePath} 的整册影像数量或顺序与中文版不一致。`);
	}
}

await checkManualsPublicBuild({distRoot,distFiles,htmlEntries,check});

if (issues.length) {
	process.stderr.write(`公开页面回归检查失败（${issues.length} 项）：\n${issues.map((issue) => `- ${issue}`).join('\n')}\n`);
	process.exit(1);
}

process.stdout.write(`公开页面回归检查通过：${htmlEntries.length} 个页面、${detailPages.length} 个档案详情，首页精选与去重、分类顺序、空区块、图片尺寸和管理端隔离均正常。\n`);
