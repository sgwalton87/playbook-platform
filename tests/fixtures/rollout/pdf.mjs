import {makePdf} from '../../../lib/playbook-record/print.tsx';
const active=new WeakMap();
export function clearFile(button){
 active.get(button)?.();
 active.delete(button)
}
export function saveFile(button,file,filename,allowed=()=>true,printable=false){
 clearFile(button);
 if(!button.isConnected||!allowed())return;
 const box=document.createElement('div'),url=URL.createObjectURL(file);
 const clear=()=>{URL.revokeObjectURL(url);box.remove();observer.disconnect();window.removeEventListener('pagehide',clear)};
 const observer=new MutationObserver(()=>{if(!box.isConnected||!button.isConnected)clear()});
 active.set(button,clear);
 window.addEventListener('pagehide',clear,{once:true});
 box.className='task';box.setAttribute('role','status');
 box.textContent='File ready. If the download didn’t start, choose a link below. ';
 const save=document.createElement('a');
 save.href=url;save.download=filename;save.textContent='Save file again';
 box.append(document.createElement('br'),save);
 if(printable){
  const open=document.createElement('a');
  open.href=url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Open PDF to print or save';
  box.append(' · ',open,document.createElement('br'),'On iPhone, open the PDF and use Share → Save to Files. If a preview blocks downloads, open the original page in your browser.')
 }
 box.onclick=e=>{if(!allowed()){e.preventDefault();clear()}};
 button.after(box);
 observer.observe(document.body,{subtree:true,childList:true});
 try{save.click()}catch{/* User can still follow the visible link. */}
}
export async function download(button,title,sections,note,allowed=()=>true){
 clearFile(button);
 button.disabled=true;
 const label=button.textContent;button.textContent='Preparing PDF…';
 try{
  const file=await makePdf(title,sections,note);
  saveFile(button,file,'Playbook-'+title.replaceAll(' ','-')+'.pdf',allowed,true)
 }catch{button.after(' PDF unavailable. Open this page in your browser and try again.')}
 finally{button.textContent=label;button.disabled=false}
}
