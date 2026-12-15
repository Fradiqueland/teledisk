'use strict';
// An inventory of the shipped runtime, excluding dev tools and optional native modules.
const fs=require('node:fs'),path=require('node:path');
const pkg=require('../package.json'),lock=require('../package-lock.json');
const modules=Object.entries(lock.packages).filter(([key,p])=>key&&!p.dev&&!p.optional)
 .map(([key,p])=>[key.slice('node_modules/'.length),p.version]);
const inventory={Electron:pkg.devDependencies.electron,rclone:'1.76.1',WinFsp:'2.2.26323',...Object.fromEntries(modules)};
const dest=path.resolve(__dirname,'../src/components.json');
const text=JSON.stringify(inventory,null,2)+'\n';
if(process.argv.includes('--check')){
 if(fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n')!==text)throw Error('Refresh the component inventory with node build/components.cjs');
}else fs.writeFileSync(dest,text);
