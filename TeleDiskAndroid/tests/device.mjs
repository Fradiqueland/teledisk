// Bundle the real UI with an in-memory Telegram transport only in the emulator fixture.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const {build}=createRequire(new URL('../../TeleDiskWeb/package.json',import.meta.url))('esbuild')
await build({entryPoints:['ui/client.js'],bundle:true,format:'esm',target:'chrome120',
  nodePaths:[resolve('../TeleDiskWeb/node_modules')],outfile:process.argv[2]+'/assets/client.js',
  define:{__TELEDISK_ANDROID_VERSION__:'"emulator"'},
  plugins:[{name:'fixture',setup(b){
    b.onLoad({filter:/\/src\/telegram\.js$/},()=>({contents:readFileSync('tests/remote.js','utf8')}))
  }}]})
