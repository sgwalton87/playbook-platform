import fs from "node:fs/promises";
import {Workbook, SpreadsheetFile} from "@oai/artifact-tool";
const dir=process.argv[2];
const data=JSON.parse(await fs.readFile(dir+"/snapshot.json","utf8"));
const wb=Workbook.create(),ws=wb.worksheets.add("Pilot outcomes");
ws.showGridLines=false;
for(const [i,t] of [[1,"PLAYBOOK     /     December 2026   •   Pilot outcomes"],[2,"INTERNAL DRAFT     •     Synthetic sample only     /     DEMO-01     /     Revision 1"],[3,"Window 1–31 December 2026     •     Intake cutoff 3 January 2027"],[11,"Source     /     Fictional Cypress pilot, snapshot.json · No individual records"],[12,"Completion and next-step rates use starters. No learning gain is inferred."]]){
 const a=ws.getRange("A"+i+":D"+i);a.merge();ws.getRange("A"+i).values=[[t]];
 a.format.fill=i===1?"#102B46":i===2?"#FFE6C8":"#ECF4F3";
 a.format.font={name:"Calibri",size:i===1?17:11,bold:i<3,color:i===1?"#FFFFFF":"#113449"};
 a.format.rowHeight=30;
}
ws.getRange("A5:D5").values=[["Stage","Unique learners","Starters","Rate"]];
ws.getRange("A5:D5").format.fill="#076854";
ws.getRange("A5:D5").format.font={bold:true,color:"#FFFFFF"};
ws.getRange("A6:B9").values=data.map(r=>[r[3],r[4]]);
ws.getRange("C6:D7").values=[["N/A","N/A"],["N/A","N/A"]];
ws.getRange("C8:D9").formulas=[[ "=$B$7",'=IF(C8>0,B8/C8,"Unknown")'],["=$B$7",'=IF(C9>0,B9/C9,"Unknown")']];
ws.getRange("D8:D9").setNumberFormat("0.00%");
ws.getRange("A5:D9").format.rowHeight=25;
ws.getRange("A5:D9").format.horizontalAlignment="center";
ws.getRange("A6:D6").format.fill="#F1F6F8";
ws.getRange("A8:D8").format.fill="#F1F6F8";
ws.getRange("A1:D12").format.columnWidth=21;
const png=await wb.render({sheetName:"Pilot outcomes",range:"A1:D12",scale:1});
await fs.writeFile(dir+"/sheet.png",new Uint8Array(await png.arrayBuffer()));
const file=await SpreadsheetFile.exportXlsx(wb);
await file.save(dir+"/Playbook-December-2026-r1.xlsx");
