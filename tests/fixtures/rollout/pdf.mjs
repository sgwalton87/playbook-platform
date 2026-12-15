import {makePdf} from '../../../lib/playbook-record/print.tsx';
export async function download(button,title,sections,note,allowed=()=>true){
 button.disabled=true;
 const label=button.textContent;button.textContent='Preparing PDF…';
 try{
  const file=await makePdf(title,sections,note);
  if(!button.isConnected||!allowed())return;
  const a=document.createElement('a');
  a.download='Playbook-'+title.replaceAll(' ','-')+'.pdf';a.href=URL.createObjectURL(file);
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }catch(err){button.after(' PDF unavailable. Try again.');console.error(err)}
 finally{button.textContent=label;button.disabled=false}
}
