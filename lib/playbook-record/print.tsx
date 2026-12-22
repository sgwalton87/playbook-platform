import React from "react";
import {Document,Page,Text,View,pdf,Font} from "@react-pdf/renderer";
Font.register({family:"ResumeUnicode",src:"/fonts/unifont.ttf"});
const regular=["Helvetica","ResumeUnicode"];
const bold=["Helvetica-Bold","ResumeUnicode"];
export type Section={title:string;lines:string[];newPage?:boolean};
type Fields=Record<string,string|number|null>;
export function scholarSections(record:{summary?:string|null;achievements?:Fields[];activities?:Fields[];requirements?:Fields[];credentials?:Fields[];badges?:Fields[]}):Section[]{
  const join=(...parts:unknown[])=>parts.filter(v=>v!==null&&v!==undefined&&v!=="").join("   /   ");
  return [
    {title:"My story",lines:record.summary?[record.summary]:[]},
    {title:"Achievements",lines:(record.achievements??[]).map(a=>join(a.title,a.category,a.savedAt?.toString().slice(0,10),a.description))},
    {title:"Activities",lines:(record.activities??[]).map(a=>join(a.name,a.hours==null?null:a.hours+" hours"))},
    {title:"A-G progress",lines:(record.requirements??[]).map(a=>join(a.subject,(a.yearsCompleted??"—")+" of "+(a.yearsRequired??"—")+" years"))},
    {title:"Credentials",lines:(record.credentials??[]).map(a=>join(a.name,a.issuedAt?.toString().slice(0,10),a.courseSlug))},
    {title:"Badges",lines:(record.badges??[]).map(a=>String(a.name??"Untitled badge"))}
  ].filter(s=>s.lines.length);
}
export async function makePdf(title:string,sections:Section[],note="Student copy   /   Review before sharing   /   Unofficial"){
  const navy="#102a45",teal="#086454";
  return pdf(<Document title={title} author="Playbook Series Inc.">
    <Page size="LETTER" style={{padding:42,paddingBottom:70,fontFamily:regular,color:navy,fontSize:11}}>
      <View style={{backgroundColor:navy,padding:24,borderTopWidth:5,borderColor:"#ff973d",borderRadius:9}}>
        <Text style={{color:"#ffc382",fontSize:10,fontFamily:bold,letterSpacing:1}}>PLAYBOOK   /   SERIES INC.</Text>
        <Text style={{fontSize:27,fontFamily:bold,marginVertical:9,color:"white"}}>{title}</Text>
        <Text style={{color:"#daecef"}}>{note}</Text>
      </View>
      {!sections.length&&<Text style={{marginTop:20}}>No saved entries yet.</Text>}
      {sections.map((s,i)=><View key={i} break={s.newPage}>
        <Text minPresenceAhead={30} style={{marginTop:14,marginBottom:5,fontSize:15,color:teal,fontFamily:bold}}>{s.title}</Text>
        {s.lines.map((line,j)=><Text key={j} style={{padding:5,lineHeight:1.25,backgroundColor:j%2?"white":"#eff6f6"}}>{line}</Text>)}
      </View>)}
      <Text fixed style={{position:"absolute",bottom:28,left:42,right:42,color:"#536881",fontSize:9}}
        render={({pageNumber,totalPages})=>"PLAYBOOK     /     "+new Date().toISOString().slice(0,10)+"                                                "+pageNumber+"  of  "+totalPages}/>
    </Page>
  </Document>).toBlob();
}
