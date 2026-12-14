import {readFileSync,existsSync,realpathSync,readdirSync,statSync} from 'node:fs';
import {resolve,relative,isAbsolute,dirname} from 'node:path';

function canonical(path){let current=resolve(path),tail=[];while(!existsSync(current)){const parent=dirname(current);if(parent===current)throw new Error('Missing path');tail.unshift(current.slice(parent.length+1));current=parent;}return resolve(realpathSync(current),...tail);}
function inside(path,root){const rel=relative(root,path);return rel===''||(!rel.startsWith('..')&&!isAbsolute(rel));}
function permitted(path,policy){return policy.roots.some(root=>inside(path,canonical(root)))&&!policy.denied.some(root=>inside(path,canonical(root)));}
// A permitted search directory must not let recursive native searches follow a foreign symlink.
function safeSearchTree(path,policy){
 const visited=new Set();let count=0;
 const check=(path,depth)=>{const real=canonical(path);if(!permitted(real,policy)||depth>32||++count>20000)return false;if(!existsSync(real)||!statSync(real).isDirectory()||visited.has(real))return true;visited.add(real);return readdirSync(real).every(name=>check(resolve(real,name),depth+1));};
 return check(path,0);
}
export function evaluateClaudeTool(policy,input){
  if(policy.active!==true||policy.sessionId!==input.session_id)return false;
  const name=input.tool_name,args=input.tool_input??{};
  if(policy.evidenceOnly)return typeof name==='string'&&name.startsWith('mcp__workbench__')&&policy.tools.includes(name.slice('mcp__workbench__'.length));
  if(policy.mode==='full-access')return !['Task','Agent','TeamCreate','TeamDelete','SendMessage','AskUserQuestion'].includes(name)&&args.run_in_background!==true;
  if(['TodoWrite','TaskCreate','TaskUpdate','TaskList','TaskGet'].includes(name))return true;
  if(typeof name==='string'&&name.startsWith('mcp__workbench__'))return policy.tools.includes(name.slice('mcp__workbench__'.length));
  if(name==='Skill')return typeof args.skill==='string'&&policy.skills.includes(args.skill.split(/[ :]/)[0]);
  if(name==='Bash')return policy.sandbox===true&&policy.writable?.length>0&&args.dangerouslyDisableSandbox!==true&&args.run_in_background!==true;
  if(['Write','Edit'].includes(name)){try{const path=canonical(resolve(input.cwd??policy.cwd,args.file_path));return policy.writable?.some(root=>inside(path,canonical(root)))&&!policy.denied.some(root=>inside(path,canonical(root)));}catch{return false;}}
  if(!['Read','Glob','Grep'].includes(name))return false;
  const candidate=name==='Read'?args.file_path:args.path??input.cwd;
  if(typeof candidate!=='string')return false;
  if(candidate.startsWith('~')||candidate.startsWith('file:')||candidate.split(/[\\/]/).includes('..'))return false;
  if(name==='Glob'&&(typeof args.pattern!=='string'||isAbsolute(args.pattern)||args.pattern.split(/[\\/]/).includes('..')))return false;
  try{const path=canonical(resolve(input.cwd??policy.cwd,candidate));return permitted(path,policy)&&(name==='Read'||safeSearchTree(path,policy));}catch{return false;}
}
if(process.argv[2]){
  let data='';for await(const chunk of process.stdin){data+=chunk;if(data.length>1_000_000)process.exit(2);}
  try{const policy=JSON.parse(readFileSync(process.argv[2],'utf8')),input=JSON.parse(data),allow=evaluateClaudeTool(policy,input);process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:allow?'allow':'deny',permissionDecisionReason:allow?'Workbench 当前任务允许此工具。':'Workbench 当前任务未授权此工具或文件路径。'}}));}
  catch{process.exitCode=2;}
}
