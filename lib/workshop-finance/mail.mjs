import {createHmac,timingSafeEqual} from 'node:crypto';
import {renderTemplate} from '../email/render-template.mjs';
export const origin='https://app.playbookseriesinc.org';
export const isId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export function invitation(id,key){
 if(!isId(id)||!/^([a-f0-9]{64})$/.test(key))throw Error('Unavailable');
 return id+'.'+createHmac('sha256',key).update('workshop/invite/'+id).digest('hex')
}
export function guestId(token,key){
 const id=String(token).split('.')[0];
 if(!isId(id)||!/^[-a-f0-9]{36}\.[0-9a-f]{64}$/.test(token)||
  !timingSafeEqual(Buffer.from(token),Buffer.from(invitation(id,key))))throw Error('Unavailable');
 return id
}
export async function dispatch({id,event},command,env,send){
 if(!['invited','received','approved','declined','completed'].includes(event)||!isId(id))throw Error('Unavailable');
 if(env.WORKSHOP_MAIL!=='enabled'||!env.SMTP_HOST||!env.SMTP_USER||!env.SMTP_PASS)return 'queued';
 const contact=await command('claim',{id,event});
 let result='unknown';
 try{
  if(!/^[^\s@<>;,]+@[^\s@<>;,]+$/.test(contact.email))throw Error('Invalid address');
  const offerLink=event==='invited'?origin+'/workshop-offer#'+invitation(id,env.WORKSHOP_FINANCE_KEY):undefined;
  const {subject,html,text}=renderTemplate('workshop.'+event,{...contact,offerLink},false);
  const sent=await send({subject,text,html:html.replace('cid:playbook-mark',origin+'/brand/playbook-logo.png'),
   to:contact.email,fromType:'onboarding',replyToType:'support',messageId:'<workshop-'+id+'-'+event+'@playbookseriesinc.org>'});
  if(sent.accepted?.length===1&&sent.accepted[0]===contact.email&&!sent.rejected?.length)result='accepted'
 }catch{/* Ambiguous SMTP failures require manual reconciliation, never automatic replay. */}
 await command('finish',{id,event,result});
 return result
}
