const amount=day=>2**(day-1)/100;
const dollars=day=>amount(day).toLocaleString('en-US',{style:'currency',currency:'USD'});
export function pennyChart(day=28){
 const days=Array.from({length:31},(_,i)=>i+1);
 const y=d=>182-156*amount(d)/amount(31);
 const line=182-156*1e6/amount(31);
 return `<article class="penny">
 <small>One cent · 30 doublings</small>
 <h2>A penny into a million</h2>
 <p>Each day doubles the previous balance. Follow the bars to find the first day above the dashed line.</p>
 <svg viewBox="0 0 340 212" role="img" aria-label="Balances for days 25 through 31. Day 27 is below one million dollars. Day 28 is the first day above it.">
 <text x="5" y="17">$10.74M</text><path d="M5 26H334 M5 182H334" stroke="#c8d6df"/>
 ${days.slice(-7).map((d,i)=>`<rect x="${83+36*i}" y="${y(d)}" width="24" height="${182-y(d)}" fill="${d===day?'#cf540e':d<28?'#668299':'#117064'}"/><text x="${95+36*i}" y="201" text-anchor="middle">${d}</text>`).join('')}
 <text x="5" y="${line-4}">$1M</text><path d="M5 ${line}H334" stroke="#8f3509" stroke-width="1.6" stroke-dasharray="4 3"/><text x="5" y="201">Day</text></svg>
 <label for="day">Explore all 31 days</label>
 <output for="day" aria-live="polite">Day ${day} · ${dollars(day)}</output>
 <input id="day" type="range" min="1" max="31" value="${day}">
 <details><summary>See every daily balance</summary><table><thead><tr><th>Day</th><th>Balance</th></tr></thead><tbody>${days.map(d=>`<tr><th scope="row">${d}</th><td>${dollars(d)}</td></tr>`).join('')}</tbody></table></details></article>`
}
export function explore(input){
 const day=Number(input.value),panel=input.closest('.penny');
 panel.querySelector('output').textContent='Day '+day+' · '+dollars(day);
 panel.querySelectorAll('rect').forEach((bar,i)=>bar.setAttribute('fill',i+25===day?'#cf540e':i<3?'#668299':'#117064'));
 return day
}
