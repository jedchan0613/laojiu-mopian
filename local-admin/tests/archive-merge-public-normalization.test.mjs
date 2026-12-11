import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {executionFixture} from './helpers/merge-execution-fixture.mjs';
import {actor,operation,sample} from './helpers/merge-fixture.mjs';
import {createMergeUndo} from '../archive-merge-undo.mjs';

const readPublicRecords=async site=>{
 const source=await fs.readFile(path.join(site,'src/data/archive.ts'),'utf8');
 const match=source.match(/export const archiveItems = ([\s\S]+?) satisfies ArchiveItem\[\];/);
 assert.ok(match,'缺少可核对的公开档案投影');return JSON.parse(match[1]);
};
const restorePayload=(review,ids)=>({mergeId:review.mergeId,reviewId:review.reviewId,mode:'republish',confirmPrimaryId:ids[0],confirmSecondaryId:ids[1],confirmations:Array(13).fill(true),publicationAuthorization:{restorePrimary:true,restoreSecondary:true,restoreReferences:true,consumeRecoveryDrafts:true}});

for(const mode of ['merge','undo'])test(mode+'：异步归一化全站公开投影，保留非目标旧字段和编码，不改正式JSON或快照',async t=>{
 const strictCalls=[],projectionCalls=[];
 const f=await executionFixture(t,{
  normalizeRecord:async record=>{
   strictCalls.push(record.core.item_id);
   // 非目标老照片缺少现行必填维度；不能把主件的严格写入门禁套给它。
   assert.notEqual(record.core.item_id,'LJM-20000101-LET-003','非目标缺项不应进入严格写入校验');return record;
  },
  normalizePublicRecord:async record=>{
   await Promise.resolve();projectionCalls.push(record.core.item_id);
   const legacy=record.metadata.dimensions.D02;
   if(legacy){record.core.country=legacy.country;record.core.city=legacy.city;delete record.metadata.dimensions.D02;}
   record.core.collection_code=record.core.object_type+'_'+record.core.date_display;return record;
  },
 });
 const third=f.records[2];third.core.object_type='PHO';third.metadata={schema:'photo',dimensions:{D02:{country:'中国',city:'未知'}}};
 await fs.writeFile(path.join(f.archive,third.core.item_id+'.json'),JSON.stringify(third));
 const originalThird=await fs.readFile(path.join(f.archive,third.core.item_id+'.json'));
 const privateRecord=sample('004',{record_status:'SUS',privacy_level:'Y',use_status:'U0'});
 await fs.writeFile(path.join(f.archive,privateRecord.core.item_id+'.json'),JSON.stringify(privateRecord));
 const {payload}=await f.prepare(),merged=await f.engine.execute(payload,actor,operation());
 if(mode==='undo'){
  projectionCalls.length=0;
  const undo=createMergeUndo({...f.engineOptions,engine:f.engine}),review=await undo.review({mergeId:merged.mergeId},actor);
  assert.equal(review.canPublish,true,JSON.stringify(review.conflicts));
  await undo.publish(restorePayload(review,f.ids),actor,operation());
 }
 const exported=await readPublicRecords(f.site),projected=exported.find(r=>r.core.item_id===third.core.item_id);
 assert.equal(projected.core.country,'中国');assert.equal(projected.core.city,'未知');assert.equal(projected.core.collection_code,'PHO_年代未知');
 assert.equal(projected.metadata.dimensions.D02,undefined);
 assert.ok(projectionCalls.includes(third.core.item_id));assert.ok(!projectionCalls.includes(privateRecord.core.item_id));
 assert.ok(!strictCalls.includes(third.core.item_id));assert.equal(exported.length,mode==='undo'?3:2);
 assert.deepEqual(await fs.readFile(path.join(f.archive,third.core.item_id+'.json')),originalThird);
 const log=await f.engine.detail(merged.mergeId,actor);
 const savedReview=JSON.parse(await fs.readFile(path.join(f.directory,merged.mergeId,'review.json'),'utf8'));
 const unchanged=savedReview.proposed.records.find(r=>r.core.item_id===third.core.item_id);
 assert.deepEqual(unchanged,third,'公开投影不得反向改写核对快照');
 assert.ok(!log.snapshots.some(snapshot=>snapshot.item_id===third.core.item_id));
 assert.ok(!log.files.some(file=>file.root==='archive'&&file.relative===third.core.item_id+'.json'));
});

test('非目标公开投影异步处理失败：停止并恢复合并前正式数据和公开产物',async t=>{
 const f=await executionFixture(t,{normalizePublicRecord:async record=>{await Promise.resolve();if(record.core.item_id==='LJM-20000101-LET-003')throw new Error('synthetic public normalization failure');return record;}});
 const {payload}=await f.prepare(),before=await f.state();
 await assert.rejects(f.engine.execute(payload,actor,operation()),/synthetic public normalization failure/);
 assert.deepEqual(await f.state(),before);
});
