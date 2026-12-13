let csrf='',sessionGeneration=0
export function endSession(){sessionGeneration++}
export async function api(action,data={}){
 const generation=sessionGeneration
 const r=await fetch('api.php?a='+encodeURIComponent(action),{
   method:action==='session'?'GET':'POST',cache:'no-store',credentials:'same-origin',
   headers:{'Content-Type':'application/json','X-CSRF':csrf},
   body:action==='session'?undefined:JSON.stringify(data)
 })
 const result=await r.json()
 // Ignore late responses from a previous account, including their CSRF token.
 if(generation!==sessionGeneration)throw Error('cancelled')
 if(result.csrf)csrf=result.csrf
 if(!result.ok)throw Error(result.error)
 return result
}
export const log=kind=>api('log',{kind}).catch(()=>{})
