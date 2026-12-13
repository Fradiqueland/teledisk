import {spawn,execFileSync} from 'node:child_process'
import {writeFileSync,readFileSync,appendFileSync,existsSync,rmSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {join,resolve,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {createServer} from 'node:net'
const base=process.env.MARIADB_HOME
if(!base)throw Error('MARIADB_HOME required')
const bin=name=>join(base,'bin',name+'.exe')
const data=join(tmpdir(),'tdweb-maria-'+randomBytes(10).toString('hex'))
const tcp=createServer();await new Promise(r=>tcp.listen(0,'127.0.0.1',r))
const port=tcp.address().port;await new Promise(r=>tcp.close(r))
const opts=['--no-defaults','--host=127.0.0.1','--port='+port,'--user=root','--connect-timeout=2']
const pass=randomBytes(14).toString('hex')
const env={...process.env,MYSQL_PWD:pass,TD_TEST_MYSQL_PORT:String(port),TD_TEST_MYSQL_PASS:pass}
const run=(file,args,timeout=15000)=>execFileSync(file,args,{env,timeout,windowsHide:true,stdio:['ignore','pipe','pipe']})
const log=s=>{console.log(s);appendFileSync('maria-test.log',s+'\n')}
writeFileSync('maria-test.log','')
let db,online=false,err=''
try{
 log('Creating temporary database')
 run(bin('mariadb-install-db'),['--datadir='+data,'--port='+port,'--password='+pass,'--silent'],30000)
 log('Starting local MariaDB')
 db=spawn(bin('mariadbd'),['--no-defaults','--basedir='+base,'--datadir='+data,'--port='+port,'--bind-address=127.0.0.1','--skip-log-bin','--innodb-buffer-pool-size=32M','--console'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
 db.stderr.on('data',d=>err+=d)
 for(let i=0;i<30&&db.exitCode===null;i++){
   await wait(400)
   try{run(bin('mariadb-admin'),[...opts,'ping'],3500);online=true;break}catch{}
 }
 if(!online)throw Error('Database unavailable')
 log(String(run(bin('mariadb'),[...opts,'-e','CREATE DATABASE tdtest CHARACTER SET utf8mb4; SELECT VERSION();'])))
 log(String(run(process.execPath,['tests/ui.mjs'],115000)))
 log('PASS')
}catch(e){log([e.code,e.status,e.stdout,e.stderr,err.slice(-1200)].join(' ').replaceAll(pass,'[hidden]'));process.exitCode=1}
finally{
 if(db&&db.exitCode===null){
  if(online)try{run(bin('mariadb-admin'),[...opts,'shutdown'])}catch{}
  for(let i=0;i<20&&db.exitCode===null;i++)await wait(200)
  if(db.exitCode===null){db.kill();await wait(500)}
 }
 if(dirname(data)===resolve(tmpdir())&&/tdweb-maria-[a-f0-9]{20}$/.test(data)&&existsSync(data))rmSync(data,{force:true,recursive:true,maxRetries:3})
}
