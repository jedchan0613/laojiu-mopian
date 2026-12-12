// 访客浏览目录：只消费已审核的公开投影，不读取维护草稿或原档案。
import {manualCategories,searchManualCatalog,medicineName,medicineDescription} from './manual-catalog.mjs';

const publicKey=(value,kind)=>typeof value==='string'&&value.length<=80&&new RegExp(`^(?:demo-)?${kind}-[a-z0-9]+(?:-[a-z0-9]+)*$`).test(value);
export function manualBrandPath(key){
  if(!publicKey(key,'brand'))throw new Error('品牌目录标识无效。');
  return `/manuals/brands/${key}/`;
}
export function manualCategoryPath(key){
  if(!Object.hasOwn(manualCategories,key))throw new Error('说明书品类无效。');
  return `/manuals/categories/${key}/`;
}
export function manualModelAnchor(key,unavailable=false){
  if(!publicKey(key,'model')&&!publicKey(key,'medicine'))throw new Error('型号目录标识无效。');
  return `${unavailable?'unavailable-':''}${key}`;
}

// 搜索按型号或药品匹配，呈现时按文档去重。只有适用对象完全相同的版本才同列。
export function manualResultCards(groups,unavailable=false){
  const byDocument=new Map();
  for(const group of groups){
    for(const doc of group.documents){
      if(!byDocument.has(doc.manual_key))byDocument.set(doc.manual_key,{doc,subjects:[]});
      byDocument.get(doc.manual_key).subjects.push(group);
    }
  }
  const byScope=new Map();
  for(const {doc,subjects} of byDocument.values()){
    const keys=subjects.map(g=>g.medicine?.medicine_key??g.model.model_key);
    const scope=JSON.stringify(keys);
    if(!byScope.has(scope))byScope.set(scope,{subjects,keys,documents:[]});
    byScope.get(scope).documents.push(doc);
  }
  const issued=new Set();
  return [...byScope.values()].map(({subjects,keys,documents})=>{
    const first=subjects[0], shared=subjects.length>1;
    const prefix=unavailable?'unavailable-':'';
    // 交叠型号可同时有专用版和共用版。每个旧锚点只保留一次，共用版用文档键返回。
    const anchorId=prefix+(shared?documents[0].manual_key:keys[0]);
    const aliases=subjects.flatMap(g=>(g.legacyModels??[]).map(m=>m.model_key));
    const anchorAliases=[...(shared?keys:[]),...aliases].filter(key=>{
      if(issued.has(key)||(!shared&&key===keys[0])||(shared&&byScope.has(JSON.stringify([key]))))return false;
      issued.add(key);return true;
    }).map(key=>manualModelAnchor(key,unavailable));
    const labels=new Map();
    for(const {brand,model,medicine} of subjects){
      if(medicine)continue;
      if(!labels.has(brand.brand_key))labels.set(brand.brand_key,{brand,codes:[]});
      labels.get(brand.brand_key).codes.push(model.model_text);
    }
    const products=[...labels.values()].map(({brand,codes})=>({brand,code:codes.join(' / ')}));
    const medicines=subjects.filter(g=>g.medicine).map(g=>g.medicine);
    const description=medicines.length
      ? medicines.map(m=>shared?medicineName(m)+' '+medicineDescription(m):medicineDescription(m)).join('、')
      : [...new Set(subjects.map(g=>[g.model.product_name,g.model.product_era_display].filter(Boolean).join(' · ')))].join('、');
    const summary=documents.length+(unavailable?' 份来源暂不可用':' 份说明书');
    return {...first,documents,products,medicines,anchorId,anchorAliases,
      meta:[description,summary].filter(Boolean).join(' · ')};
  });
}

function summary(found){
  return {
    modelCount:found.modelCount,
    ...(found.medicineCount?{medicineCount:found.medicineCount}:{}),
    documentCount:found.documentCount,
    unavailableModelCount:found.unavailable.filter(group=>group.model).length,
    unavailableDocumentCount:new Set(found.unavailable.flatMap(group=>group.documents.map(doc=>doc.manual_key))).size,
  };
}

export function buildManualBrowse(catalog){
  const brands=[];
  for(const brand of catalog.brands){
    const found=searchManualCatalog(catalog,{brand:brand.brand_key});
    if(!found.groups.length&&!found.unavailable.length)continue;
    const usedCategories=new Set([...found.groups,...found.unavailable].map(group=>group.model.category_key));
    brands.push({...brand,path:manualBrandPath(brand.brand_key),...summary(found),found,
      categories:Object.entries(manualCategories).filter(([key])=>usedCategories.has(key)).map(([key,name])=>({key,name})),
    });
  }
  brands.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.brand_key.localeCompare(b.brand_key));
  const categories=[];
  for(const [category_key,name] of Object.entries(manualCategories)){
    const found=searchManualCatalog(catalog,{category:category_key});
    if(!found.groups.length&&!found.unavailable.length)continue;
    const usedBrands=new Set([...found.groups,...found.unavailable].flatMap(group=>group.brand?[group.brand.brand_key]:(group.legacyModels??[]).map(m=>m.brand_key)));
    categories.push({category_key,name,path:manualCategoryPath(category_key),...summary(found),found,
      brands:brands.filter(brand=>usedBrands.has(brand.brand_key)).map(({brand_key,name})=>({key:brand_key,name})),
    });
  }
  return {brands,categories,...summary(searchManualCatalog(catalog,{}))};
}
