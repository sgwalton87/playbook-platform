// Fictional seats only. No attendee contact information or live identifiers.
export const seats=Array.from({length:20},(_,i)=>'Guest '+String(i+1).padStart(2,'0'));
export const outcomes=['Needs review','Requested resources','Plan created','No next step'];
export function eventBook(clock=()=>new Date().toISOString()){
 const rows=new Map(),history=[];
 let revision=0,reviewed=null;
 function change(seat,action,consent=false){
  if(!seats.includes(seat)||typeof consent!=='boolean')throw Error('Unknown seat');
  const prev=rows.get(seat),at=clock();
  const row=prev?{...prev}:{seat,registered:null,attended:null,consent:false,outcome:outcomes[0]};
  if(action==='register'){
   if(row.registered)return;
   if(row.attended)throw Error('Already checked in');
   row.registered=at;row.consent=consent
  }else if(action==='attend'){
   if(row.attended)return;
   if(!prev)row.consent=consent;
   row.attended=at
  }else if(action==='withdraw'&&prev){
   if(!row.consent)return;
   row.consent=false
  }else if(row.attended&&outcomes.includes(action)){
   if(row.outcome===action)return;
   row.outcome=action
  }else throw Error('Check in before recording an outcome');
  rows.set(seat,row);reviewed=null;
  history.push({revision:++revision,at,seat,action})
 }
 function read(){return {revision,rows:Array.from(rows.values(),r=>({...r})),history:history.map(h=>({...h})),reviewed}}
 function approve(expected,reviewer){
  if(reviewer!=='Practice reviewer B'||expected!==revision||reviewed||!rows.size||[...rows.values()].some(r=>r.attended&&r.outcome===outcomes[0]))throw Error('Check the reviewer, outcomes and revision');
  reviewed=Object.freeze({revision,reviewer,at:clock()});
  history.push({...reviewed,seat:reviewer,action:'Reviewed'})
 }
 return {read,change,approve}
}
