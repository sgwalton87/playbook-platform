// Fictional staff sessions only. Partner pages never receive this store.
export function notebook(){
 const rows=new Map();
 return ({account,body},author='Practice staff')=>{
  if(typeof account!=='string'||!account.trim()||account.length>250)throw Error('Missing account');
  const current=rows.get(account)??[];
  if(body!==undefined){
   if(typeof body!=='string'||!body.trim()||body.length>500)throw Error('Check the note');
   current.unshift({body:body.trim(),at:new Date().toISOString(),author});
   rows.set(account,current)
  }
  return current.slice()
 }
}
const offline=notebook();
const token=locationToken();
function locationToken(){
 if(typeof location!=='undefined'&&location.hostname==='127.0.0.1'&&/^#host=[a-f0-9]{48}$/.test(location.hash))return location.hash.slice(6)
}
export function notes(main,account,label){
 const section=document.createElement('section');
 section.className='task';
 section.innerHTML='<h2>Account notes</h2><strong></strong><p>Staff practice only · Fictional details only. Notes last until '+(token?'the local server stops':'you reload')+'.</p><label>What happened and who follows up next?<textarea id="handoff" rows="3" maxlength="500" style="display:block;width:100%;box-sizing:border-box;font:inherit;padding:10px;border-radius:8px"></textarea></label><button type="button" id="saveNote">Save note</button><p role="status"></p><div style="white-space:pre-wrap;overflow-wrap:anywhere"></div>';
 section.querySelector('strong').textContent=label;
 main.append(section);
 const input=section.querySelector('textarea'),button=section.querySelector('button'),status=section.querySelector('[role=status]'),list=section.querySelector('div');
 async function update(body){
  button.disabled=true;
  try{
   const data={account,body};
   let rows;
   if(token){
    const res=await fetch('/notes',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(!res.ok)throw Error();
    rows=await res.json()
   }else rows=offline(data);
   list.replaceChildren();
   for(const row of rows){
    const item=document.createElement('p');
    item.textContent=row.author+' · '+new Date(row.at).toLocaleString()+'\n'+row.body;
    list.append(item)
   }
   if(body)input.value='';
   status.textContent=body?'Note saved.':rows.length?'Latest note first':'No notes yet.'
  }catch{status.textContent='Could not confirm notes. Check the account and try again.'}
  finally{button.disabled=false}
 }
 button.onclick=e=>{e.stopPropagation();if(input.value.trim())update(input.value);else status.textContent='Enter a note first.'};
 update()
}
