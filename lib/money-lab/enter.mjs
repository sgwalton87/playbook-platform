const form=document.querySelector('#enter'),resume=document.querySelector('#resume');
const key='playbook-room';
async function enter(roomId,invite){
 sessionStorage.setItem(key,roomId);
 window.roomId=roomId;
 window.isHost=!form.querySelector('input');
 window.invite=invite;
 window.recordings=Array.from({length:24},(_,i)=>'/money-lab/'+i+'.mp3');
 window.qr='/money-lab/calkids.svg';
 await import('./client.mjs');
}
resume.hidden=!sessionStorage.getItem(key);
resume.onclick=()=>enter(sessionStorage.getItem(key));
form.onsubmit=async e=>{
 e.preventDefault();
 const code=new FormData(form).get('code');
 const button=form.querySelector('button');button.disabled=true;
 try{
  const res=await fetch('/api/workshop',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(code?{op:'enroll',code:String(code).trim().toUpperCase()}:{op:'create'})});
  if(!res.ok)throw Error();
  const data=await res.json();
  await enter(data.roomId,data.code?{code:data.code,until:data.until}:null);
 }catch{
  button.disabled=false;
  document.querySelector('[role=alert]').textContent='Could not open the room. Check the code, session time and your account.';
 }
};
