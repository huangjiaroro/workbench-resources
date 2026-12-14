"""Run with Python Playwright + Chromium: exercise shipped views in the actual Workbench frame; no live service."""
import base64, json, os, tempfile, threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
repo=Path(__file__).resolve().parents[2]
app=Path(os.getenv('WORKBENCH_APP_ROOT',repo.parent/'zero-point-workbench'))
out=Path(os.getenv('WB_SCREENSHOTS',tempfile.mkdtemp()));out.mkdir(parents=True,exist_ok=True)
ids={'codex':'Codex','antigravity':'Antigravity','claude-code':'Claude Code','minimax-code':'MiniMax Code'}
class Server(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  path=self.path.split('?')[0].strip('/')
  if path=='frame': body=(app/'packages/conversation-ui/src/platform-frame.html').read_bytes()
  elif path in ids:
   root=repo/'resources/extensions/plugins'/path/'frontend/settings'
   files=[{'path':s,'content':base64.b64encode((root/s).read_bytes()).decode()} for s in ['index.html','view.css','view.js']]
   data=dict(id=path,version='1.0.0',displayName=ids[path],authentication='authenticated',authenticationDetail='当前账号已认证。',modelsDetail='模型列表来自当前客户端。',canPrepare=True,models=[dict(id='fixture',displayName='Fixture model',supportedReasoningEfforts=[dict(reasoningEffort='high',description='High')])],defaults=dict(model='fixture',reasoningEffort='high'),command='fixture-cli',accessMode='restricted')
   if path=='claude-code':data['connectionSource']='fixture.json'
   bundle=dict(entry='index.html',scripts=['view.js'],styles=['view.css'],files=files,data=data)
   body=('''<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;background:#101419;color:#e7edf2;font:14px system-ui}nav{padding:12px 20px;border-bottom:1px solid #364049}a{color:#d4e5e0;margin-right:14px}iframe{display:block;width:100%;height:900px;border:0}</style><nav>AI 引擎　'''+''.join(f'<a href="/{k}">{v}</a>' for k,v in ids.items())+'''</nav><iframe sandbox="allow-scripts"></iframe><script>const iframe=document.querySelector('iframe'),bundle='''+json.dumps(bundle)+''';window.calls=[];iframe.onload=()=>{const ch=new MessageChannel();ch.port1.onmessage=e=>{const m=e.data;if(m.kind!=='call')return;window.calls.push(m);window.release=()=>ch.port1.postMessage({kind:'reply',session:'fixture',id:m.id,ok:m.action!=='probe',error:'离线测试：连接失败',result:m.action==='instructions'?{verified:true}:bundle.data});};iframe.contentWindow.postMessage({kind:'workbench.platform.init',session:'fixture',actions:['read','probe','prepare','login','command','connection','defaults','access','instructions'],bundle},'*',[ch.port2]);};iframe.src='/frame';</script>''').encode()
  else: self.send_error(404);return
  self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.end_headers();self.wfile.write(body)
server=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  chrome=os.getenv('WB_CHROMIUM','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  with p.chromium.launch(executable_path=chrome,headless=True,args=['--no-proxy-server','--disable-background-networking']) as browser:
   page=browser.new_page(viewport={'width':1060,'height':790},device_scale_factor=1);url='http://127.0.0.1:'+str(server.server_port)
   for id,name in ids.items():
    page.goto(url+'/'+id);f=page.frame_locator('iframe');f.get_by_role('heading',name=name,exact=True).wait_for()
    assert f.locator('#auth-badge').inner_text()=='已认证'
    assert f.locator('#effort').input_value()=='high'
    assert f.locator('#login').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(32, 40, 48)'
    f.locator('#login').focus();page.keyboard.press('Tab');assert f.locator('#refresh').evaluate("e=>e.matches(':focus-visible')")
    f.locator('#refresh').evaluate('e=>e.blur()');page.wait_for_timeout(150);page.screenshot(path=out/(id+'.png'))
    for button,action in [('refresh','probe'),('login','login'),('save-model','defaults'),('save-access','access')]:
     f.locator('#'+button).focus();page.keyboard.press('Enter');f.get_by_text('处理中…',exact=True).wait_for();page.wait_for_function("a=>window.calls.at(-1)?.action===a",arg=action);page.evaluate('window.release()');f.get_by_text('处理中…',exact=True).wait_for(state='hidden')
     if action=='probe':assert '连接失败' in f.locator('#fault-notice').inner_text()
     else:assert not f.locator('#fault-notice').inner_text()
    if id=='claude-code':
     f.locator('#save-connection').click();page.wait_for_function("()=>window.calls.at(-1)?.action==='connection'");page.evaluate('window.release()');f.get_by_text('处理中…',exact=True).wait_for(state='hidden')
    disclosure=f.locator('details').last
    if not disclosure.evaluate('e=>e.open'):
     disclosure.locator('summary').focus();page.keyboard.press('Enter')
    assert disclosure.evaluate('e=>e.open'),'keyboard failed to expand disclosure'
    f.locator('#instructions').focus();page.keyboard.press('Enter');page.wait_for_function("()=>window.calls.at(-1)?.action==='instructions'");page.evaluate('window.release()');f.get_by_text('"verified"',exact=False).wait_for()
    page.set_viewport_size({'width':390,'height':844});assert f.locator('main').evaluate('e=>document.documentElement.scrollWidth<=innerWidth');page.set_viewport_size({'width':1060,'height':790});print(id,'passed',flush=True)
finally:server.shutdown();server.server_close()
print('Screenshots:',out)
