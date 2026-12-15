import {statement} from '../../../lib/email/annual.mjs';
import {contacts,entries} from './annual-fixture.mjs';
import {download} from './pdf.mjs';
import {templates} from '../../../lib/email/catalog.mjs';
import {example,renderTemplate} from '../../../lib/email/render-template.mjs';
export const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function showMail(node,event,data){
 const message=renderTemplate(event,data);
 const id=event==='letter.sealed'?'scholar-vault-seal':'playbook-mark';
 node.innerHTML='<p><b>Subject</b> · '+escape(message.subject)+'</p>'+message.html.replace('cid:'+id,window.marks[id]);
 const a=node.querySelector('a');
 if(a&&data.offerLink){a.target='_blank';a.rel='noreferrer noopener'}
 return message
}
let selected=templates[0].event,query='',group='';
export function library(main){
 main.innerHTML='<small>Communications · Drafts only</small><h1>Email library</h1><p>Choose a situation to see its suggested wording and release conditions. Sample previews cannot send messages.</p><div class="work"><label>Search templates<input type="search" id="searchMail"></label><label>Category<select id="category"><option value="">All categories</option>'+[...new Set(templates.map(t=>t.category))].map(t=>'<option>'+escape(t)+'</option>').join('')+'</select></label><label id="hits"></label><select aria-label="Template" id="which"></select><div id="metadata"></div><div id="message"></div></div>';
 const find=id=>main.querySelector('#'+id);
 find('searchMail').value=query;find('category').value=group;
 function update(){
  const found=templates.filter(t=>(!group||t.category===group)&&[t.subject,t.event,t.category,t.audience,t.body].join(' ').toLowerCase().includes(query.toLowerCase()));
  find('hits').textContent=found.length+' of '+templates.length+' templates';
  find('which').innerHTML=found.map(t=>'<option value="'+t.event+'">'+escape(t.subject.replace('{title}',example.title))+'</option>').join('');
  const t=found.find(t=>t.event===selected)||found[0];
  if(!t){find('metadata').textContent='Try another search.';find('message').replaceChildren();return}
  selected=t.event;find('which').value=selected;
  find('metadata').innerHTML='<section class="task"><b>'+escape(t.audience)+'</b> · '+t.event+' · v'+t.version+'<p>'+escape(t.guard)+'</p>Mailbox · '+t.replyToType+' · Automatic delivery off</section>';
  if(t.event.startsWith('statement.')){
   const record=statement({contact:contacts[0],entries,year:2026,asOf:t.event==='statement.annual'?'2026-12-30':'2027-01-01'});
   showMail(find('message'),t.event,record);
   const button=document.createElement('button');
   button.id='annualPdf';button.textContent='Download attached statement (PDF)';
   button.onclick=()=>download(button,'Workshop statement',record.sections,'Fictional accounting example');
   find('message').append(button)
  }else showMail(find('message'),t.event,example);
  const link=find('message').querySelector('a');
  if(link)link.onclick=e=>{e.preventDefault();document.querySelector('#tab-2').click()}
 }
 find('searchMail').oninput=e=>{query=e.target.value;update()};
 find('category').onchange=e=>{group=e.target.value;update()};
 find('which').onchange=e=>{selected=e.target.value;update()};
 update()
}
