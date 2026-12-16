import type {Section} from "./print";

export type DocumentView={title:string;sections:Section[];note:string};
export const studentNote="Student copy   /   Review before sharing   /   Unofficial";

// Render the same approved content at reading width. No third-party PDF viewer
// receives student files. The separate PDF link preserves exact page boundaries.
export function previewFile(file:Blob,filename:string,view?:DocumentView,allowed=()=>true){
 const dialog=document.createElement("dialog");
 dialog.className="pb-document";
 dialog.setAttribute("aria-label","Document preview");
 const style=document.createElement("style");
 style.textContent=`
 .pb-document{box-sizing:border-box;border:none;border-radius:16px;background:#eaf0f5;color:#102a45;padding:0;width:min(790px,96vw);max-width:96vw;max-height:91dvh;overflow:auto;font:16px/1.5 system-ui;text-align:left;box-shadow:0 18px 75px #0003}
 .pb-document::backdrop{background:#081c32b8}
 .pb-document .pb-controls{position:sticky;top:0;background:white;display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px;border-bottom:1px solid #ccd9e0}
 .pb-document .pb-controls>*{box-sizing:border-box;display:inline-flex;align-items:center;min-height:44px;padding:8px 12px;margin:0;border-radius:10px;border:1px solid #b8c9d5;color:#102a45;background:white;font:700 15px system-ui;cursor:pointer;text-decoration:none}
 .pb-document .pb-controls>*:first-child{color:white;background:#086454}
 .pb-document .pb-controls>*:last-child{margin-left:auto}
 @media(max-width:520px){.pb-document .pb-controls{gap:4px;padding:7px}.pb-document .pb-controls>*{font-size:13px;padding:7px}}
 .pb-document article{background:white;margin:clamp(8px,2vw,24px);padding:clamp(12px,3vw,32px);overflow-wrap:anywhere}
 .pb-document .pb-cover{background:#102a45;color:white;padding:22px;border-top:5px solid #ff9837;border-radius:9px;font-size:14px}
 .pb-document .pb-cover b{letter-spacing:2px;color:#ffd190;font-size:12px}
 .pb-document h2{color:white;font:700 clamp(22px,4vw,32px)/1.2 system-ui;margin:12px 0;text-transform:none}
 .pb-document h3{color:#086454;font:700 19px system-ui;margin:20px 0 6px;break-after:avoid}
 .pb-document p{margin:0;color:#102a45;white-space:pre-wrap;padding:9px}
 .pb-document p:nth-of-type(odd){background:#eff6f6}
 .pb-document img,.pb-document iframe{width:100%;border:0}
 .pb-document iframe{height:62vh}
 @media print{
   body:has(>dialog.pb-document[open])>*:not(.pb-document){display:none!important}
   html:has(.pb-document),body:has(.pb-document),dialog.pb-document[open]{display:block!important;position:static!important;height:auto!important;max-height:none!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important;overflow:visible!important;box-shadow:none}
   .pb-document .pb-controls,.pb-document::backdrop{display:none!important}
   .pb-document article{margin:0;padding:0;print-color-adjust:exact}
   .pb-document .pb-cover *,.pb-document .pb-cover{color:black!important;background:white!important}
   .pb-document .pb-break{break-before:page}
 }`;
 const controls=document.createElement("div"),paper=document.createElement("article");
 controls.className="pb-controls";
 dialog.append(style,controls,paper);
 const url=URL.createObjectURL(file);
 let closed=false;
 function dismiss(){
  if(closed)return;
  closed=true;
  window.removeEventListener("pagehide",dismiss);
  if(dialog.open)dialog.close?.();
  dialog.remove();
  URL.revokeObjectURL(url)
 }
 const pdf=file.type==="application/pdf";
 const save=document.createElement("a");
 save.href=url;save.download=filename;save.textContent=pdf?"Save PDF":"Save file";
 const print=document.createElement("button"),close=document.createElement("button");
 print.textContent="Print";close.textContent="Close";close.autofocus=true;
 controls.append(save,print);
 if(pdf){
  const open=document.createElement("a");
  open.href=url;open.target="_blank";open.rel="noopener noreferrer";open.textContent="Open PDF";
  controls.append(open)
 }
 controls.append(close);
 close.onclick=dismiss;
 dialog.oncancel=dismiss;
 dialog.onclose=dismiss;
 dialog.addEventListener("click",event=>{
  if(!allowed()){event.stopPropagation();event.preventDefault();dismiss()}
 },true);
 dialog.addEventListener("click",event=>event.stopPropagation());
 print.onclick=()=>window.print();
 if(view){
  const cover=document.createElement("div");
  cover.className="pb-cover";
  const brand=document.createElement("b"),title=document.createElement("h2");
  brand.textContent="PLAYBOOK  /  SERIES INC.";title.textContent=view.title;
  cover.append(brand,title,view.note);
  paper.append(cover);
  if(!view.sections.length)paper.append("No saved entries yet.");
  for(const section of view.sections){
   const heading=document.createElement("h3");heading.textContent=section.title;
   if(section.newPage)heading.className="pb-break";
   paper.append(heading);
   for(const line of section.lines){
    const p=document.createElement("p");p.textContent=line;paper.append(p)
   }
  }
 }else if(pdf){
  const frame=document.createElement("iframe");
  frame.title=filename;frame.src=url;paper.append(frame);
  print.onclick=()=>{try{frame.contentWindow?.print()}catch{window.open(url,"_blank","noopener")}}
 }else{
  const img=document.createElement("img");img.src=url;img.alt=filename;paper.append(img)
 }
 document.body.append(dialog);
 window.addEventListener("pagehide",dismiss);
 try{dialog.showModal()}catch{dismiss();throw Error("Document preview is unavailable.")}
 return dismiss
}
