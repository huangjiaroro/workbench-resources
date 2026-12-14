(() => {
  const mediaExtensions = {
    png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', svg: 'image',
    mp4: 'video', webm: 'video', mov: 'video', mkv: 'video',
    mp3: 'audio', wav: 'audio', aac: 'audio', m4a: 'audio', ogg: 'audio', flac: 'audio'
  };

  const cached = new Map(), docCache = new Map();
  let query = "", observer;

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null && text !== '') element.textContent = text;
    return element;
  };
  const getMediaKind = item => {
    if (item.kind && ['image', 'video', 'audio'].includes(item.kind)) return item.kind;
    const ext = ((item.relativePath || item.name || item.id || '').split('.').pop() || '').toLowerCase();
    return mediaExtensions[ext];
  };

  function normalizePath(rawPath) {
    let path = (rawPath || '').replace(/\\/g, '/').trim();
    if (path.startsWith('./')) path = path.slice(2);
    if (path.startsWith('artifacts/')) path = path.slice('artifacts/'.length);
    return path;
  }

  function escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function parseInline(text) {
    let escaped = escapeHtml(text);
    escaped = escaped.replace(/`([^`]+)`/g, '<code>$1</code>');
    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    escaped = escaped.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    escaped = escaped.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return escaped;
  }

  function renderMarkdown(md) {
    const container = document.createElement('div');
    container.className = 'markdown-body';
    const lines = md.replace(/\r\n/g, '\n').split('\n');
    let index = 0;
    const isTableStart = at => at + 1 < lines.length &&
      lines[at].trim().startsWith('|') && lines[at].trim().endsWith('|') &&
      /^\s*\|?\s*:?-+:?\s*\|/.test(lines[at + 1]);

    while (index < lines.length) {
      const line = lines[index];
      const trimmed = line.trim();

      if (!trimmed) { index++; continue; }

      if (trimmed.startsWith('```')) {
        const codeLines = [];
        index++;
        while (index < lines.length && !lines[index].trim().startsWith('```')) {
          codeLines.push(lines[index]);
          index++;
        }
        if (index < lines.length) index++;
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.append(code);
        container.append(pre);
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const h = document.createElement('h' + level);
        h.innerHTML = parseInline(headingMatch[2]);
        container.append(h);
        index++;
        continue;
      }

      if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
        container.append(document.createElement('hr'));
        index++;
        continue;
      }

      if (isTableStart(index)) {
        const parseRow = rowStr => rowStr.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const headers = parseRow(trimmed);
        index += 2;
        const rows = [];
        while (index < lines.length && lines[index].trim().startsWith('|') && lines[index].trim().endsWith('|')) {
          rows.push(parseRow(lines[index].trim()));
          index++;
        }
        const table = document.createElement('table');
        const thead = document.createElement('thead');
        const headTr = document.createElement('tr');
        for (const h of headers) {
          const th = document.createElement('th');
          th.innerHTML = parseInline(h);
          headTr.append(th);
        }
        thead.append(headTr);
        table.append(thead);
        const tbody = document.createElement('tbody');
        for (const r of rows) {
          const tr = document.createElement('tr');
          for (let i = 0; i < headers.length; i++) {
            const td = document.createElement('td');
            td.innerHTML = parseInline(r[i] ?? '');
            tr.append(td);
          }
          tbody.append(tr);
        }
        table.append(tbody);
        container.append(table);
        continue;
      }

      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (index < lines.length && (lines[index].trim().startsWith('>') || (lines[index].trim() && quoteLines.length))) {
          if (lines[index].trim().startsWith('>')) {
            quoteLines.push(lines[index].trim().replace(/^>\s?/, ''));
          } else {
            quoteLines.push(lines[index].trim());
          }
          index++;
        }
        const bq = document.createElement('blockquote');
        const p = document.createElement('p');
        p.innerHTML = parseInline(quoteLines.join(' '));
        bq.append(p);
        container.append(bq);
        continue;
      }

      if (/^[-*+•]\s+/.test(trimmed)) {
        const ul = document.createElement('ul');
        while (index < lines.length && /^[-*+•]\s+/.test(lines[index].trim())) {
          const itemText = lines[index].trim().replace(/^[-*+•]\s+/, '');
          const li = document.createElement('li');
          li.innerHTML = parseInline(itemText);
          ul.append(li);
          index++;
        }
        container.append(ul);
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const ol = document.createElement('ol');
        while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
          const itemText = lines[index].trim().replace(/^\d+\.\s+/, '');
          const li = document.createElement('li');
          li.innerHTML = parseInline(itemText);
          ol.append(li);
          index++;
        }
        container.append(ol);
        continue;
      }

      const paraLines = [trimmed];
      index++;
      while (index < lines.length && lines[index].trim() && !lines[index].trim().startsWith('```') && !/^(#{1,6})\s+/.test(lines[index].trim()) && !/^[-*+•]\s+/.test(lines[index].trim()) && !/^\d+\.\s+/.test(lines[index].trim()) && !lines[index].trim().startsWith('>') && !isTableStart(index)) {
        paraLines.push(lines[index].trim());
        index++;
      }
      const p = document.createElement('p');
      p.innerHTML = paraLines.map(parseInline).join('<br>');
      container.append(p);
    }

    return container;
  }

  // Keep the mounted reader media alive; bound the idle cache independently of the live view.
  const mediaRevision = item => JSON.stringify([item.updatedAt??null,item.mediaRevision??null,item.bytes??null]);
  const mediaKey = (item,preview=false) => JSON.stringify([item.id,mediaRevision(item),preview?"preview-512":"original"]);
  const MAX_IDLE_BYTES=128*1024*1024, MAX_IDLE_ENTRIES=64, MAX_IDLE_VIDEOS=2;
  function releaseMedia(key,entry){
    if(cached.get(key)===entry)cached.delete(key);
    void entry.promise.then(({url})=>URL.revokeObjectURL(url)).catch(()=>{});
  }
  function pruneMedia(){
    const active=new Set([...document.querySelectorAll('[data-media-cache-key]')].map(el=>el.dataset.mediaCacheKey));
    const idle=[...cached.entries()].filter(([key,entry])=>!entry.loading&&!active.has(key)).reverse();
    let bytes=0,entries=0,videos=0;
    for(const [key,entry] of idle){
      const size=entry.bytes;
      if(entries>=MAX_IDLE_ENTRIES||bytes+size>MAX_IDLE_BYTES||(entry.kind==='video'&&videos>=MAX_IDLE_VIDEOS))releaseMedia(key,entry);
      else{bytes+=size;entries++;if(entry.kind==='video')videos++;}
    }
  }
  async function readMediaBlob(item, onProgress) {
    const file = await window.workbench.readMedia(item.id), parts = [];
    if (file.kind !== 'media' || file.mediaKind !== item.kind || file.bytes < 1 || file.bytes > 250000000) throw new Error('此文件无法预览');
    if(item.mediaRevision!=null&&String(file.mediaRevision)!==String(item.mediaRevision))throw new Error('素材版本已更新，请重新读取');
    let offset = 0;
    while (offset < file.bytes) {
      const chunk = await window.workbench.readMedia(item.id, { offset, mediaRevision: file.mediaRevision });
      if (chunk.kind !== 'media' || chunk.mediaRevision !== file.mediaRevision || chunk.bytes !== file.bytes || chunk.mime !== file.mime || chunk.offset !== offset || typeof chunk.data !== 'string') throw new Error('素材读取结果发生变化');
      const decoded = atob(chunk.data), bytes = new Uint8Array(decoded.length); for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
      if (!bytes.length || bytes.length > 512000 || offset + bytes.length > file.bytes) throw new Error('素材分块读取失败');
      offset += bytes.length; if (chunk.nextOffset !== (offset < file.bytes ? offset : null)) throw new Error('素材读取不完整'); parts.push(bytes); onProgress?.(Math.round(offset / file.bytes * 100));
    }
    return new Blob(parts, { type: file.mime });
  }
  async function imagePreview(blob) {
    const sourceUrl=URL.createObjectURL(blob);
    try {
      const image=new Image(); image.src=sourceUrl; await image.decode();
      const w=image.naturalWidth,h=image.naturalHeight;
      if(!w||!h)throw new Error('图片尺寸无效');
      const scale=Math.min(1,512/Math.max(w,h));
      if(scale===1)return blob;
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d');if(!ctx)throw new Error('预览绘制不可用');
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      return await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('预览编码失败')),'image/png'));
    }finally{URL.revokeObjectURL(sourceUrl);}
  }
  async function cachedMedia(item, onProgress, preview=false) {
    const key=mediaKey(item,preview),existing=cached.get(key);
    if(existing){cached.delete(key);cached.set(key,existing);return existing.promise;}
    const entry={kind:item.kind,bytes:0,loading:true,promise:null};
    const promise = (async () => {
      const blob=preview
        ? await imagePreview((await cachedMedia(item,onProgress)).blob)
        : await readMediaBlob(item,onProgress);
      entry.bytes=blob.size;
      return {blob,url:URL.createObjectURL(blob)};
    })(); entry.promise=promise;cached.set(key,entry);
    try { return await promise; } catch (error) { if(cached.get(key)===entry)cached.delete(key);throw error; }
    finally{entry.loading=false;pruneMedia();}
  }
  async function documentText(item) {
    const revision = item.updatedAt || String(item.bytes || '');
    const entry = docCache.get(item.id);
    if (entry && entry.revision === revision) return entry.promise;
    const promise = (async () => {
      if (typeof window.workbench?.readArtifact === 'function') {
        const file = await window.workbench.readArtifact(item.id);
        if (file && typeof file.content === 'string') return file.content;
      }
      throw new Error('此文档暂不可预览');
    })();
    docCache.set(item.id, { revision, promise });
    try { return await promise; } catch (error) { if (docCache.get(item.id)?.promise === promise) docCache.delete(item.id); throw error; }
  }

  function thumbnail(item, container, indexed) {
    const unavailable=()=>{if(container.isConnected)container.replaceChildren(make('span','media-unavailable','图片暂不可用'));};
    const loadOriginal=()=>display(item,true,unavailable).catch(unavailable);
    const fallback=()=>{if(container.isConnected)void loadOriginal();};
    async function display(source,scaled,onError){
      container.dataset.mediaCacheKey=mediaKey(source,scaled);
      const {url}=await cachedMedia({...source,kind:'image'},undefined,scaled);
      if(!container.isConnected)return;
      const image=make('img','',item.name);image.alt=item.name;image.loading='lazy';image.onerror=onError;image.src=url;
      container.replaceChildren(image);
    }
    const load=()=>{
      if(indexed&&indexed.id!==item.id)void display(indexed,false,fallback).catch(fallback);
      else void loadOriginal();
    };
    if (typeof IntersectionObserver === 'undefined') { load(); return; }
    observer ??= new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { observer.unobserve(entry.target); entry.target.loadThumbnail?.(); } }, { root: document.getElementById('reader'), rootMargin: '150px' });
    container.loadThumbnail = load; observer.observe(container);
  }

   // Current deliverables are grouped by their business object, not file type.
  const titles = {
    story:'故事设定', assets:'全剧资产', episodes:'分集制作', research:'研究资料',
    brief:'作品目标', blueprint:'故事蓝图', canon:'锁定事实', units:'承重单元',
    characters:'人物', costumes:'服装', scenes:'场景', props:'道具', music:'音乐',
    writing:'编剧', director:'导演规划', production:'视频制作', post:'后期交付',
    script:'分场剧本', state:'续作状态',
    'director-plan':'导演整体方案', 'performance-plan':'表演设计', 'shot-plan':'镜头规划',
    'bgm-plan':'背景音乐规划', clips:'视频片段', references:'本集参考素材', assembly:'成片',
    'asset-registry.json':'素材登记', 'production.json':'制作索引', 'design.md':'设计说明',
    'prompt.md':'生成提示词', 'track.md':'曲目设计', 'overview.jpg':'素材总览', 'contact-sheet.jpg':'关键帧总览'
  };
  const branchOrder = ['story','assets','episodes','research','brief','blueprint','canon','units',
    'asset-registry.json','characters','costumes','scenes','props','music','writing','director','production','post',
    'script','state','director-plan','performance-plan','shot-plan','bgm-plan','production.json','clips','references','assembly'];
  const rank = key => { const i = branchOrder.indexOf(key); return i < 0 ? 999 : i; };
  const parts = path => path.split('/').filter(Boolean);
  const parent = path => parts(path).slice(0,-1).join('/');
  const basename = path => parts(path).at(-1) || '';
  const archivePath = path => parts(path).includes('archive');
  const pathOf = item => normalizePath(item.relativePath || item.name || item.id || '');
  let unifiedFiles = new Map(), nodes = new Map(), indexMeta = new Map(), indexErrors = new Map();
  let chosenPath = '', refreshTicket = 0, unifiedSignature = '', expandedPaths = new Set();
  let selectedArchive = new Map();
  function validPath(path) {
    return typeof path === 'string' && path.length && !path.startsWith('/') && !parts(path).some(p => p === '..' || p === '.');
  }
  function objectPath(path) {
    const p = parts(path);
    if (p[0] === 'assets' && ['characters','costumes','scenes','props','music'].includes(p[1]) && p.length >= 4) return p.slice(0,3).join('/');
    if (p[0] === 'episodes' && /^EP\d+$/i.test(p[1] || '')) {
      if (p[2] === 'writing' && ['script','state'].includes(p[3]) && p.length >= 5) return p.slice(0,4).join('/');
      if (p[2] === 'director' && p.length >= 5) return p.slice(0,4).join('/');
      if (p[2] === 'production' && ['clips','references'].includes(p[3]) && p.length >= 6) return p.slice(0,5).join('/');
      if (p[2] === 'post' && p[3] === 'assembly' && p.length >= 5) return p.slice(0,4).join('/');
    }
    if (p[0] === 'story' && p[1] === 'units' && p.length >= 4) return p.slice(0,3).join('/');
    if (p[0] === 'story' && ['brief','blueprint','canon'].includes(p[1]) && p.length >= 3) return p.slice(0,2).join('/');
    if (p[0] === 'research' && p.length >= 3) return p.slice(0,2).join('/');
    return null;
  }
  function ensureNode(path, kind = 'folder') {
    if (nodes.has(path)) return nodes.get(path);
    const name = basename(path);
    const node = {path, name, label: titles[name] || name || '作品资料', kind, children:[], files:[], archives:[]};
    nodes.set(path,node);
    if (path) ensureNode(parent(path)).children.push(node);
    return node;
  }
  function orderedChildren(node) {
    return [...node.children].sort((a,b) => {
      const ma = indexMeta.get(a.path), mb = indexMeta.get(b.path);
      if (ma?.order !== undefined || mb?.order !== undefined) return (ma?.order ?? 1e6) - (mb?.order ?? 1e6);
      return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name,'zh-CN',{numeric:true});
    });
  }
  function buildUnifiedTree() {
    nodes = new Map(); ensureNode('');
    for (const [path,item] of unifiedFiles) {
      if (archivePath(path)) continue;
      if(indexMeta.get(parent(path))?.overview===path){ensureNode(parent(path));continue;}
      if(/^assets\/(characters|costumes|scenes|props)\/overview\.jpg$/i.test(path))continue;
      const root = objectPath(path);
      if (root) {
        const node = ensureNode(root,'object'); node.kind='object'; node.files.push({path,item});
      } else {
        const node = ensureNode(path,'file'); node.kind='file'; node.files.push({path,item});
      }
    }
    for (const [path,item] of unifiedFiles) {
      if (!archivePath(path)) continue;
      const root = parts(path).slice(0,parts(path).indexOf('archive')).join('/');
      const node = nodes.get(root);
      if (node?.kind === 'object') node.archives.push({path,item});
      else if (node) node.archives.push({path,item});
      else {
        let owner=parent(root);
        while(owner&&!nodes.has(owner))owner=parent(owner);
        nodes.get(owner).archives.push({path,item});
      }
    }
    for (const [path,meta] of indexMeta) {
      const node = nodes.get(path);
      if (node && meta.name) node.label = /^C\d+/i.test(node.name) ? node.name + ' · ' + meta.name : meta.name;
    }
    if (!nodes.has(chosenPath)) chosenPath='';
  }
  function choose(path) {
    chosenPath=path;
    let ancestor=parent(path);
    while (ancestor) { expandedPaths.add(ancestor); ancestor=parent(ancestor); }
    renderUnified(true);
  }
  function nodeMatches(node) {
    const q=query.trim().toLowerCase();
    return !q || (node.label+' '+node.path).toLowerCase().includes(q) ||
      node.files.some(f => f.path.toLowerCase().includes(q)) || node.children.some(nodeMatches);
  }
  function renderBranch(node, container) {
    if (!nodeMatches(node)) return;
    const wrapper=make('div','unified-node');
    const line=make('div','unified-line'+(chosenPath===node.path?' selected':''));
    const isBranch=node.kind==='folder' && node.children.length>0;
    const toggle=make('button','tree-toggle',isBranch?(expandedPaths.has(node.path)||query?'⌄':'›'):'');
    toggle.type='button'; toggle.disabled=!isBranch;
    toggle.setAttribute('aria-label', '展开或收起 '+node.label);
    if (isBranch) toggle.onclick=()=>{ if(expandedPaths.has(node.path))expandedPaths.delete(node.path);else expandedPaths.add(node.path);renderUnified(false,true); };
    const label=make('button','tree-label',node.label);
    label.type='button';label.title=node.path;label.setAttribute('aria-current', chosenPath===node.path?'true':'false');
    label.onclick=()=>{if(isBranch)expandedPaths.add(node.path);choose(node.path);};
    line.append(toggle,label);wrapper.append(line);
    if (isBranch && (expandedPaths.has(node.path)||query)) {
      const child=make('div','unified-children');
      orderedChildren(node).forEach(n=>renderBranch(n,child));wrapper.append(child);
    }
    container.append(wrapper);
  }
  function folderMedia(node) {
    const meta=indexMeta.get(node.path);
    const explicit=meta?.media;
    if(explicit) {
      const found=node.files.find(f=>f.path===explicit && getMediaKind(f.item));
      return found;
    }
    return node.files.find(f=>parent(f.path)===node.path && getMediaKind(f.item) && /^(board|video|audio|final)\./i.test(basename(f.path))) ||
      node.files.find(f=>parent(f.path)===node.path && getMediaKind(f.item) && !/^(thumbnail|contact-sheet|overview)\./i.test(basename(f.path)) && f.path!==meta?.thumbnail && f.path!==meta?.contactSheet);
  }
  function derivedFile(path,owner){
    if(!validPath(path)||archivePath(path)||!path.startsWith(owner+'/'))return null;
    const item=unifiedFiles.get(path);return item&&getMediaKind(item)==='image'?{path,item}:null;
  }
  async function showMedia(container,file,auto=false,play=false) {
    const item=file.item, kind=getMediaKind(item);
    const load=async(shouldPlay=false)=>{
      container.dataset.mediaCacheKey=mediaKey(item);
      container.replaceChildren(make('p','loading','正在读取素材…'));
      try {
        const {url}=await cachedMedia({...item,kind}, percent=>{if(container.isConnected&&container.firstChild)container.firstChild.textContent='正在读取素材 · '+percent+'%';});
        if(!container.isConnected)return;
        const el=make(kind==='image'?'img':kind==='video'?'video':'audio');
        el.src=url;
        if(kind==='image'){el.alt=basename(file.path);el.onclick=()=>window.workbench.openMedia?.(item.id);}
        else {el.controls=true;el.preload='metadata';if(kind==='video')el.setAttribute('playsinline','');}
        el.onerror=()=>container.replaceChildren(make('p','media-unavailable','当前编码无法预览'));
        container.replaceChildren(el);
        if(kind==='video'&&shouldPlay){try{await el.play();}catch{ /* autoplay policy: retain native controls */ }}
      }catch(error){if(container.isConnected){const retry=make('button','action-button','重新读取');retry.onclick=()=>load(play);container.replaceChildren(make('p','media-unavailable',error?.message||'无法读取素材'),retry);}}
    };
    if(auto||kind==='image')await load(play);
    else {const btn=make('button','media-play',kind==='video'?'▷ 加载视频':'♪ 加载音频');btn.onclick=()=>load(kind==='video');container.replaceChildren(btn);}
  }
  function showDocument(container,file,plain=false) {
    container.replaceChildren(make('p','loading','正在读取文档…'));
    void documentText(file.item).then(text=>{
      if(!container.isConnected)return;
      const toolbar=make('div','detail-actions');
      const copy=make('button','text-button','复制');
      copy.onclick=async()=>{try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);else{const t=make('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';document.body.append(t);t.select();document.execCommand('copy');t.remove();}copy.textContent='已复制';}catch{copy.textContent='复制失败';}};
      const body=make('div');
      let source=plain||!/\.md$/i.test(file.path);
      const renderText=()=>body.replaceChildren(source?make('pre','source-pre',text):renderMarkdown(text));
      const toggle=make('button','text-button',source?'阅读视图':'查看源文');
      toggle.onclick=()=>{source=!source;toggle.textContent=source?'阅读视图':'查看源文';renderText();};
      if(/\.md$/i.test(file.path))toolbar.append(toggle);
      toolbar.append(copy);renderText();container.replaceChildren(toolbar,body);
    }).catch(error=>{if(container.isConnected)container.replaceChildren(make('p','media-unavailable',error?.message||'文档暂不可用'));});
  }
  function fileSection(body,file,title,open=true,auto=false,play=false) {
    const details=make('details','detail-section'); details.open=open;
    details.append(make('summary','',title||titles[basename(file.path)]||basename(file.path)));
    const content=make('div','detail-content'); details.append(content);body.append(details);
    let loaded=false;
    const load=()=>{if(loaded||!details.open)return;loaded=true;if(getMediaKind(file.item)){content.classList.add('inline-media');void showMedia(content,file,auto,play);}else showDocument(content,file,basename(file.path)==='prompt.md');};
    details.ontoggle=load;load();
  }
  function renderKeyframes(body,node,info) {
    const indexed=Array.isArray(info?.frames)?info.frames:[];
    const actual=node.files.filter(f=>f.path.startsWith(node.path+'/frames/')&&getMediaKind(f.item)==='image');
    const byPath=new Map(actual.map(f=>[f.path,f]));
    const entries=indexed.map(f=>({...f,file:byPath.get(f.path)}));
    const used=new Set(indexed.map(f=>f.path));
    for(const file of actual)if(!used.has(file.path))entries.push({path:file.path,file});
    if(!entries.length)return;
    entries.sort((a,b)=>(Number.isFinite(a.time)?a.time:Infinity)-(Number.isFinite(b.time)?b.time:Infinity)||a.path.localeCompare(b.path,'zh-CN',{numeric:true}));
    const section=make('details','detail-section');
    section.append(make('summary','','关键帧 · '+entries.length));
    const content=make('div','detail-content');section.append(content);body.append(section);
    let loaded=false;
    section.ontoggle=()=>{
      if(!section.open||loaded)return;loaded=true;
      const grid=make('div','keyframe-grid');
      const preview=make('div','keyframe-preview');
      for(const entry of entries){
        const card=make('button','overview-card keyframe-card');
        const label=Number.isFinite(entry.time)?entry.time.toFixed(2)+' 秒':basename(entry.path);
        card.append(make('strong','',label));
        if(entry.purpose)card.append(make('small','',String(entry.purpose)));
        if(entry.file){
          const image=make('div','overview-thumbnail','图片');card.prepend(image);
          thumbnail(entry.file.item,image,derivedFile(entry.thumbnail,node.path)?.item);
          card.onclick=()=>{preview.replaceChildren();const head=make('p','detail-meta',label+' · '+basename(entry.path));const viewer=make('div','inline-media');preview.append(head,viewer);void showMedia(viewer,entry.file);};
        }else{
          card.disabled=true;card.append(make('small','','文件缺失'));
        }
        grid.append(card);
      }
      content.append(grid,preview);
    };
  }
  function renderArchive(body,node) {
    if(!node.archives.length)return;
    const archive=make('details','detail-section archive-section');archive.open=selectedArchive.get(node.path)||false;
    archive.append(make('summary','','归档资料 · '+node.archives.length));
    const content=make('div','detail-content');archive.append(content);
    const dirs=new Map([['',content]]);
    function directory(path) {
      if(dirs.has(path))return dirs.get(path);
      const d=make('details','archive-dir');d.append(make('summary','',basename(path)));
      const children=make('div','archive-children');d.append(children);directory(parent(path)).append(d);dirs.set(path,children);return children;
    }
    for(const file of [...node.archives].sort((a,b)=>a.path.localeCompare(b.path,'zh-CN',{numeric:true}))){
      const relative=file.path.slice(node.path?node.path.length+1:0).replace(/^archive\//,'');
      fileSection(directory(parent(relative)),file,basename(file.path),false);
    }
    archive.ontoggle=()=>selectedArchive.set(node.path,archive.open);body.append(archive);
  }
  function renderOverview(body,node) {
    const overview=derivedFile(indexMeta.get(node.path)?.overview,node.path);
    if(overview)fileSection(body,overview,'素材总览',true);
    const grid=make('div','overview-grid');
    const visible=orderedChildren(node).flatMap(child=>node.name==='production'&&child.name==='clips'?orderedChildren(child):[child]);
    for(const child of visible.filter(nodeMatches)){
      const card=make('button','overview-card');
      const preview=folderMedia(child);
      if(preview&&getMediaKind(preview.item)==='image'){
        const image=make('div','overview-thumbnail','图片');card.append(image);
        thumbnail(preview.item,image,derivedFile(indexMeta.get(child.path)?.thumbnail,child.path)?.item);
      }else if(preview&&getMediaKind(preview.item)==='video')card.append(make('div','overview-thumbnail','▷'));
      const label=make('strong','',child.label);card.append(label);
      if(child.kind==='folder')card.append(make('small','',child.children.length+' 项'));
      card.onclick=()=>{if(child.kind==='folder')expandedPaths.add(child.path);choose(child.path);};
      grid.append(card);
    }
    body.append(grid);
    if(!grid.children.length)body.append(make('p','empty','当前分类暂无正式资料'));
  }
  let readerState=null;
  function renderUnified(playSelected=false,treeOnly=false) {
    const tree=document.getElementById('tree');const scrollTop=tree.scrollTop;tree.replaceChildren();
    const root=nodes.get('')||ensureNode('');
    orderedChildren(root).forEach(node=>renderBranch(node,tree));
    tree.scrollTop=scrollTop;
    const reader=document.getElementById('reader');
    const node=nodes.get(chosenPath)||root;
    if(treeOnly&&node.kind!=='folder')return;
    observer?.disconnect();
    const primary=node.kind==='folder'?null:folderMedia(node);
    const isVideo=primary&&getMediaKind(primary.item)==='video';
    const videoKey=isVideo?JSON.stringify([node.path,primary.path,mediaKey(primary.item)]):null;
    const keepVideo=!!(videoKey&&readerState?.videoKey===videoKey&&readerState.primarySection?.isConnected);
    const toolbar=make('header','reader-toolbar');
    const meta=make('div','reader-meta');
    const crumbs=make('div','reader-path',parts(node.path).map((p,i)=>nodes.get(parts(node.path).slice(0,i+1).join('/'))?.label||titles[p]||p).join(' / ')||'当前作品');
    meta.append(crumbs,make('div','reader-title',node.label));toolbar.append(meta);
    let body,primarySection=null;
    if(keepVideo){
      // Do not detach or reparent the player, even while the refreshed index updates its surrounding details.
      body=readerState.body;readerState.toolbar.replaceWith(toolbar);primarySection=readerState.primarySection;
      for(const child of [...body.children])if(child!==primarySection)child.remove();
    }else{
      reader.replaceChildren(toolbar);body=make('div','reader-body unified-reader');reader.append(body);
    }
    for(const [path,error] of indexErrors)if(!node.path||path.startsWith(node.path+'/')||node.path.startsWith(parent(path)+'/'))body.insertBefore(make('p','index-notice',error),primarySection);
    if(node.kind==='folder'){readerState=null;renderOverview(body,node);renderArchive(body,node);pruneMedia();return;}
    if(primary&&!keepVideo){fileSection(body,primary,'当前素材',true,isVideo,isVideo&&(playSelected||!!readerState?.videoKey));primarySection=body.lastElementChild;}
    readerState={toolbar,body,videoKey,primarySection};
    const info=indexMeta.get(node.path);
    const overview=derivedFile(info?.contactSheet,node.path);
    if(overview)fileSection(body,overview,'关键帧总览',true);
    if(info?.media&&!primary)body.append(make('p','index-notice','登记的当前媒体不可读取：'+info.media));
    if(info?.status)body.append(make('p','detail-meta','制作状态：'+info.status+'（不代表成片验收）'));
    if(info?.scene||info?.shots?.length){
      const line=make('p','detail-meta', [info.scene,info.shots?.length?'关联镜头 '+info.shots.join('、'):''].filter(Boolean).join(' · '));body.append(line);
    }
    if(Array.isArray(info?.segments)){
      if(!info.segments.length)body.append(make('p','detail-meta','当前无技术采用区间（候选或待登记）'));
      for(const seg of info.segments)body.append(make('p','detail-meta',`${seg.shot} · Shot ${seg.shotRange.join('–')}s · 源片 ${seg.clipRange.join('–')}s（技术取用）`));
    }
    if(typeof info?.notes==='string'&&info.notes.trim())body.append(make('p','detail-meta','制作说明：'+info.notes));
    const sorted=[...node.files].sort((a,b)=>{
      const r=f=>basename(f.path)==='prompt.md'?2:basename(f.path)==='design.md'||basename(f.path)==='track.md'?0:parent(f.path)===node.path?1:3;
      return r(a)-r(b)||a.path.localeCompare(b.path,'zh-CN',{numeric:true});
    });
    const framePaths=new Set(node.files.filter(f=>f.path.startsWith(node.path+'/frames/')&&getMediaKind(f.item)==='image').map(f=>f.path));
    for(const file of sorted){
      if(file===primary)continue;
      if(framePaths.has(file.path)||file.path===overview?.path||file.path===info?.thumbnail||info?.frames?.some(f=>f.thumbnail===file.path)|| /^(thumbnail|contact-sheet)\.jpg$/i.test(basename(file.path))||file.path.startsWith(node.path+'/thumbnails/'))continue;
      const relative=node.kind==='file'?basename(file.path):file.path.slice(node.path.length+1);
      fileSection(body,file,titles[relative]||relative,node.kind==='file'||(parent(file.path)===node.path && !getMediaKind(file.item)));
    }
    renderKeyframes(body,node,info);
    if(!node.files.length)body.append(make('p','empty','暂无当前正式成果'));
    renderArchive(body,node);pruneMedia();
  }
  async function loadIndexes() {
    const ticket=++refreshTicket;
    const next=new Map(), errors=new Map();
    const list=[...unifiedFiles].filter(([path,item])=>!getMediaKind(item)&& (path==='assets/asset-registry.json'||/^episodes\/EP\d+\/production\/production\.json$/i.test(path)));
    await Promise.all(list.map(async([path,item])=>{
      try{
        const index=JSON.parse(await documentText(item));
        if(path==='assets/asset-registry.json'){
          if(!Array.isArray(index.assets))throw new Error('缺少 assets 数组');
          const kinds={character:'characters',costume:'costumes',scene:'scenes',prop:'props'};
          for(const [kind,folder] of Object.entries(kinds)){const overview=index.overviews?.[kind];const root='assets/'+folder;if(validPath(overview)&&!archivePath(overview)&&overview.startsWith(root+'/')&&parent(overview)===root)next.set(root,{overview});}
          index.assets.forEach(entry=>{
            if(!entry||typeof entry.asset_id!=='string'||!kinds[entry.kind])return;
            const root='assets/'+kinds[entry.kind]+'/'+entry.asset_id;
            if(!validPath(root))return;
            next.set(root,{name:entry.name,media:validPath(entry.image_board_path)?entry.image_board_path:null,thumbnail:validPath(entry.thumbnail_path)&&entry.thumbnail_path.startsWith(root+'/')&&!archivePath(entry.thumbnail_path)?entry.thumbnail_path:null});
          });
        }else{
          if(!Array.isArray(index.clips))throw new Error('缺少 clips 数组');
          index.clips.forEach((clip,order)=>{
            if(!clip||typeof clip.id!=='string'||clip.id.includes('/'))return;
            const root=parent(path)+'/clips/'+clip.id;
            const entries=(Array.isArray(index.shots)?index.shots:[]).filter(s=>s&&typeof s.shot==='string'&&Array.isArray(s.segments));
            const shots=entries.filter(s=>s.segments.some(seg=>seg?.clipId===clip.id)).map(s=>s.shot);
            const rangeOk=r=>Array.isArray(r)&&r.length===2&&r.every(Number.isFinite)&&r[0]>=0&&r[1]>r[0];
            const segments=entries.flatMap(s=>s.segments.filter(seg=>seg?.clipId===clip.id&&rangeOk(seg.shotRange)&&rangeOk(seg.clipRange)).map(seg=>({shot:s.shot,shotRange:seg.shotRange,clipRange:seg.clipRange})));
            const frames=(Array.isArray(clip.frames)?clip.frames:[]).filter(f=>f&&validPath(f.path)&&f.path.startsWith(root+'/frames/')&&!archivePath(f.path));
            next.set(root,{name:clip.name,order,scene:clip.scene,shots,segments,notes:clip.notes,status:clip.status,media:validPath(clip.video)?clip.video:null,contactSheet:validPath(clip.contactSheet)&&clip.contactSheet.startsWith(root+'/')&&!archivePath(clip.contactSheet)?clip.contactSheet:null,frames});
          });
        }
      }catch(error){errors.set(path,'索引暂不可读：'+path+' · '+(error?.message||'未知错误'));}
    }));
    if(ticket!==refreshTicket)return;
    const paths=[...unifiedFiles.keys()].filter(p=>!archivePath(p));
    if(paths.some(p=>/^assets\/(characters|costumes|scenes|props)\//.test(p))&&!unifiedFiles.has('assets/asset-registry.json'))errors.set('assets/asset-registry.json','尚未发现素材登记索引；当前按实际目录浏览。');
    for(const path of paths){
      const match=path.match(/^(episodes\/EP\d+\/production)\/clips\//i);
      if(match&&!unifiedFiles.has(match[1]+'/production.json'))errors.set(match[1]+'/production.json','尚未发现视频制作索引；当前按实际目录浏览，顺序未经确认。');
    }
    indexMeta=next;indexErrors=errors;buildUnifiedTree();renderUnified();
  }
  document.getElementById('search').oninput = event => { query = event.target.value; renderUnified(false,true); };
  window.workbench.onData(value => {
    const artifacts=value?.artifacts??[], media=value?.media??[];
    const next=JSON.stringify([artifacts,media]);if(next===unifiedSignature)return;unifiedSignature=next;
    unifiedFiles=new Map();
    for(const item of [...artifacts,...media]){
      const path=pathOf(item);if(!validPath(path))continue;
      if(!unifiedFiles.has(path)||getMediaKind(item))unifiedFiles.set(path,item);
    }
    void loadIndexes();
  });
  addEventListener('beforeunload', () => {
    observer?.disconnect();
    for(const [key,entry] of cached)releaseMedia(key,entry);
    cached.clear();
    docCache.clear();
  });
})();
