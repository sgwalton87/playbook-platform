export type Section = {
  id:string; title:string; hint:string; group:string;
  links:[string,string][]; records?:boolean
};
export const sections:Section[] = [
  {id:"overview",title:"Executive overview",group:"Start",hint:"See enrollment and activity. Start with open requests.",links:[["Morning review","/admin/morning-review"],["Founder tools","/founder"]]},
  {id:"people",title:"User management",group:"People",hint:"Find a profile by name or reference. Check role, activation and onboarding before opening a support case.",records:true,links:[["Review access requests","/admin/verification"],["Open a support case","/admin?area=support"]]},
  {id:"verification",title:"Verification center",group:"People",hint:"Review applications and documents. Record a reason for each approval or decline.",links:[["Review applications","/admin/verification"],["Brand documents","/admin/verification#brand-verification-documents"],["Communication history","/admin/verification#communications"]]},
  {id:"schools",title:"Schools & districts",group:"Organizations",hint:"Find a school or district application. Open verification to review evidence.",records:true,links:[["Review district requests","/admin/verification?type=district"],["Educators","/admin/verification?type=educator"],["Counselors","/admin/verification?type=counselor"],["Coaches","/admin/verification?type=coach"]]},
  {id:"colleges",title:"Colleges & universities",group:"Organizations",hint:"Check college applications by department and review admissions or recruiting staff.",records:true,links:[["Admissions","/admin/verification?type=admissions"],["Recruiting","/admin/verification?type=recruiting"],["College search","/college-search"]]},
  {id:"partners",title:"Brand & community partners",group:"Organizations",hint:"Find registered brands and community applications. Review partner documents or listings.",records:true,links:[["Brand requests","/admin/verification?type=brand-partner"],["Community requests","/admin/verification?type=community-partner"],["Employer requests","/admin/verification?type=employer"],["Marketplace review","/admin/opportunities"]]},
  {id:"courses",title:"Courses & workshops",group:"Programs",hint:"Review the curriculum catalog and schedule a workshop through event operations.",records:true,links:[["Course library","/courses"],["Schedule an event","/admin/events"]]},
  {id:"events",title:"Events & attendance",group:"Programs",hint:"Manage events, check-in and replays. Attendance counts require verification.",records:true,links:[["Event operations","/admin/events"],["Calendar","/events"],["Replays","/events/replays"]]},
  {id:"opportunities",title:"Scholarships & opportunities",group:"Programs",hint:"Review marketplace publications or browse scholarship resources.",links:[["Review listings","/admin/opportunities"],["Scholarships","/scholarships"],["Opportunity toolkit","/opportunity-toolkit"]]},
  {id:"communications",title:"Communications & email",group:"Service",hint:"Find the staff contact directory, learn which inbox to use or check verification email delivery.",records:true,links:[["Verification email history","/admin/verification#communications"],["Staff email directory and training","/admin/email-directory"],["Invitations","/studio/invitations"]]},
  {id:"support",title:"Support & resolution",group:"Service",hint:"Log a case, claim it and record the outcome. Use a reference number. Keep personal data and passwords out of notes.",records:true,links:[["Moderation queue","/admin/moderation"],["Look up a profile","/admin?area=people"]]},
  {id:"reports",title:"Analytics & reports",group:"Operations",hint:"Download a summary by stored role without names or contact details. The labels scholar_athlete and scholar-athlete both mean Scholar-Athlete. Each account counts once.",records:true,links:[["Morning review","/admin/morning-review"]]},
  {id:"security",title:"Security & permissions",group:"Operations",hint:"Inspect relationship changes, verification decisions and support actions. Review permissions in the responsible workflow.",records:true,links:[["Access reviews","/admin/verification"],["Moderation","/admin/moderation"],["QA gates","/founder/qa"]]},
  {id:"health",title:"PBOS & mission progress",group:"Operations",hint:"Check the deployed version, inspect mission dependencies and review release evidence.",links:[["Mission atlas","/admin/mission-atlas"],["Morning review","/admin/morning-review"],["Release","/studio/release"],["Platform audit","/studio/beta-34-audit"],["System map","/studio/system-map"],["Studio","/studio"]]}
];

export function findSections(value:string) {
  const words=value.toLowerCase().trim().split(/\s+/);
  return sections.filter(s=>{
    const text=[s.title,s.hint,s.group,...s.links.map(([label])=>label)].join(" ").toLowerCase();
    return words.every(word=>text.includes(word));
  });
}
export type OfficeRow={ref:string;label:string;kind:string;status:string;stamp:string|null;detail:string};
export type Snapshot={metrics:Record<string,number>;rows:OfficeRow[];asOf:string};
export function downloadData(metrics:Record<string,number>, rows:OfficeRow[]){
  const escape=(s:string)=>'"'+(/^[\s=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
  return [["Measure","Count","Details"],...Object.entries(metrics).map(([name,n])=>[name,String(n),""]),
    ...rows.map(r=>[r.label||"Unassigned",r.status,r.detail||""])]
    .map(line=>line.map(escape).join(",")).join("\r\n");
}
