import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { bodyFont, boldFont } from "./pdfFonts";

type Copy = {
  summary:string|null;
  achievements:{title:string|null;category:string|null;description:string|null}[];
  activities:{name:string|null;hours:number|null}[];
  credentials:{name:string|null;issuedAt:string|null;courseSlug:string|null}[];
  badges:{name:string|null}[];
  requirements:{subject:string|null;yearsCompleted:number|null;yearsRequired:number|null}[];
};

// This renderer cannot issue a seal. Never trust verification labels in free text.
export function unofficialRecordPdf(name:string, copy:Copy) {
  const groups = [
    {label:"My summary",items:[copy.summary]},
    {label:"Accomplishments",items:copy.achievements.map(x=>[x.title,x.category?.replaceAll("_"," "),x.description].filter(Boolean).join("   /   "))},
    {label:"Activities",items:copy.activities.map(x=>[x.name,x.hours!=null?x.hours+" hours":"Hours not reported"].filter(Boolean).join("   /   "))},
    {label:"Credentials",items:copy.credentials.map(x=>[x.name,x.courseSlug,x.issuedAt?.slice(0,10)].filter(Boolean).join("   /   "))},
    {label:"Badges",items:copy.badges.map(x=>x.name)},
    {label:"A–G progress",items:copy.requirements.map(x=>[x.subject,x.yearsCompleted==null?"Not reported":x.yearsCompleted+" years completed",x.yearsRequired!=null?x.yearsRequired+" required":null].filter(Boolean).join("   /   "))},
  ];
  const date = new Date().toISOString().slice(0,10);
  return renderToBuffer(<Document title="Digital Scholar Record™ (DSR) — Unofficial">
    <Page size="LETTER" style={{fontFamily:bodyFont,padding:42,paddingBottom:68,fontSize:11,lineHeight:1.5,color:"#102840"}}>
      <Text fixed style={{position:"absolute",top:330,left:68,fontFamily:boldFont,fontSize:72,transform:"rotate(-35deg)",color:"#edf0f4"}}>UNOFFICIAL</Text>
      <View style={{padding:18,backgroundColor:"#102840",color:"white"}}>
        <Text style={{color:"#ffc284",letterSpacing:1.5}}>PLAYBOOK SERIES INC.    /    DSR    /    UNOFFICIAL COPY</Text>
        <Text style={{fontFamily:boldFont,fontSize:22,marginVertical:5}}>Digital Scholar Record™</Text>
        <Text style={{fontSize:14}}>{name}</Text>
      </View>
      <Text style={{marginTop:12}}>Shared by the scholar. This copy has no official seal or system sign-off.</Text>
      {groups.map(group=>group.items.some(Boolean) ? <View key={group.label}>
        <Text minPresenceAhead={24} style={{fontFamily:boldFont,color:"#075d56",fontSize:14,marginTop:14,marginBottom:4}}>{group.label}</Text>
        {group.items.map((item,i)=>item ? <Text key={i} style={{marginBottom:4}}>{item}</Text>:null)}
      </View>:null)}
      <View wrap={false} style={{borderTop:"2 solid #102840",marginTop:16,paddingTop:4}}>
        <Text style={{fontFamily:boldFont,fontSize:9,letterSpacing:1}}>END OF RECORD    /    NO ENTRIES BELOW THIS LINE</Text>
      </View>
      <Text fixed style={{position:"absolute",bottom:26,left:42,fontSize:9}}
        render={({pageNumber,totalPages})=>"UNOFFICIAL    /    "+date+" UTC    /    Page "+pageNumber+" of "+totalPages}/>
    </Page>
  </Document>);
}
