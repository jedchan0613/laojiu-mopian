import {readManualQuery,manualQueryString,searchManualCatalog,validateManualSearchIndex,manualKinds,manualLanguages,manualCountLabel,medicineName} from '../../../shared/manual-catalog.mjs';
import {manualBrandPath,manualResultCards} from '../../../shared/manual-browse.mjs';

const root=document.querySelector<HTMLElement>('[data-manual-search]');
if(root){
  const form=root.querySelector<HTMLFormElement>('#manual-search-form')!;
  const results=root.querySelector<HTMLElement>('#manual-results')!;
  const status=root.querySelector<HTMLElement>('#manual-load-status')!;
  const error=root.querySelector<HTMLElement>('#manual-load-error')!;
  const config=JSON.parse(document.getElementById('manual-search-config')!.textContent!);
  let query:Record<string,string>=readManualQuery(location.search),catalog:any=null,pending:Promise<void>|null=null;
  const fields=['q','brand','category','language','kind','region','era','complete','access'];
  const filters=form.querySelector<HTMLDetailsElement>('.manual-more-filters')!;
  const clearButton=form.querySelector<HTMLButtonElement>('[data-manual-clear]')!;
  const hasQuery=()=>Boolean(manualQueryString(query));
  const node=(tag:string,text='',className='')=>{const el=document.createElement(tag);el.textContent=text;if(className)el.className=className;return el;};
  const matchLabels:any={exact:'准确型号',model:'型号吻合，请核对品牌',partial:'型号片段相关',format:'格式相近，请核对',keyword:'关键词相关'};
  const currentListUrl=()=>'/manuals/'+(manualQueryString(query)?'?'+manualQueryString(query):'');
  function syncControls(){
    for(const name of fields){
      const control=form.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement;
      if(control instanceof HTMLSelectElement){
        control.querySelector('[data-invalid-option]')?.remove();
        if(query[name]&&!Array.from(control.options).some(o=>o.value===query[name])){const option=new Option('无效条件（可清空）',query[name]);option.dataset.invalidOption='';control.add(option);}
      }
      control.value=query[name]??'';
    }
    for(const link of root!.querySelectorAll<HTMLAnchorElement>('[data-manual-category]')){
      if((link.dataset.manualCategory??'')===(query.category??''))link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    const selected=Array.from(form.querySelectorAll('select'))
      .filter(control=>control.value && control.name!=='category')
      .map(control=>control.selectedOptions[0].textContent);
    form.querySelector('[data-filter-summary]')!.textContent=selected.length?' · '+selected.join('、'):'';
    clearButton.hidden=!hasQuery();
  }
  function readControls(){for(const name of fields)query[name]=(form.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement).value.slice(0,name==='q'?200:150);}
  function groupElement(group:any,unavailable=false){
    const article=node('article','','manual-model'+(unavailable?' manual-model--unavailable':''));const medicine=group.medicine;
    const mark=node('div','','manual-model-mark');mark.setAttribute('aria-hidden','true');
    const body=node('div','','manual-model-body'),heading=node('h3');
    const coverDocument=group.documents.find((d:any)=>config.previews?.[d.manual_key]);
    const cover=coverDocument&&config.previews[coverDocument.manual_key];
    if(medicine){
      article.dataset.manualMedicine=medicine.medicine_key;
      mark.append(node('span','药品'),node('small',medicine.dosage_form));
      heading.textContent=group.medicines.map(medicineName).join(' / ');
    }else{
      article.dataset.manualModel=group.model.model_key;
      mark.append(node('span','说明'),node('small',group.model.model_text));
      for(const {brand,code} of group.products){
        const brandLink=node('a',brand.name,'manual-brand-link') as HTMLAnchorElement;
        brandLink.href=manualBrandPath(brand.brand_key);
        if(heading.childNodes.length)heading.append('、');
        heading.append(brandLink,' ',node('span',code,'manual-model-code'));
      }
    }
    if(matchLabels[group.matchKind])heading.append(document.createTextNode(' '),node('span',matchLabels[group.matchKind],'manual-match'));
    body.append(heading,node('p',group.meta,'manual-model-meta'));
    const list=node('ul','','manual-documents');
    for(const d of group.documents){
      const row=node('li'),link=document.createElement('a');link.className='manual-document-link';link.dataset.manualLink='';link.dataset.manualKey=d.manual_key;
      link.href=`/manuals/${encodeURIComponent(d.manual_key)}/?return=${encodeURIComponent(currentListUrl())}`;
      const pageCount=config.previews?.[d.manual_key]?.pageCount;
      const way=unavailable?'来源暂不可用':d.has_reader?(pageCount?'阅读原文 · '+pageCount+' 张 →':'阅读原文 →'):'官网查看 ↗';
      const completeness=d.completeness==='incomplete'?' · 有缺页':d.completeness==='unverified'?' · 完整程度待核':'';
      link.append(node('span',d.title,'manual-document-title'),node('span',`${d.languages.map((l:string)=>manualLanguages[l]).join('／')} · ${manualKinds[d.document_kind]} · ${d.edition_display}`,'manual-document-version'),node('small',way+completeness));
      row.append(link);list.append(row);
    }
    if(cover){
      const coverLink=document.createElement('a'),image=document.createElement('img');
      coverLink.className='manual-model-cover';coverLink.href=`/manuals/${encodeURIComponent(coverDocument.manual_key)}/?return=${encodeURIComponent(currentListUrl())}`;
      coverLink.setAttribute('aria-label','阅读'+coverDocument.title);coverLink.dataset.manualLink='';coverLink.dataset.manualKey=coverDocument.manual_key;
      image.width=cover.width;image.height=cover.height;image.sizes='(max-width:640px) 84px, 120px';image.alt='说明书扫描封面';image.loading='lazy';image.decoding='async';
      if(cover.srcset)image.srcset=cover.srcset;
      image.src=cover.src;
      coverLink.append(image);article.append(coverLink);
    }else article.append(mark);
    body.append(list);article.append(body);return article;
  }
  function restorePosition(){
    try{const raw=sessionStorage.getItem('ljm-manuals-return');if(!raw)return;const saved=JSON.parse(raw);if(saved.url===location.pathname+location.search&&Date.now()-saved.at<1800000&&Number.isFinite(saved.scroll)){requestAnimationFrame(()=>window.scrollTo({top:Math.max(0,Math.min(saved.scroll,document.documentElement.scrollHeight)),behavior:'instant'}));sessionStorage.removeItem('ljm-manuals-return');}}catch{/*浏览器禁用存储时仍可查询*/}
  }
  function render(){
    if(!catalog)return;
    const found=searchManualCatalog(catalog,query),fragment=document.createDocumentFragment();
    const header=node('header','','manual-results-heading'),count=node('p',manualCountLabel(found));count.setAttribute('role','status');count.setAttribute('aria-live','polite');header.append(node('h2',query.q?'查询结果':'收录说明书'),count);fragment.append(header);
    if(found.hasModelQuery&&!found.hasExact&&found.modelCount&&!found.medicineCount)fragment.append(node('p','暂未找到准确型号，以下是相关资料，请核对完整型号。','manual-notice'));
    if(found.groups.length){const grid=node('div','','manual-results-grid');for(const group of manualResultCards(found.groups))grid.append(groupElement(group));fragment.append(grid);}
    else {
      const empty=node('div','','manual-empty');
      const anyConditions=fields.some(k=>query[k]);
      empty.append(node('h3',found.unavailable.length?'资料来源暂不可用':anyConditions?'没有符合条件的资料':'说明书资料正在整理'),node('p',found.unavailable.length?'下面的资料暂时没有可用阅读入口，可提交线索或稍后再查。':anyConditions?'没有找到符合当前条件的可用资料。请核对药名或型号，或减少筛选条件。':'您可以查看查找方法，或提供药名、规格或完整型号等线索。'));
      const help=document.createElement('a');help.href=query.category==='medicines'?'/manuals/help/#medicines':'/manuals/help/';help.textContent='查看查找方法 →';empty.append(help);
      if(anyConditions){const clear=node('button','清空条件','manual-text-button') as HTMLButtonElement;clear.type='button';clear.dataset.manualClear='';empty.append(document.createTextNode('　'),clear);}
      fragment.append(empty);
    }
    if(found.unavailable.length){const section=node('section','','manual-unavailable');section.append(node('h2','来源暂不可用'),node('p','下列资料暂时没有可用的阅读入口，不计入上方可用数量。'));for(const group of manualResultCards(found.unavailable,true))section.append(groupElement(group,true));fragment.append(section);}
    results.replaceChildren(fragment);results.hidden=false;error.hidden=true;status.textContent='';restorePosition();
  }
  function update(){
    readControls();
    syncControls();
    const url=currentListUrl();
    if(url!==location.pathname+location.search)history.pushState(history.state,'',url);
    return displayResults();
  }
  function displayResults(){
    // 直接浏览时沿用构建好的静态目录。首次带条件查询时才下载索引。
    if(catalog){render();return;}
    if(hasQuery())return load();
    status.textContent='';
    error.hidden=true;
    results.hidden=false;
    restorePosition();
  }
  async function load(){
    if(pending)return pending;
    pending=(async()=>{
      results.hidden=true;error.hidden=true;status.textContent='正在加载说明书目录，关键词和筛选条件已保留。';
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
      try{
        if(!/^\/manuals-search\/[a-f0-9]{24}\.json$/.test(config.url)||config.url!==`/manuals-search/${config.version}.json`||typeof config.demo!=='boolean')throw new Error('Invalid manual index');
        const response=await fetch(config.url,{signal:controller.signal,cache:'no-cache'});if(!response.ok)throw new Error('Manual index unavailable');
        catalog=validateManualSearchIndex(await response.json(),{demo:config.demo});
        if(hasQuery())render();
      }catch{catalog=null;error.hidden=!hasQuery();results.hidden=hasQuery();status.textContent='';}
      finally{clearTimeout(timer);pending=null;}
    })();return pending;
  }
  function clear(){
    query=readManualQuery('');
    filters.open=false;
    syncControls();
    update();
    form.querySelector<HTMLInputElement>('#manual-query')!.focus();
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const initiator=document.activeElement;
    await update();
    if(document.activeElement!==initiator)return;
    const destination=error.hidden?results:error.querySelector('button')!;
    destination.focus({preventScroll:true});
    destination.scrollIntoView({block:'start'});
  });
  form.querySelector('#manual-query')!.addEventListener('input',event=>{
    const value=(event.currentTarget as HTMLInputElement).value;
    clearButton.hidden=!value && !hasQuery();
    if(!value && query.q)update();
  });
  form.querySelectorAll('select').forEach(control=>control.addEventListener('change',()=>update()));
  root.addEventListener('click',event=>{const target=(event.target as HTMLElement).closest<HTMLElement>('[data-manual-clear],[data-manual-retry],[data-manual-link],[data-manual-contact],[data-manual-category]');if(!target)return;
    if(target.hasAttribute('data-manual-category')){
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();readControls();query.category=target.dataset.manualCategory??'';syncControls();update();
    }
    if(target.hasAttribute('data-manual-clear'))clear();
    if(target.hasAttribute('data-manual-retry'))void load();
    if(target.hasAttribute('data-manual-contact'))document.querySelector<HTMLButtonElement>('[data-contact-launcher]')?.click();
    if(target.hasAttribute('data-manual-link')){try{sessionStorage.setItem('ljm-manuals-return',JSON.stringify({url:location.pathname+location.search,scroll:window.scrollY,at:Date.now()}));}catch{/*无存储不影响导航*/}}
  });
  window.addEventListener('popstate',()=>{query=readManualQuery(location.search);syncControls();displayResults();});
  window.addEventListener('pageshow',()=>{if(!results.hidden)restorePosition();});
  syncControls();
  displayResults();
}
