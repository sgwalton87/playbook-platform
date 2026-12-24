import React from 'react';
import {Document,Page,Text,StyleSheet,renderToBuffer} from '@react-pdf/renderer';
const h=React.createElement;
const styles=StyleSheet.create({
 page:{paddingTop:78,paddingLeft:42,paddingRight:42,paddingBottom:64,fontFamily:'Helvetica',fontSize:11,lineHeight:1.45,color:'#152537'},
 watermark:{position:'absolute',top:26,left:42,right:42,textAlign:'center',fontFamily:'Helvetica-Bold',fontSize:11,color:'#8B1E1E',borderBottomWidth:1,paddingBottom:8},
 footer:{position:'absolute',bottom:25,left:42,right:42,textAlign:'center',fontSize:9,color:'#8B1E1E'},
 heading:{fontFamily:'Helvetica-Bold',fontSize:14,marginBottom:10},
 metadata:{fontSize:9,marginBottom:12},
 paragraph:{marginBottom:8}
});
const flag='DRAFT FOR COUNSEL REVIEW / NOT EXECUTED';
// Built-in PDF Helvetica supports WinAnsi. Reject other characters instead of substituting or silently losing them.
const printable=/^[\x20-\x7e\xa0-\xff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122\r\n\t]*$/;
export async function renderContractDraftPdf(draft){
 const {document,quoteId,quoteVersion,digest,templateDigest}=draft;
 if(typeof document!=='string'||document.length<100||document.length>200000||!printable.test(document)||
   /\S{181,}/.test(document)||typeof quoteId!=='string'||!printable.test(quoteId))throw Error('PDF unavailable');
 const paragraphs=document.split(/\r?\n/).filter(line=>line.trim()!=='');
 const pdf=h(Document,{title:'Internal institutional draft - not executed',author:'Playbook Series Inc.'},
  h(Page,{size:'LETTER',style:styles.page,wrap:true},
   h(Text,{fixed:true,style:styles.watermark},flag),
   h(Text,{style:styles.heading},'Internal agreement draft'),
   h(Text,{style:styles.metadata},'Quote '+quoteId+' / revision '+quoteVersion+'\nDocument SHA-256: '+digest+'\nTemplate SHA-256: '+templateDigest),
   ...paragraphs.map((line,i)=>h(Text,{key:i,style:styles.paragraph,orphans:2,widows:2},line)),
   h(Text,{fixed:true,style:styles.footer,render:({pageNumber,totalPages})=>flag+'  |  '+pageNumber+' of '+totalPages})
  ));
 return renderToBuffer(pdf);
}
