import {templates} from './catalog.mjs';
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const clean=value=>String(value??'').replace(/[\u0000-\u001F\u007F]/g,' ').trim();
export const example=Object.freeze({name:'Cypress district 6',workshop:'College Credit in High School',audience:'students and caregivers',goal:'prepare questions for their counselor about college credit',org:'Cypress Family Center',title:'Family Money Night',date:'2027-05-15',count:2,period:'2026 through December 30',net:'$300.00'});
export function renderTemplate(event,data={},test=true){
 const item=templates.find(t=>t.event===event);
 if(!item)throw Error('Unknown email template');
 const workshop=event.startsWith('workshop.');
 const fill=str=>str.replace(/\{(title|period|net|name|goal|audience|workshop)\}/g,(_,key)=>clean(data[key])||'['+key+']');
 const subject=(test?'[TEST] ':'')+fill(item.subject);
 const greeting=event==='district.intro'?'Hello '+clean(data.name)+' team,':workshop?'Hello '+(clean(data.org)||'[Organization]')+',':'Hello,';
 const body=fill(item.body),next=fill(item.next)+(!test&&event==='workshop.invited'?' This link expires in seven days. Please keep it private.':'');
 const date=/^\d{4}-\d\d-\d\d$/.test(data.date)&&Number.isFinite(Date.parse(data.date))?new Date(data.date).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}):'[First date]';
 const count=Number(data.count),series=Number.isSafeInteger(count)&&count>0?count+(count===1?' workshop':' workshops'):'[Workshop count]';
 const facts=workshop?[clean(data.title)||'[Workshop]',date+'   ·   '+series]:[];
 const notice='Practice only. Use fictional details. No payment or booking will be made.';
 const invite=event==='workshop.invited';
 const url=invite?data.offerLink||'#practice-offer':'';
 if(invite&&test&&url!=='#practice-offer'&&!/^http:\/\/127\.0\.0\.1:\d+\/offer#[a-f0-9]{48}$/.test(url))throw Error('Unapproved offer destination');
 if(invite&&!test&&!/^https:\/\/app\.playbookseriesinc\.org\/workshop-offer#[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(url))throw Error('Production offer destination unavailable');
 const text=[test?notice:'','PLAYBOOK SERIES INC.   /   '+item.category,item.headline,greeting,body,...facts,next,invite?'Submit your offer — '+url:'','With appreciation,\nThe Playbook Series Inc. team'].filter(Boolean).join('\n\n');
 const html=`<div style="background:#edf2f6;padding:14px 6px;color:#122e48;font-family:Arial,Helvetica,sans-serif;line-height:1.55;text-align:left;overflow-wrap:anywhere">
 <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:auto;background:white;border:1px solid #d5e0e9;border-radius:18px;overflow:hidden;border-collapse:separate">
 <tr><td style="padding:23px 22px;background:#0c243f;border-radius:17px 17px 0 0;border-bottom:5px solid #ff8b39">
 <table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="76"><img width="${event==="letter.sealed"?68:46}" height="68" style="display:block;background:white;border-radius:5px" src="cid:${event==="letter.sealed"?"scholar-vault-seal":"playbook-mark"}" alt="Playbook"></td><td style="font:bold 18px Arial;color:white">Playbook Series Inc.<br><span style="font:bold 11px Arial;color:#ffc28d;letter-spacing:1.5px;text-transform:uppercase">${safe(item.category)}</span></td></tr></table>
 <div style="font:bold 31px/1.14 Arial;letter-spacing:-0.7px;color:#fff;margin-top:24px">${safe(item.headline)}</div></td></tr>
 <tr><td style="padding:22px;font:16px/1.6 Arial;color:#20384f">
 ${test?'<div style="font:13px/1.5 Arial;background:#fff3e6;border-left:3px solid #ec7624;color:#893e0b;padding:10px;margin-bottom:22px"><b>TEST EMAIL</b><br>'+safe(notice)+'</div>':''}
 <b>${safe(greeting)}</b><p style="margin:10px 0 20px">${safe(body)}</p>
 ${facts.length?'<div style="padding:18px;background:#eaf6f3;border-radius:12px;color:#085b51"><div style="font:bold 11px Arial;letter-spacing:1.4px">WORKSHOP DETAILS</div><div style="font:bold 21px/1.3 Arial;margin:6px 0">'+safe(facts[0])+'</div>'+safe(facts[1])+'</div>':''}
 <p style="margin:22px 0 7px;color:#a24310;font:bold 12px Arial;letter-spacing:1.4px">NEXT STEP</p>
 ${safe(next)}
 ${invite?'<div style="padding:20px 0"><a style="display:inline-block;padding:14px 19px;background:#0a5e51;color:white;font:bold 16px Arial;text-decoration:none;border-radius:10px" href="'+safe(url)+'">Submit your offer →</a></div>':''}<p style="margin:22px 0 0">With appreciation,<br><b>The Playbook Series Inc. team</b></p></td></tr>
 <tr><td style="padding:15px 22px;color:#526781;background:#f6f8fb;font:13px/1.5 Arial;border-radius:0 0 18px 18px">Playbook Series Inc. &nbsp; • &nbsp; Learning together</td></tr></table></div>`;
 return {subject,html,text,replyToType:item.replyToType}
}
