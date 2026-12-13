'use strict';
// Repeat the same release checks from clean test sessions and stop on any failure.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),version=require('../package.json').version,os=require('node:os');
const release=path.resolve(process.env.TD_DIST||path.join(root,'..','Distribuicao','TeleDisk-'+version));
const report={version,started:new Date().toISOString(),platform:process.platform,node:process.version,cycles:[]};
const save=()=>{if(process.env.TD_REPORT)fs.writeFileSync(process.env.TD_REPORT,JSON.stringify(report,null,2))};
const scripts=['main.js','preload.js',...['src','renderer','tests'].flatMap(d=>fs.readdirSync(path.join(root,d)).filter(n=>/\.c?js$/.test(n)).map(n=>d+'/'+n))].sort();
const tests=scripts.filter(n=>n.endsWith('.test.js'));
function syntax(){
 const h=crypto.createHash('sha256');
 for(const f of [...scripts,'renderer/index.html','renderer/style.css','renderer/files.css','package.json','package-lock.json','updates.json']){
   const body=fs.readFileSync(path.join(root,f),'utf8');
   if(f.endsWith('js'))new vm.Script(body,{filename:f});if(f.endsWith('.json'))JSON.parse(body);
   h.update(f+'\0'+body+'\0');
 }
 return h.digest('hex')
}
function job(name,cmd,args,env={}){
 return new Promise((resolve,reject)=>{
  let log='';const p=spawn(cmd,args,{cwd:root,windowsHide:true,env:{...process.env,...env},timeout:150000,stdio:['ignore','pipe','pipe']});
  for(const stream of [p.stdout,p.stderr]){stream.setEncoding('utf8');stream.on('data',s=>log+=s)}
  p.on('error',reject);p.on('close',(code,signal)=>{
    if(code!==0)return reject(Error(name+' ('+(signal||code)+')\n'+log.slice(-9000)));
    if(name==='node'){
      const passed=Number(log.match(/# pass (\d+)/)?.[1]);
      if(!passed||!/# fail 0\b/.test(log)||!/# skipped 0\b/.test(log)||!/# cancelled 0\b/.test(log))return reject(Error(log.slice(-1500)));
      resolve({name,passed});return
    }
    resolve({name,summary:log.trim().slice(-400)||'exit 0'})
  })
 })
}
async function main(){
 report.sourceSHA256=syntax();
 for(let n=1;n<=10;n++){
   if(syntax()!==report.sourceSHA256)throw Error('O código foi alterado durante os testes.');
   const t=Date.now(),jobs=[job('node',process.execPath,['--test','--test-reporter=tap',...tests]),job('interface',process.execPath,['tests/interface.cjs']),job('files',process.execPath,['tests/files-ui.cjs'])];
   if(process.platform==='win32'){
     jobs.push(job('installer',process.env.PYTHON||'python',['-B','tests/test_installer.py']));
     const rclone=process.env.TD_RCLONE||path.join(release,'resources','vendor','rclone.exe');
     jobs.push(job('rclone',process.execPath,['tests/rclone.cjs'],{TD_RCLONE:rclone}));
     const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'td-run-'));
     jobs.push(job('electron',path.join(release,'TeleDisk.exe'),['--test-interface'],{TEMP:scratch,TMP:scratch}).finally(()=>{
       if(path.dirname(scratch)===path.resolve(os.tmpdir())&&/^td-run-[a-zA-Z0-9]{6}$/.test(path.basename(scratch)))fs.rmSync(scratch,{recursive:true,force:true,maxRetries:5})
     }))
   }
   const results=await Promise.allSettled(jobs);
   const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason.message);
   const cycle={n,passed:errors.length===0,ms:Date.now()-t,checks:results.filter(r=>r.status==='fulfilled').map(r=>r.value),errors};
   report.cycles.push(cycle);save();console.log(n+'/10',cycle.passed?'PASS':'FAIL',cycle.ms);
   if(errors.length)throw Error(errors.join('\n'));
 }
 if(syntax()!==report.sourceSHA256)throw Error('Código alterado.');
 report.finished=new Date().toISOString();report.passed=true;save()
}
main().catch(e=>{console.error(e);process.exitCode=1});