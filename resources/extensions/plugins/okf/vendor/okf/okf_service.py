"""OKF native service. Host serializes each scoped directory and authorizes each method."""
import json, re, sys
from pathlib import Path
import okf_cli as okf
from reference_agent.bundle.document import OKFDocument, trust_tier, is_stale


def arg(a,k):
    v=a.get(k)
    if not isinstance(v,str) or not v.strip(): raise ValueError('缺少 '+k)
    return v

def library(root,a):
    key=arg(a,'library')
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,63}',key):raise ValueError('知识库 ID 仅允许小写字母、数字、下划线和短横线')
    p=root/key
    if p.is_symlink():raise ValueError('拒绝链接目录')
    return p

def page(rows,a,limit=50):
    off=a.get('offset',0); n=a.get('limit',limit)
    if type(off)!=int or off<0 or type(n)!=int or not 1<=n<=100:raise ValueError('分页参数无效')
    return {'total':len(rows),'items':rows[off:off+n],'nextOffset':off+n if off+n<len(rows) else None}

def describe(c):
    return {k:c.get(k) for k in ['id','path','type','title','description','status','trust','stale','sha256']}

def call(req):
    # Canonicalize the host-owned directory before OKF compares resolved concept paths.
    selected=req.get('selectedResource')
    root=Path(req['dataDir']).resolve() if selected is not None else Path(req['dataDir']).resolve()/'libraries'
    if selected is not None and (not isinstance(req.get('input'),dict) or req['input'].get('library')!=selected or req['method'] in ('libraries','create')):
        raise ValueError('Selected library required')
    if root.is_symlink():raise ValueError('拒绝链接目录')
    a=req['input'] or {}; method=req['method']; actor=req['actor']
    if method=='create':root.mkdir(exist_ok=True)
    if method=='libraries' and not root.exists():return page([],a)
    if not isinstance(a,dict):raise ValueError('需要 JSON 对象')
    if method=='libraries':
        rows=[]
        for p in sorted(root.iterdir()):
            if p.is_symlink():raise ValueError('拒绝链接目录')
            if p.is_dir() and (p/'index.md').is_file():
                okf.guard(p);m=okf.load(p/'index.md').frontmatter
                rows.append({'id':p.name,'title':str(m.get('title',p.name)),'description':str(m.get('description',''))})
        return page(rows,a)
    p=root if selected is not None else library(root,a)
    if method=='create':
        title=arg(a,'title');description=arg(a,'description')
        if len(title)>200 or len(description)>2000:raise ValueError('名称或描述过长')
        p.mkdir(exist_ok=False)
        okf.atomic(p/'index.md',OKFDocument({'okf_version':'0.3','title':title,'description':description},'# '+title).serialize())
        okf.log(p,'Initialize OKF bundle');return {'id':p.name,'title':title}
    okf.guard(p)
    if method in ('list','search'):
        query=str(a.get('query','')).casefold().strip() if method=='search' else ''
        rows=[]
        for c in okf.concepts(p):
            if not query or query in ' '.join(str(c.get(k,'')) for k in ['id','title','description','body','tags']).casefold():rows.append(describe(c))
        return page(rows,a)
    if method=='read':
        f=okf.concept_path(p,arg(a,'id'));d=okf.load(f);raw=f.read_text(encoding='utf-8')
        return {'id':f.relative_to(p).with_suffix('').as_posix(),'sha256':okf.sha(f),'raw':raw,'body':d.body,'frontmatter':d.frontmatter,'trust':trust_tier(d.frontmatter),'stale':is_stale(d.frontmatter)}
    if method=='put':
        f=okf.concept_path(p,arg(a,'id')); raw=arg(a,'raw'); expected=arg(a,'expected')
        if any(part.endswith(('.', ' ')) or any(ch in part for ch in '<>\"|?*') or re.match(r'(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)',part) for part in f.relative_to(p).parts):raise ValueError('不支持跨平台不安全文件名')
        if len(raw.encode())>48000:raise ValueError('单篇写入上限 48 KB')
        d=OKFDocument.parse(raw);d.validate()
        if not isinstance(d.frontmatter.get('type'),str) or not d.frontmatter['type'].strip():raise ValueError('必须声明 type')
        existing=okf.sha(f) if f.exists() else 'new'
        if expected!=existing:raise ValueError('版本冲突：重新读取并合并后重试')
        old=okf.load(f) if f.exists() else None
        if old and old.body==d.body and old.frontmatter==d.frontmatter:return {'sha256':existing,'unchanged':True}
        d.frontmatter['generated']={'by':actor,'at':okf.now().isoformat()}
        if old and 'verified' in old.frontmatter:d.frontmatter['verified']=old.frontmatter['verified']
        else:d.frontmatter.pop('verified',None)
        okf.atomic(f,d.serialize());okf.log(p,('Update ' if old else 'Add ')+arg(a,'id'));okf.index(p)
        return {'sha256':okf.sha(f),'id':f.relative_to(p).with_suffix('').as_posix()}
    if method=='index':return {'indexes':okf.index(p)}
    if method=='validate':
        from dataclasses import asdict
        checker=okf.validate.Checker(p,okf.now());checker.run();return page([asdict(f) for f in checker.findings],a)
    if method=='graph':
        # Graph is derived directly from current files; never a second authoritative data store.
        docs=okf.concepts(p); ids={c['id'] for c in docs}; edges=[]
        for c in docs:
            for dest in okf._extract_links(c['body'],(p/c['path']).parent,p):
                if dest in ids:edges.append({'from':c['id'],'to':dest})
            target=c.get('replacement_id')
            if target in ids:edges.append({'from':c['id'],'to':target,'relation':'superseded_by'})
        return page(edges,a)
    if method=='log':
        f=p/'log.md'; lines=f.read_text(encoding='utf-8').splitlines() if f.exists() else []
        return page(lines,a)
    raise ValueError('未知方法')

if __name__=='__main__':
    try: print(json.dumps({'ok':True,'result':call(json.load(sys.stdin))},ensure_ascii=False,default=str))
    except Exception as e: print(json.dumps({'ok':False,'error':str(e)},ensure_ascii=False))
