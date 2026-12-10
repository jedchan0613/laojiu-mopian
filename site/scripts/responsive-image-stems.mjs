import path from 'node:path';

// 同一档案的不同格式可能同名。保留没有冲突的旧网址，冲突组各自换成新网址以免缓存串图。
export function responsiveImageStems(filenames) {
 const sorted = [...new Set(filenames)].sort();
 const key = (s) => s.normalize('NFC').toLowerCase();
 const entries = sorted.map((name) => [name, path.extname(name), path.basename(name, path.extname(name))]);
 const counts = new Map();
 for (const [, , stem] of entries) counts.set(key(stem), (counts.get(key(stem)) ?? 0) + 1);
 const taken = new Set(counts.keys());
 const output = new Map();
 for (const [name, ext, stem] of entries) {
   if (counts.get(key(stem)) === 1) { output.set(name, stem); continue; }
   const base = stem + '--' + ext.slice(1).toLowerCase();
   let result = base, number = 2;
   while (taken.has(key(result))) result = base + '-' + number++;
   taken.add(key(result));
   output.set(name, result);
 }
 return output;
}
