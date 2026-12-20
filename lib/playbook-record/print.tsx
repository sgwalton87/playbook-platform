import React from "react";
import {Document,Page,Text,View,pdf} from "@react-pdf/renderer";
export type Section={title:string;lines:string[];newPage?:boolean;keepHeadingWithFirstLine?:boolean};
type Fields=Record<string,string|number|null>;
export function scholarSections(record:{summary?:string|null;exportedAt?:string;achievements?:Fields[];activities?:Fields[];requirements?:Fields[];credentials?:Fields[];badges?:Fields[]}):Section[]{
  const join=(...parts:unknown[])=>parts.filter(v=>v!==null&&v!==undefined&&v!=="").join("   /   ");
  const timestamp=record.exportedAt ? Date.parse(record.exportedAt) : NaN;
  const credentialLines=record.credentials?.length ? [
    `${Number.isFinite(timestamp) ? "Record export: "+new Date(timestamp).toISOString()+" (UTC). " : ""}This PDF is a snapshot and does not verify current standing.`,
    ...record.credentials.map(c=>join(c.name,c.issuedAt?.toString().slice(0,10),
      c.standing==="withdrawn" ? "Withdrawn in this snapshot" : c.standing==="active" ? "Active in this snapshot" : "Standing not recorded")),
  ] : [];
  return [
    {title:"My story",lines:record.summary?[record.summary]:[]},
    {title:"Achievements",lines:(record.achievements??[]).map(a=>join(a.title,a.category,a.savedAt?.toString().slice(0,10),a.description))},
    {title:"Activities",lines:(record.activities??[]).map(a=>join(a.name,a.hours==null?null:a.hours+" hours"))},
    {title:"A-G progress",lines:(record.requirements??[]).map(a=>join(a.subject,(a.yearsCompleted??"—")+" of "+(a.yearsRequired??"—")+" years"))},
    {title:"Credentials",lines:credentialLines,keepHeadingWithFirstLine:true},
    {title:"Badges",lines:(record.badges??[]).map(a=>String(a.name??"Untitled badge"))}
  ].filter(s=>s.lines.length);
}
export async function makePdf(title:string,sections:Section[],note="Student copy   /   Review before sharing   /   Unofficial"){
  const navy="#102a45",teal="#086454";
  return pdf(<Document title={title} author="Playbook Series Inc.">
    <Page size="LETTER" style={{padding:42,paddingBottom:70,fontFamily:"Helvetica",color:navy,fontSize:11}}>
      <View style={{backgroundColor:navy,padding:24,borderTopWidth:5,borderColor:"#ff973d",borderRadius:9}}>
        <Text style={{color:"#ffc382",fontSize:10,fontFamily:"Helvetica-Bold",letterSpacing:1}}>PLAYBOOK   /   SERIES INC.</Text>
        <Text style={{fontSize:27,fontFamily:"Helvetica-Bold",marginVertical:9,color:"white"}}>{title}</Text>
        <Text style={{color:"#daecef"}}>{note}</Text>
      </View>
      {!sections.length&&<Text style={{marginTop:20}}>No saved entries yet.</Text>}
      {sections.map((s,i)=>{
        const heading=<Text minPresenceAhead={30} style={{marginTop:14,marginBottom:5,fontSize:15,color:teal,fontFamily:"Helvetica-Bold"}}>{s.title}</Text>;
        const row=(line:string,j:number)=><Text key={j} style={{padding:5,lineHeight:1.25,backgroundColor:j%2?"white":"#eff6f6"}}>{line}</Text>;
        const grouped=s.keepHeadingWithFirstLine && s.lines.length>0;
        return <View key={i} break={s.newPage}>
          {grouped?<View wrap={false}>{heading}{row(s.lines[0],0)}</View>:heading}
          {s.lines.slice(grouped?1:0).map((line,j)=>row(line,j+(grouped?1:0)))}
        </View>;
      })}
      <Text fixed style={{position:"absolute",bottom:28,left:42,right:42,color:"#536881",fontSize:9}}
        render={({pageNumber,totalPages})=>"PLAYBOOK     /     "+new Date().toISOString().slice(0,10)+"                                                "+pageNumber+"  of  "+totalPages}/>
    </Page>
  </Document>).toBlob();
}
