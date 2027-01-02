import {shell} from './views.mjs';
import {escape as e,ROLES,EDITIONS,ORGS,SIGNUP,APP,HOME} from './core.mjs';
export const ACCOUNT_KINDS=Object.freeze(['contributor','institution','referral']);
const LABELS=Object.freeze({contributor:'Contributor submissions',institution:'School & team requests',referral:'Contributor referrals'});
const DOCS=Object.freeze({
 contributor:'https://playbookseriesinc.org/PB-01_Contributor_Guidelines_v1_2.pdf',
 program:'https://playbookseriesinc.org/PB-02_School_Team_Program_Overview_v1_2.pdf',
 registration:'https://playbookseriesinc.org/PB-03_App_Registration_Access_Guide_v1_2.pdf'
});
const DOC_LABELS=Object.freeze({contributor:'Contributor Guidelines (PDF)',program:'School & Team Program Overview (PDF)',registration:'App Registration & Access Guide (PDF)'});
export function validKind(value){return ACCOUNT_KINDS.includes(value)?value:'contributor'}
export function publicDocument(packet){return Object.hasOwn(DOCS,packet)?DOCS[packet]:null}
const packetKeys=kind=>kind==='institution'?['program','registration']:['contributor'];
function docs(kind){return packetKeys(kind).map(id=>'<div class="doc"><span class="pdf">PDF</span><div><b>'+e(DOC_LABELS[id])+'</b><p class="small">Public information guide</p></div><a class="btn secondary" href="'+DOCS[id]+'">Open PDF</a></div>').join('')}
const hero=(eyebrow,title,sub)=>'<section class="hero"><div class="wrap"><div class="eyebrow">'+e(eyebrow)+'</div><h1>'+e(title)+'</h1><p>'+e(sub)+'</p></div></section>';
const section=(html)=>'<section class="main"><div class="wrap">'+html+'</div></section>';
const tabs=(kind)=>'<div class="grid" aria-label="Request types">'+ACCOUNT_KINDS.map((k,i)=>'<a class="card kind" href="/request-center?kind='+k+'" aria-current="'+String(k===kind)+'"><span class="num">0'+(i+1)+'</span><b>'+e(LABELS[k])+'</b></a>').join('')+'</div>';
const check=(name,copy)=>'<label class="check"><input name="'+name+'" type="checkbox" value="yes" required><span>'+e(copy)+'</span></label>';
const input=(name,label,max)=>'<label for="'+name+'">'+e(label)+'</label><input id="'+name+'" name="'+name+'" maxlength="'+max+'" required>';
const select=(name,label,options)=>'<label for="'+name+'">'+e(label)+'</label><select id="'+name+'" name="'+name+'" required><option value="">Choose one</option>'+options.map(s=>'<option value="'+e(s)+'">'+e(s)+'</option>').join('')+'</select>';
const note=(label)=>'<label for="note">'+e(label)+'</label><textarea id="note" name="note" maxlength="1000"></textarea><p class="small">Do not include student records, private contact information or confidential documents.</p>';
const next=(kind)=>kind==='contributor'?'<a class="btn" href="/request-center/contributor">Open contributor workspace</a>':kind==='institution'?'<a class="btn" href="'+APP+'/">Continue to The Playbook app</a>':'<a class="btn secondary" href="/request-center?kind=referral">Make another referral</a>';
const materials=kind=>'<aside class="card"><div class="eyebrow">Your materials</div><h2>Read. Download. Run your play.</h2>'+docs(kind)+'<p>No correspondence email is sent. Registration and access remain governed by the existing Playbook app.</p></aside>';
/** @param {string} kind @param {{closed?:boolean,error?:string}} opts */
export function accountLoginPage(kind,{closed=false,error=''}={}){
 kind=validKind(kind);
 return shell('Playbook correspondence',hero('01 / CONNECT WITH PLAYBOOK','Your next play starts here.',closed?'Online intake is paused. The public guides remain available.':'Sign in with your verified Playbook account to submit or track a request. No email client is required.')+
 section(tabs(kind)+'<div class="split"><div class="card"><h2>'+e(LABELS[kind])+'</h2>'+(error?'<p class="notice" role="alert">'+e(error)+'</p>':'')+
 (closed?'<p>Private submissions are not accepting records at this time. Do not send personal information here.</p>':'<p>Use your existing account. If you are new, register under your actual role. Sign-in opens in a new tab; return here afterward and select Continue.</p><div class="actions"><a class="btn" target="_blank" rel="noopener noreferrer" href="'+APP+'/login">Sign in</a><a class="btn secondary" target="_blank" rel="noopener noreferrer" href="'+SIGNUP+'">Register on The Playbook</a><a class="btn secondary" href="/request-center/account?kind='+kind+'">Continue after signing in</a></div>')+
 '</div>'+materials(kind)+'</div>'));
}
/** @param {Record<string,unknown>[]} entries */
function history(entries){
 return '<section><h2 style="margin-bottom:12px">My requests ('+entries.length+')</h2><div class="stack">'+(entries.length?entries.map(r=>'<article class="card"><div class="status">'+e(String(r.status||'received').replaceAll('_',' '))+'</div><h3>'+e(LABELS[String(r.kind)]||'Request')+'</h3><p>'+e(r.organization||r.referralName||r.edition||'')+'</p><p class="small">Reference: '+e(r.id)+'<br>Submitted: '+e(String(r.createdAt||'').slice(0,10))+'</p></article>').join(''):'<p>No requests recorded yet.</p>')+'</div></section>';
}
/** @param {string} kind @param {{entries?:Record<string,unknown>[],error?:string,notice?:string,receipt?:Record<string,unknown>,staff?:boolean}} opts */
export function accountRequestPage(kind,{entries=[],error='',notice='',receipt={},staff=false}={}){
 kind=validKind(kind);
 const extra=kind==='contributor'?select('role','Athletic or professional background',ROLES)+select('edition','Which edition?',EDITIONS):
 kind==='institution'?input('organization','School, team or organization',150)+select('organizationKind','Organization type',ORGS)+select('role','Your actual role',ROLES)+note('What would you like to explore? (optional)'):
 input('referralName','Name of recommended contributor',100)+input('referralRole','Athletic or professional background',100)+note('Public professional context or introduction plan (optional)')+check('referralPermission','I have permission to share this person’s name and professional context with Playbook. I am not submitting their private contact details.');
 const form='<form method="post" action="/request-center"><input type="hidden" name="kind" value="'+kind+'">'+input('name','Your name',100)+extra+
 check('adult','I am 18 or older and am submitting for myself or as an authorized adult representative.')+
 check('requested','I agree that Playbook may record and review this request. This does not grant publication rights or student access.')+
 '<div class="hidden" aria-hidden="true"><label>Leave blank<input name="website" tabindex="-1" autocomplete="off"></label></div><button>Record request</button></form>';
 const saved=receipt.id?'<div class="notice" role="status"><b>Request recorded.</b><p>Reference: '+e(receipt.id)+'</p><p>Download the resources or continue below. Track your request in My requests. No email was sent.</p>'+next(kind)+'</div>':'';
 const intro=kind==='contributor'?'For the readers ages 11–17. Volume I response target: February 1, 2027. Request guidelines or open your private letter workspace.':kind==='institution'?'Submit a request for your organization, view both guides, and track the current staff review status.': 'Recommend an athlete, coach, scout or mentor for Volume I or a future edition. Staff will review the referral; no third party is automatically contacted.';
 return shell('Playbook correspondence',hero('02 / YOUR REQUEST','Make your next play.',intro)+section(tabs(kind)+'<div class="split"><div class="card"><h2>'+e(LABELS[kind])+'</h2>'+saved+(error?'<div role="alert" class="notice">'+e(error)+'</div>':'')+(notice?'<div role="status" class="notice">'+e(notice)+'</div>':'')+(kind==='contributor'?'<div class="actions" style="margin-bottom:15px">'+next(kind)+'</div><p>Already ready to submit? Open the workspace above. Use this form to record your interest.</p>':'')+form+'</div>'+materials(kind)+'</div>'+history(entries)+(staff?'<div class="actions"><a class="btn secondary" href="/admin/correspondence">Open private staff queue</a></div>':'')),{staff});
}
