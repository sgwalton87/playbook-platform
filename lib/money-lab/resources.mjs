export const checked="2026-12-15";
const oak="https://www.oaklandpromise.org/k12";
const berk="https://berkeleyscholars.org/programs-community-college/";
export const programs=[
 ["CalKIDS","California • Account check","School-age students and families can check privately with the state. Eligibility depends on the program rules.","https://calkids.org/get-started/","Check on CalKIDS","https://calkids.org/"],
 ["Oakland Promise senior scholarship","Oakland • Class of 2027 application","Oakland public school seniors, including district and charter schools, should check the application criteria. Posted deadline is March 14, 2027 at 11:59 pm Pacific. Gather application materials with the provider.","https://scholarships.oaklandpromise.org/prog/class_of_2027_-_oakland_promise_scholarship_application/","Review the application","https://www.oaklandpromise.org/","2027-03-15T07:00:00Z"],
 ["Oakland Promise K–12","Oakland • Savings and awards","Check your school and grade with the program. The senior scholarship has a separate application.",oak,"Explore K–12 programs","https://www.oaklandpromise.org/"],
 ["Berkeley Community Scholars","Berkeley • Community College High Hopes","Formerly called Promise. Graduates of participating Berkeley public schools starting at a local community college or preparing to transfer should check the current cohort rules. The provider lists March 5, 2027 for 2027–28. Confirm the deadline directly. This is separate from the California College Promise Grant.","https://berkeleyscholars.org/programs/apply-now/","Review eligibility and application",berk,"2027-03-05T08:00:00Z"]
];
export function external(url,label){
 if(!/^https:\/\/[a-z.]+\/[a-zA-Z0-9_./-]*$/.test(url))throw Error("Unexpected provider URL");
 return '<a class="cta" referrerpolicy="no-referrer" target="_blank" rel="noopener noreferrer" href="'+url+'">'+label+' ↗</a>';
}
export function resources(now=Date.now()){
 return '<p class="kicker">PLAYBOOK • CASH FOR COLLEGE</p><h1>Check for money for college</h1><p>A Playbook guide, independent of the California Student Aid Commission’s Cash for College workshops. No account needed. Only use official portals for personal information.</p>'+
 programs.map(([title,kind,body,link,label,fallback,end],i)=>{
 const expired=end&&now>=Date.parse(end);
 return '<article><small>'+ (expired?'Confirm the current cycle':kind)+'</small><h2>'+title+'</h2><p>'+(expired?'That application window may have closed. Check the provider’s current instructions.':body)+'</p>'+external(expired?fallback:link,expired?'Check the program':label)+
 (i===0?'<ol><li><b>Check.</b> For a school-age student, privately find the ten-digit Statewide Student Identifier (SSID) in the school portal or ask the registrar or counselor. Your local school ID is different.</li><li><b>Claim.</b> On CalKIDS, follow the school county and birth date instructions. An official registration code may replace the SSID for claiming. No match? Check the school county and ask official support. A missing match does not settle eligibility.</li><li><b>Use.</b> When eligible, request a distribution to your institution. Check current limits and timing first.</li></ol>'+external('https://calkids.org/using-funds/','Using funds')+external('https://calkids.org/need-help/','Official help')+'<p>Scan privately to open CalKIDS</p><img width="140" height="140" alt="CalKIDS Get Started QR" src="QR_SOURCE">':'')+
 '</article>'}).join('')+
 '<article><h2>Ask for help privately</h2><p>Ask your counselor in person which aid year and application fit your plans. Keep identifiers, passwords, family records and screenshots off Playbook and off the shared screen.</p>'+external('https://studentaid.gov/h/apply-for-aid/fafsa','FAFSA')+external('https://dream.csac.ca.gov/','California Dream Act application')+'</article><small>English review copy • Sources checked '+checked+' • Provider rules can change.</small>';
}
