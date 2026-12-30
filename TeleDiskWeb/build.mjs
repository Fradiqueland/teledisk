import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {unlinkSync,readFileSync,writeFileSync,copyFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs'
import {chromium} from 'playwright'
const out='public_html/assets'
copyFileSync('src/creator.css',out+'/creator.css')
// Build the identical link list and renderer for Electron when both projects are present.
if(process.env.TD_BUILD_DESKTOP==='1'&&existsSync('../TeleDisk/renderer/index.html')){
 await build({entryPoints:['src/creator.js'],platform:'browser',target:'es2022',format:'iife',globalName:'TeleDiskCreator',minify:true,bundle:true,outfile:'../TeleDisk/renderer/creator.js',footer:{js:'if(typeof module!=="undefined")module.exports=TeleDiskCreator;'}})
 copyFileSync('src/creator.css','../TeleDisk/renderer/creator.css')
}
const previous=existsSync('outputs.json')?JSON.parse(readFileSync('outputs.json')):[]
const metafile=await build({entryPoints:['src/app.js'],platform:'browser',target:'es2022',format:'esm',minify:true,bundle:true,metafile:true,splitting:true,chunkNames:'bundle-[hash]',outdir:out,legalComments:'inline'})
for(const f of ['mtcute.wasm','mtcute-simd.wasm'])copyFileSync('node_modules/@mtcute/wasm/'+f,out+'/'+f)
for(const subset of ['latin','latin-ext','cyrillic'])copyFileSync('node_modules/@fontsource-variable/inter/files/inter-'+subset+'-wght-normal.woff2',out+'/'+subset+'.woff2')
const packages=new Set(['@fontsource-variable/inter','@mtcute/wasm'])
for(const name of Object.keys(metafile.metafile.inputs)){
 const pkg=name.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]
 if(pkg)packages.add(pkg)
}
const mailer=readFileSync('private/mailer/PHPMailer.php','utf8').match(/const VERSION = '([0-9.]+)'/)[1]
const inventory={PHPMailer:mailer}
let notice='TeleDisk Web • Third-party components\nPHPMailer v'+mailer+' • LGPL 2.1 • private/mailer/LICENSE\n'
for(const p of [...packages].sort()){
 const dir='node_modules/'+p+'/',pkg=JSON.parse(readFileSync(dir+'package.json'))
 inventory[p]=pkg.version
 const lic=readdirSync(dir).find(f=>/^(license|licence|ofl)(\..+)?$/i.test(f))
 notice+='\n\n'+p+' '+pkg.version+' • '+pkg.license+'\n'+(lic?readFileSync(dir+lic,'utf8'):String(pkg.homepage||pkg.repository?.url||''))
}
writeFileSync(out+'/licenses.txt',notice.replace(/[ \t]+$/gm,''))
const components=Object.fromEntries(Object.entries(inventory).sort())
const exe=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch(existsSync(exe)?{executablePath:exe}:{})
try{
 const page=await browser.newPage()
 for(const size of [192,512]){
   const svg=readFileSync(out+'/icon.svg','utf8').replace('viewBox=', 'width="'+size+'" height="'+size+'" viewBox=')
   await page.setContent('<body style="margin:0">'+svg+'</body>')
   await page.locator('svg').screenshot({path:out+'/icon-'+size+'.png',omitBackground:true})
 }
}finally{await browser.close()}
for(const name of previous)if(/^public_html\/assets\/bundle-[A-Z0-9]{8}\.js$/.test(name)&&!(name in metafile.metafile.outputs)&&existsSync(name))unlinkSync(name)
writeFileSync('outputs.json',JSON.stringify(Object.keys(metafile.metafile.outputs)))
console.log('TeleDisk Web compiled',Object.keys(metafile.metafile.outputs))
// The same inputs produce the same public revision. Cache keys change on dependency updates.
const version=JSON.parse(readFileSync('package.json')).version
const base='beta'+version.split('.').at(-1)
const index=readFileSync('public_html/index.php','utf8').replace(/beta15(?:-[a-f0-9]{16})?/g,base)
const digest=createHash('sha256').update(version).update(index).update(JSON.stringify(components))
for(const f of [...Object.keys(metafile.metafile.outputs),'public_html/api.php','public_html/sw.js','private/core.php',
  ...['style.css','creator.css','mtcute.wasm','mtcute-simd.wasm','latin.woff2','latin-ext.woff2','cyrillic.woff2'].map(n=>out+'/'+n),
  ...['PHPMailer.php','SMTP.php','Exception.php'].map(n=>'private/mailer/'+n)].sort())digest.update(f).update(readFileSync(f))
const id=digest.digest('hex').slice(0,16)
writeFileSync(out+'/release.json',JSON.stringify({version,id,components},null,2)+'\n')
writeFileSync('public_html/index.php',index.replaceAll(base,base+'-'+id))
