import {createHash} from 'node:crypto';
export function activate(ctx){ctx.provide('local-document-inspector.managed',{document_inspect:(_,call)=>{
 const bytes=call.readInputAttachment();if(bytes.length>1024*1024||bytes.includes(0)||bytes.subarray(0,5).toString()==='%PDF-')throw Error('只支持 1 MiB 以内的 UTF-8 文档');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),lines=text.split(/\r?\n/),headings=[];
 for(const line of lines){const match=/^(#{1,6})\s+(.+)$/.exec(line);if(match&&headings.length<100)headings.push({level:match[1].length,text:match[2].trim().slice(0,180)});}
 return {sha256:createHash('sha256').update(bytes).digest('hex'),lineCount:lines.length,characterCount:[...text].length,wordCount:(text.match(/[\p{L}\p{N}]+/gu)??[]).length,headings};
}});}
