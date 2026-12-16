// Small bounded local retrieval, no model or external index. Unicode word and
// CJK character-bigram matching handles Chinese phrases without exact substring.
// It is lexical relatedness, not an embedding-based semantic search.
function terms(text){
 const normalized=String(text).normalize('NFKC').toLowerCase(),out=new Set();
 for(const part of normalized.match(/\p{Script=Han}+|[\p{L}\p{N}]+/gu)??[]){
  if(/^\p{Script=Han}+$/u.test(part)){const chars=[...part];if(chars.length===1)out.add(part);else for(let i=0;i<chars.length-1;i++)out.add(chars[i]+chars[i+1]);}
  else out.add(part);
 }
 return out;
}
export function rankConfirmed(entries,query){
 const wanted=terms(query);if(!wanted.size)return entries.slice(0,8);
 return entries.map((entry,index)=>{
  const lesson=terms(entry.lesson),conditions=terms(entry.conditions);
  let score=0;for(const term of wanted)score+=(lesson.has(term)?2:0)+(conditions.has(term)?1:0);
  return {entry,index,score};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,8).map(x=>x.entry);
}
