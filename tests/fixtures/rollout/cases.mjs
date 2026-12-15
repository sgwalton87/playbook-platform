import {quote,approveQuote,sign} from './partnerships.mjs';
export const credit=()=>({paid:true,finance:true,campus:quote.campus,seller:quote.seller,forContract:quote.id,cents:quote.eligibleCredit});
export const approved=approveQuote(quote,credit());
export const evidence={authorized:true,independentChannel:true,workInbox:true,archived:true,reviewed:true,current:true,route:'campus',ref:'SIM-1',revision:JSON.stringify(approved),a:quote.campusSigner,b:quote.sellerSigner};
export const agreement=sign(approved,evidence);
export const profile={verified:true,issuedPO:true,seller:quote.seller,bankOwner:quote.seller,payee:quote.seller,currency:'USD',organizations:{BILL:'SIM-NONPROFIT-AR'},routes:['BILL'],financeApproved:true};
export const gates={supplier:true,issuedPO:true,privacy:true,security:true,accessibility:true,partnerAdmin:true,program:true,reporting:true,deposit:false};
export const viewer={active:true,cohort:'pilot',tenant:'Cypress',award:'DEMO-01',revision:1,aggregate:true};
export const review=r=>({snapshot:r,author:'analyst',reviewer:'independent',finance:'finance',signer:'officer'});
export const event=(inv,seq,gross,fee=0)=>({organization:inv.organization,seller:inv.seller,route:inv.route,providerId:inv.providerId,ref:inv.ref,currency:'USD',seq,eventId:'E'+seq,verified:true,readback:true,receipt:'SIM-'+seq,gross,fee,deposit:gross-fee});

// Fictional statement inputs, never applied to another agreement.
export const demoReceipts=Object.freeze({partial:500000,fee:1000,returned:200000});
