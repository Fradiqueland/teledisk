import {languages} from './i18n.js'
import {esc,T,btn,field,check,opt,submit,date,lang} from './view.js'
export function adminPage(d,page){
 const s=d.options
 return `<section class="panel"><h2>${T('accounts')} · ${Number(d.count)}</h2>
 ${d.users.map(u=>`<form data-form="member" class="member"><span>${esc(u.email)}<small>#${u.id} · ${date(u.created*1000)}</small></span>${u.role==='admin'?'<b>'+T('admin')+'</b>':`<input type="hidden" name="id" value="${u.id}">${opt('plan',[['free',T('free')],['premium','Premium']],u.plan)}${opt('state',[['active',T('active')],['blocked',T('blocked')],['pending',T('pending')]],u.state)}${submit()}`}</form>`).join('')}
 <div class="bar">${page?btn('adminPage','back','back','square',page-1):''}${(page+1)*50<d.count?btn('adminPage','nextPage','next','',page+1):''}</div></section>
 <form data-form="options" class="panel stack"><h2>${T('settings')}</h2>
 ${check('register',T('register'),s.register)}${check('verify',T('verify'),s.verify)}
 <h3>${T('language')}</h3><div class="choices">${Object.entries(languages).map(([k,l])=>check('l_'+k,l,s.langs.includes(k))).join('')}</div>
 <h3>${T('telegramSpace')}</h3><p>${T('quotaHelp')}</p>
 <div class="grid2">${field('telegramFreeMiB',T('free')+' · MiB','number',s.telegramFreeMiB,'min="0" max="2147483647" step="1" required')}${field('telegramPremiumMiB','Premium · MiB','number',s.telegramPremiumMiB,'min="0" max="2147483647" step="1" required')}</div>
 <h3>Telegram API</h3><p>${T('apiNote')}</p>
 <div class="grid2">${field('apiId','API ID','number',s.apiId,'min="0" max="2147483647" required')}${field('apiHash','API hash','password',s.apiHash,'autocomplete="off" maxlength="32"')}</div>
 <h3>SMTP</h3><div class="grid2">${field('from',T('sender'),'email',s.from)}${field('host',T('smtpHost'),'text',s.host,'autocomplete="off"')}${field('username','SMTP · '+T('login'),'text',s.username,'autocomplete="off"')}${field('smtp','SMTP · '+T('password'),'password','','autocomplete="new-password" placeholder="'+(d.hasSmtp?'••••••••':'')+'"')}${opt('port',[[587,'587 · STARTTLS'],[465,'465 · TLS'],[2525,'2525 · STARTTLS']],s.port)}${check('clearSmtp',T('mailClear'),false)}</div>
 <div class="bar">${submit()}${btn('mailtest','SMTP · '+T('test'),'email')}</div></form>
 <section class="panel" id="web-updates"><h2>${T('webHistory')}</h2>
 <p dir="ltr">TeleDisk Web · ${esc(d.webRelease?.version||'')} · ${esc(d.webRelease?.id||'')}</p>
 <details><summary>${T('webLibraries')}</summary><div class="bar" dir="ltr">${Object.entries(d.webRelease?.components||{}).map(([k,v])=>`<span class="pill">${esc(k)} ${esc(v)}</span>`).join('')}</div></details>
 ${(d.webHistory||[]).map(e=>`<div class="member"><span>${esc(date(e.time*1000))} · ${T(e.status==='rollback'?'webRollback':'webApplied')}<small dir="ltr">${esc(e.version)} · ${esc(e.id)}</small></span><span dir="ltr">${esc((e.changes||[]).join(' · '))}</span></div>`).join('')}</section>
 <section class="panel"><h2>${T('stats')} · 30 ${T('days').toLowerCase()}</h2><div class="bar">${d.stats.map(e=>`<span class="pill">${esc(e.kind)} · ${e.total}</span>`).join('')}</div>
 ${d.events.map(e=>`<div class="member"><span>${esc(e.kind)}</span><span>#${e.uid}</span><small>${esc(new Date(e.at_time*1000).toLocaleString(lang))}</small></div>`).join('')}</section>`
}
