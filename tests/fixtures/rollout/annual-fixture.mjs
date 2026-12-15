const owner={tenant:'test',payer:'host'};
const contacts=[{...owner,id:'contact-A',authorized:true,scope:'billing',name:'Cypress Family Center'},
 {...owner,id:'not-billing',authorized:true,scope:'learner',name:'Hidden'},
 {...owner,id:'inactive',authorized:false,scope:'billing',name:'Hidden'},
 {...owner,id:'contact-B',authorized:true,scope:'billing',payer:'other',name:'Another host'}];
const service={...owner,kind:'workshop',confirmed:true,title:'Family Money Night'};
const receipt={...owner,kind:'payment',currency:'USD',reconciled:true,title:service.title};
const entries=[
 {...service,id:'s1',day:'2026-04-10'},{...service,id:'s2',day:'2026-06-10',title:'College planning'},
 {...receipt,id:'p1',day:'2026-04-11',cents:15000},{...receipt,id:'p2',day:'2026-06-12',cents:30000,title:'College planning'},
 {...receipt,id:'r1',day:'2026-06-13',kind:'refund',cents:5000,title:'College planning'},
 {...receipt,id:'p3',day:'2026-12-31',cents:2500},{...receipt,id:'p4',day:'2027-01-01',cents:1700},
 {...receipt,id:'p5',day:'2026-09-01',cents:99999,payer:'other',title:'Other host activity'},
 {...receipt,id:'p6',day:'2026-09-01',cents:11111,tenant:'other'}
];
export {contacts,entries,receipt};
