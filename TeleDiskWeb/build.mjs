import {build} from 'esbuild'
import {unlinkSync,readFileSync,writeFileSync,copyFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs'
import {chromium} from 'playwright'
const out='public_html/assets'
copyFileSync('src/creator.css',out+'/creator.css')
// Build the identical link list and renderer for Electron when both projects are present.
if(existsSync('../TeleDisk/renderer/index.html')){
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
let notice='TeleDisk Web • Third-party components\nPHPMailer v7.5.0 • LGPL 2.1 • private/mailer/LICENSE\n'
for(const p of [...packages].sort()){
 const dir='node_modules/'+p+'/',pkg=JSON.parse(readFileSync(dir+'package.json'))
 const lic=readdirSync(dir).find(f=>/^(license|licence|ofl)(\..+)?$/i.test(f))
 notice+='\n\n'+p+' '+pkg.version+' • '+pkg.license+'\n'+(lic?readFileSync(dir+lic,'utf8'):String(pkg.homepage||pkg.repository?.url||''))
}
writeFileSync(out+'/licenses.txt',notice)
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
