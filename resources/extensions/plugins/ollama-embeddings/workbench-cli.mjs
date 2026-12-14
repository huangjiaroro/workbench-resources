import {readFileSync,writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {embed,probe} from './runtime.mjs';

const [command,...args]=process.argv.slice(2);
try{
  if(!command||['help','--help','-h'].includes(command)){
    console.log(JSON.stringify({usage:'node workbench-cli.mjs <probe|embed> --config FILE [--input FILE --output FILE --output-dir DIR]',input:{texts:['text'],inputType:'document | query'},output:{model:'model id',dimensions:'vector size',vectors:'one vector per text'}},null,2));
  }else{
    if(!['probe','embed'].includes(command))throw new Error('Unknown embeddings command');
    const options={};
    const allowed=command==='probe'?['--config']:['--config','--input','--output','--output-dir'];
    for(let i=0;i<args.length;i+=2){
      const key=args[i],value=args[i+1];
      if(!allowed.includes(key)||!value||value.startsWith('--')||options[key])throw new Error('Invalid embeddings arguments');
      options[key]=value;
    }
    if(!options['--config'])throw new Error('An explicitly selected configuration file is required');
    const config=JSON.parse(readFileSync(options['--config'],'utf8'));
    let result;
    if(command==='probe')result=await probe(config);
    else{
      if(!options['--input']||!options['--output'])throw new Error('Input and output files are required');
      if(options['--output-dir']&&!isAbsolute(options['--output-dir']))throw new Error('Output directory must be absolute');
      result=await embed(config,JSON.parse(readFileSync(options['--input'],'utf8')));
      writeFileSync(options['--output'],JSON.stringify(result));
    }
    console.log(JSON.stringify(result));
  }
}catch(error){console.error(error.message);process.exitCode=1;}
