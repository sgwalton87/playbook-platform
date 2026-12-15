import {buildCompassFromScholarData} from '../../../lib/scholar-data/scholarApplicationData.ts';
import {inferCompassGoals} from '../../../lib/compass/GoalEngine.ts';
import {download,clearFile} from './pdf.mjs';
import {usd} from './offers.mjs';

const presets=[
 ['College · Nursing','Registered nurse',48,1450,5100,42000,28000],
 ['Workforce · IT support','IT support technician',0,3050,3050,0,0],
 ['Apprenticeship · Electrical','Electrician',36,2650,4250,2700,600],
 ['Community college · Design','Digital designer',24,1800,3650,8500,4200],
 ['College · Business','Operations analyst',48,1350,4650,48000,29000],
 ['Workforce · Retail','Retail team lead',0,2750,2750,0,0],
 ['Build my own','My career',0,0,0,0,0]
];
const fields=['Career goal','Months in training','Monthly take-home during training','Monthly take-home after training','Total tuition, fees & supplies','Total grants & scholarships'];
const buckets=[
 ['Home & essentials',['Housing share',950],['Groceries',245],['Phone & Wi-Fi',75],['Health & personal care',55],['Help at home',75]],
 ['Getting around',['Transit or rideshare',90],['Car payment',0],['Gas, insurance & parking',0]],
 ['My everyday spending',['Coffee & boba',36],['Food delivery',64],['Streaming & music',22],['Gaming & in-app purchases',18],['Sneakers & clothes',60],['Hair, nails & skin care',45],['Going out',55]],
 ['Future me',['Emergency savings',100],['Credit card payments',0],['Trips & big goals',60]]
];
const expenses=buckets.flatMap(b=>b.slice(1)).concat([['',0],['',0],['',0]]);
const paths=[0,1].map(i=>({preset:i,values:presets[i].slice(1)}));
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const cents=v=>Math.round(Number(v)*100);
const sum=rows=>rows.reduce((s,r)=>s+cents(r[1]),0);
const cash=n=>Number.isInteger(n/100)?usd(n).replace('.00',''):usd(n);
let year=1,shock=0,course='Biology',reflection='',choice=0;
const situations=[['Ordinary month',0],['Phone repair',185],['Car repair',480],['Concert tickets',125],['Extra shift',-90]];
export function simulate(values,monthly,year,shock){
 const [name,months,training,career,tuition,aid]=values;
 const duration=Number(months),net=Math.max(0,cents(tuition)-cents(aid)),elapsed=12*year;
 const pay=m=>m<=duration?cents(training):cents(career);
 const total=m=>Math.min(m,duration)*cents(training)+Math.max(0,m-duration)*cents(career)-m*monthly-net-shock;
 const income=pay(elapsed);
 return {name,net,income,left:income-monthly-shock,total:total(elapsed),series:[1,2,3,4,5].map(y=>total(y*12)),phase:elapsed<=duration?'In training':'Working'}
}
const num=(key,val,months=false)=>'<input type="number" required min="0" step="'+(months?'1':'.01')+'" data-field="'+key+'" value="'+val+'">';
const text=(key,val,placeholder='')=>'<input maxlength="65" data-field="'+key+'" value="'+esc(val)+'" placeholder="'+placeholder+'">';
const options=(labels,idx)=>labels.map((label,i)=>'<option value="'+i+'" '+(idx===i?'selected':'')+'>'+label+'</option>').join('');
function card(path,i){
 const school=[0,3,4].includes(path.preset);
 const symbol=school?'<path d="M5 27L36 12L67 27L36 41Z M16 33V47Q36 63 56 47V33M65 28V46"/>':'<rect x="9" y="22" width="54" height="32" rx="5"/><path d="M27 21V13H45V21M10 33Q36 47 62 33M36 36V44"/>';
 const banner='<div class="route"><div>PATH '+(i?'B':'A')+'<br><b>'+(school?'Study first':path.preset===2?'Earn & learn':path.preset===6?'Your choice':'Start earning')+'</b></div><svg width="72" height="66" viewBox="0 0 72 66" fill="none" stroke="#ffbd73" stroke-width="3" stroke-linejoin="round" aria-hidden="true">'+symbol+'</svg></div>';
 return '<section class="path">'+banner+'<label>Choose a route<select data-pick="'+i+'">'+options(presets.map(p=>p[0]),path.preset)+'</select></label>'+
 fields.map((f,j)=>'<label>'+f+(j>1?' ($)':'')+(j===0?text('p'+i+j,path.values[j]):num('p'+i+j,path.values[j],j===1))+'</label>').join('')+'</section>'
}
function trajectory(results){
 const all=results.flatMap(r=>r.series);
 const min=Math.min(0,...all),max=Math.max(0,...all);
 const y=v=>136-116*(v-min)/(max-min||1),x=i=>24+70*i;
 const line=(points,color,dash)=>'<polyline points="'+points.map((v,i)=>x(i)+','+y(v)).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="3" stroke-dasharray="'+dash+'"/>'+points.map((v,i)=>'<circle cx="'+x(i)+'" cy="'+y(v)+'" r="4" fill="'+color+'"><title>'+cash(v)+'</title></circle>').join('');
 return '<div class="trend"><b>After planned expenses</b><p><span style="color:#086454">● A · '+esc(results[0].name)+'</span> &nbsp; <span style="color:#9d490f">◆ B · '+esc(results[1].name)+'</span></p>'+
 '<svg aria-label="Five-year balance trend. Exact figures follow in the table." role="img" viewBox="0 0 340 175"><rect width="340" height="175" rx="10" fill="#f3f7fa"/><rect x="'+(x(year-1)-13)+'" y="8" height="140" width="26" rx="9" fill="#d5e9e5"/>'+
 '<path d="M20 '+y(0)+' H322" stroke="#90a3ac"/><text x="2" y="'+y(0)+'" font-size="11">$0</text>'+
 line(results[0].series,'#086454','none')+line(results[1].series,'#b6540e','6 4')+
 [1,2,3,4,5].map((n,i)=>'<text font-size="11" text-anchor="middle" x="'+x(i)+'" y="164">Year '+n+'</text>').join('')+'</svg></div>'
}
export function life(main){
 main.innerHTML='<div class="lab"><small>Life Lab &nbsp; / &nbsp; Future me</small><h1>Two paths. One real budget.</h1><p>Try a degree, a paid apprenticeship or a job right away. Change any example to match what you know. All figures are fictional USD amounts, not salary estimates.</p>'+
 '<div class="task"><label>Try a course from a sample plan<select id="course">'+['Biology','Algebra','English'].map(n=>'<option '+(course===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label><b id="goal"></b><br><button id="suggest">Use this suggested pair</button> Replaces both path examples.</div>'+
 '<div class="pair">'+paths.map(card).join('')+'</div>'+
 '<div class="compare"><label>Compare at the end of year <output id="yearLabel">'+year+'</output><input id="year" type="range" min="1" max="5" value="'+year+'"></label><div id="outcome" aria-live="polite"></div></div>'+
 '<h2>Where does my money go?</h2><p>Enter monthly totals in dollars. Try counting how many times you buy something each month. Three $6 drinks a week cost about $78 a month.</p>'+
 '<div id="spend"></div><div id="ticker"></div><section class="pair">'+buckets.map(([name,...items])=>'<div class="path"><h3>'+name+'</h3>'+items.map(item=>'<label class="expense">'+item[0]+num('e'+expenses.indexOf(item),item[1])+'</label>').join('')+'</div>').join('')+'</section>'+
 '<h3>Make room for my extras</h3>'+expenses.slice(-3).map(([name,v],i)=>'<div class="expense"><label>Extra '+(i+1)+text('x'+i,name,['Team dues','Pet care','Art supplies'][i])+'</label><label>Monthly $'+num('e'+(expenses.length-3+i),v)+'</label></div>').join('')+
 '<label>Try a one-time surprise this month<select id="shock">'+options(situations.map(([n,v])=>n+(v?' · '+cash(-v*100):'')),shock)+'</select></label>'+
 '<section class="task"><h2>What would I choose?</h2><div id="tip"></div><label>My choice<select id="pick">'+options(['Still exploring','Path A','Path B'],choice)+'</select></label><label>My next step<textarea id="reflect" maxlength="400" placeholder="Who could help me check these costs?">'+esc(reflection)+'</textarea></label><button id="lifePdf">Download my comparison (PDF)</button></section></div>';
 const get=id=>main.querySelector('#'+id);
 function update(){
  const plan=buildCompassFromScholarData({courses:[{name:course}],goals:paths.map(p=>({title:p.values[0]}))});
  get('goal').textContent=inferCompassGoals({courses:plan.courses.map(c=>({name:c.title}))})[0];
  get('yearLabel').textContent=year;
  const valid=plan.goals.length===2&&[...main.querySelectorAll('input[type=number]')].every(el=>el.validity.valid&&el.valueAsNumber<=Number.MAX_SAFE_INTEGER/100000)&&paths.every(p=>p.values[0].trim());
  clearFile(get('lifePdf'));
  const version=Symbol();get('lifePdf').version=version;
  get('lifePdf').disabled=!valid;
  if(!valid){get('outcome').textContent='Check both career names and use nonnegative amounts with up to two decimal places. Training months must be whole numbers.';get('ticker').textContent='';get('spend').textContent='';get('tip').textContent='';return}
  const base=sum(expenses),extra=situations[shock][1]*100;
  const results=paths.map(p=>simulate(p.values,base,year,extra));
  const amounts=results.map(r=>r.left);
  const line=(a,b)=>'<div class="expense">'+a+'<b>'+b+'</b></div>';
  get('outcome').innerHTML='<div class="pair">'+results.map((r,i)=>'<div><strong>'+(i?'B':'A')+' · '+esc(r.name)+'</strong><br>'+r.phase+' · Month '+year*12+'<div class="balance" style="color:'+(r.left<0?'#ffb591':'#8ff0ce')+'">'+cash(r.left)+'</div>'+(r.left<0?'Monthly shortfall':'Left this month')+line('Take-home',cash(r.income))+line('Net education cost',cash(r.net))+line('After '+year+' yr',cash(r.total))+'</div>').join('')+'</div>';
  get('ticker').innerHTML=amounts.map((v,i)=>'<span>'+(i?'B':'A')+(v<0?' short':' left')+'<b>'+cash(Math.abs(v))+'</b></span>').join('');
  get('spend').innerHTML='<b>Monthly plan · '+cash(base)+'</b>'+results.map((r,i)=>'<p>Path '+(i?'B':'A')+' · '+cash(r.income)+' income − '+cash(base)+' planned '+(extra?' · '+cash(-extra)+' surprise':'')+' = <b>'+cash(r.left)+'</b></p><progress aria-label="Budget used for path '+i+'" max="'+Math.max(1,r.income,-extra+r.income)+'" value="'+Math.max(0,base+Math.max(extra,0))+'"></progress>').join('');
  get('tip').innerHTML='<p>'+(Math.min(...amounts)<0?'Try reducing a cost or increasing take-home by '+cash(-Math.min(...amounts))+' to cover both paths this month.':'Both paths cover this month. What would you do with the difference of '+cash(Math.abs(amounts[0]-amounts[1]))+'?')+'</p><h3>Five-year comparison</h3><p>Total take-home less monthly plans and net education cost, with the surprise counted once. Savings are set aside. No loan interest, raises or investment returns assumed. Each year is a separate what-if.</p>'+trajectory(results)+'<table><thead><tr><th>Year</th><th>Path A</th><th>Path B</th></tr></thead><tbody>'+results[0].series.map((v,i)=>'<tr><th>'+(i+1)+'</th><td>'+cash(v)+'</td><td>'+cash(results[1].series[i])+'</td></tr>').join('')+'</tbody></table>';
  get('lifePdf').onclick=e=>download(e.currentTarget,'My Life Lab comparison',[
   ...results.map((r,i)=>{
    const [,months,training,after,cost,grants]=paths[i].values;
    return {title:(i?'B':'A')+'   /   '+r.name,lines:[
     presets[paths[i].preset][0]+'   /   '+months+' months of training',
     'Monthly take-home   /   In training '+cash(cents(training))+'   /   Working '+cash(cents(after)),
     'Education '+cash(cents(cost))+'   /   Grants '+cash(cents(grants))+'   /   Net '+cash(r.net),
     'Year '+year+'   /   Monthly balance '+cash(r.left)+'   /   Cumulative balance '+cash(r.total),
     'Years 1 to 5 after costs   /   '+r.series.map(cash).join('   /   ')]}
   }),
   {newPage:true,title:'My monthly plan   /   '+cash(base),lines:[...buckets.map(([name,...items])=>name+'   /   '+cash(sum(items))+'\n'+items.filter(x=>+x[1]).map(([k,v])=>k+' '+cash(cents(v))).join('   /   ')),
    ...expenses.slice(-3).filter(x=>+x[1]).map(([name,v])=>(name||'Extra')+'   '+cash(cents(v)))]},
   {title:'My next step',lines:[situations[shock][0]+'   '+cash(-extra),get('pick').selectedOptions[0].text+(choice?' · '+plan.goals[choice-1].title:''),reflection||'Still exploring']}
  ],'Practice projection   /   USD   /   No interest or raises assumed',()=>get('lifePdf')?.version===version);
 }
 main.querySelector('.lab').oninput=e=>{
  const el=e.target,k=el.dataset.field,v=el.value;
  if(k?.startsWith('p'))paths[+k[1]].values[+k[2]]=v;
  if(k?.startsWith('e'))expenses[+k.slice(1)][1]=v;
  if(k?.startsWith('x'))expenses[expenses.length-3+Number(k[1])][0]=v;
  if(el.id==='course')course=v;
  if(el.id==='year')year=+v;
  if(el.id==='shock')shock=+v;
  if(el.id==='reflect')reflection=v;
  if(el.id==='pick')choice=+v;
  update()
 };
 const set=(i,n)=>{paths[i]={preset:n,values:presets[n].slice(1)}};
 main.querySelectorAll('[data-pick]').forEach(el=>el.onchange=()=>{set(+el.dataset.pick,+el.value);life(main)});
 get('suggest').onclick=()=>{const pair={Biology:[0,1],Algebra:[2,4],English:[3,5]}[course];pair.forEach((n,i)=>set(i,n));life(main)};
 update()
}
