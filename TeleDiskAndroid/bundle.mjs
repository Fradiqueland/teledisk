import {createRequire} from 'node:module'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
const requireWeb=createRequire(new URL('../TeleDiskWeb/package.json',import.meta.url))
const {build}=requireWeb('esbuild')
const out=process.argv[2]||'out/assets'
const modules=resolve('../TeleDiskWeb/node_modules')
mkdirSync(out,{recursive:true})
const version=readFileSync('AndroidManifest.xml','utf8').match(/android:versionName="([^"]+)"/)[1]
const code=Number(readFileSync('AndroidManifest.xml','utf8').match(/android:versionCode="(\d+)"/)[1])
const revision=Number(process.env.TD_REVISION||0)
if(!Number.isSafeInteger(revision)||revision<0||revision>=code)throw Error('Invalid Android revision')
writeFileSync(out+'/build.json',JSON.stringify({version,code,revision}))
const result=await build({entryPoints:['ui/client.js'],bundle:true,format:'esm',target:'chrome120',
  nodePaths:[modules],outfile:out+'/client.js',minify:true,metafile:true,
  define:{__TD_CODE__:String(code),__TD_REVISION__:String(revision),'__TELEDISK_ANDROID__':'true','__TELEDISK_ANDROID_VERSION__':JSON.stringify(version)}})
for(const name of ['index.html','style.css'])copyFileSync('ui/'+name,out+'/'+name)
for(const name of ['mtcute.wasm','mtcute-simd.wasm'])copyFileSync(modules+'/@mtcute/wasm/'+name,out+'/'+name)
copyFileSync('res/drawable-nodpi/icon.png',out+'/icon.png')
copyFileSync(modules+'/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',out+'/inter.woff2')
const packages=new Set(['@fontsource-variable/inter','@mtcute/wasm'])
for(const dep of Object.keys(result.metafile.inputs)){
 const match=dep.match(/node_modules\x2f((?:@[^/]+\x2f)?[^/]+)/)
 if(match)packages.add(match[1])
}
const {readdirSync}=await import('node:fs')
const work=readFileSync('build.gradle','utf8').match(/work-runtime:([0-9.]+)/)[1]
const inventory={'AndroidX WorkManager':work}
let notices=readFileSync('../TeleDisk/NOTICE.txt','utf8').replace(/^TeleDisk .*/, 'TeleDisk Android '+version)
for(const name of packages){
 const dir=modules+'/'+name+'/'
 const pkg=JSON.parse(readFileSync(dir+'package.json'))
 inventory[name]=pkg.version
 const file=readdirSync(dir).find(f=>/^(license|licence|ofl)(\..+)?$/i.test(f))
 notices+='\n\n'+name+' '+pkg.version+' '+pkg.license+'\n'+(file?readFileSync(dir+file,'utf8'):pkg.homepage||'')
}
writeFileSync(out+'/licenses.txt',notices)
writeFileSync(out+'/components.json',JSON.stringify(inventory))
mkdirSync(out+'/assets',{recursive:true})
copyFileSync('../TeleDiskWeb/public_html/assets/antonio-fradique.webp',out+'/assets/antonio-fradique.webp')
copyFileSync('../TeleDiskWeb/src/creator.css',out+'/creator.css')
