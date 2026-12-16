function requireCheck(ok,reason){if(!ok)throw Error(reason)}
export const usd=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export function cents(input){
 const value=String(input).trim();
 requireCheck(/^\d+(\.\d{1,2})?$/.test(value),'Enter a positive dollar amount with up to two decimal places.');
 const [whole,fraction='']=value.split('.');
 const amount=Number(whole+fraction.padEnd(2,'0'));
 requireCheck(Number.isSafeInteger(amount)&&amount>0,'Check the amount.');
 return amount
}
export function price(kind,amount,count){
 requireCheck(['rate','honorarium'].includes(kind),'Select an offer type.');
 const unit=cents(amount),total=kind==='rate'?unit*count:unit;
 requireCheck(Number.isSafeInteger(total),'Check the workshop total.');
 return {kind,unit,total}
}
