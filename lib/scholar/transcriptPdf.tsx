import { reportedActivityHours } from "./community";
import { bodyFont, boldFont } from "./pdfFonts";
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ScholarRecord } from "./types";

type Credential = {credential_name:string|null; course_slug:string|null; issued_at:string|null};

export function transcriptPdf(record: ScholarRecord, credentials: Credential[]) {
  const a = record.academics;
  const heading = {color:"#09615b", fontSize:14, marginTop:14, marginBottom:5, fontFamily:boldFont};
  const show = (value: unknown) => value == null || value === "" ? "Not reported" : String(value);
  return renderToBuffer(<Document title="My Playbook transcript">
    <Page size="LETTER" style={{fontFamily:bodyFont, padding:42, paddingBottom:62, fontSize:10, lineHeight:1.5, color:"#102840"}}>
      <View style={{backgroundColor:"#102840", padding:16, color:"white"}}>
        <Text style={{color:"#ffbc79", letterSpacing:1.5}}>PLAYBOOK SERIES INC.    /    UNOFFICIAL</Text>
        <Text style={{fontSize:22, marginVertical:4}}>Academic transcript</Text>
        <Text style={{fontSize:12}}>{[record.identity.fullName, a.school, a.graduationYear && "Class of "+a.graduationYear].filter(Boolean).join("   |   ")}</Text>
      </View>
      <Text style={heading}>Academic summary</Text>
      <Text>Weighted GPA   {show(a.weightedGpa ?? a.gpa)}      Unweighted GPA   {show(a.unweightedGpa)}</Text>
      <Text>SAT   {show(a.sat.total)}      ACT   {show(a.act.composite)}</Text>
      {a.dreamSchool && <Text>College goal   {a.dreamSchool}</Text>}
      {a.intendedMajor && <Text>Intended major   {a.intendedMajor}</Text>}
      <Text style={heading}>A–G progress    /    {a.agSummary.subjectsMet} of 7 subjects met</Text>
      {a.agProgress.map(row => <View key={row.subject} style={{borderTop:"1 solid #dce5ed",paddingVertical:5}}>
        <Text style={{fontFamily:boldFont}} minPresenceAhead={15}>{row.subject}   {row.name}</Text>
        <Text>{row.yearsCompleted === null ? "Not reported" : row.yearsCompleted+" of "+row.yearsRequired+" years completed"}   {row.met ? "Met" : row.inProgress ? "In progress" : ""}</Text>
        {row.coursesTaken.map((name,i) => <Text key={i}>{name}</Text>)}
        {row.currentCourse && <Text>{row.currentCourse} (in progress)</Text>}
      </View>)}
      {credentials.length > 0 && <Text style={heading} minPresenceAhead={20}>Playbook credentials</Text>}
      {credentials.map((c,i) => <Text key={i}>{[c.credential_name,c.course_slug,c.issued_at?.slice(0,10)].filter(Boolean).join("   |   ")}</Text>)}
      {record.community.activities.length > 0 && <Text style={heading} minPresenceAhead={20}>Activities and experience</Text>}
      {record.community.activities.map((item,i) => {
        const hours = reportedActivityHours(item);
        return <Text key={i}>{[item.name,item.type,item.organization,hours == null ? "Hours not reported" : hours+" hours"].filter(Boolean).join("   |   ")}</Text>;
      })}
      <Text fixed style={{position:"absolute",bottom:25,left:42,fontSize:9,color:"#455d74"}}
        render={({pageNumber,totalPages}) => "Private copy    /    "+new Date().toISOString().slice(0,10)+" UTC    /    Page "+pageNumber+" of "+totalPages} />
    </Page>
  </Document>);
}
