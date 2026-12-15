import {previewFile} from '../../../lib/playbook-record/preview.ts';
import {makePdf} from '../../../lib/playbook-record/print.tsx';
const active=new WeakMap();
export function clearFile(button){
 active.get(button)?.();
 active.delete(button)
}
export function saveFile(button,file,filename,allowed=()=>true,view){
 clearFile(button);
 if(!button.isConnected||!allowed())return;
 const close=previewFile(file,filename,view,allowed);
 const clear=()=>{close();observer.disconnect()};
 const observer=new MutationObserver(()=>{if(!button.isConnected||!document.querySelector('.pb-document'))clear()});
 observer.observe(document.body,{subtree:true,childList:true});
 active.set(button,clear)
}
export async function download(button,title,sections,note,allowed=()=>true){
 clearFile(button);
 button.disabled=true;
 const label=button.textContent;button.textContent='Preparing PDF…';
 try{
  const file=await makePdf(title,sections,note);
  saveFile(button,file,'Playbook-'+title.replaceAll(' ','-')+'.pdf',allowed,{title,sections,note})
 }catch{button.after(' PDF unavailable. Open this page in your browser and try again.')}
 finally{button.textContent=label;button.disabled=false}
}
