const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('td',{run:(k,x)=>ipcRenderer.invoke('action',k,x),listen:f=>ipcRenderer.on('state',(_,s)=>f(s))});