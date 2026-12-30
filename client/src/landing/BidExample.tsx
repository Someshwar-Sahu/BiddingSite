import React,{useState} from 'react';

const price=(amount:number)=>'₹'+amount.toLocaleString('en-IN');
const names=['Bidder A','Bidder B','Bidder C'];
export function BidExample({initialSale=false,walkthrough=false}:{initialSale?:boolean;walkthrough?:boolean}){
  const [sale,setSale]=useState(initialSale);
  const [step,setStep]=useState(walkthrough?0:2);
  const direction=sale?1:-1;
  const prefix=sale?'H':'L';
  const points=names.map((name,i)=>({name,x:62+i*173,y:85+direction*(1-i)*46,amount:1000+direction*i*50})).slice(0,step+1);
  const best=points[step];
  return <div className={'nt-example'+(sale?' nt-sale':'')} id="example">
    <div className="nt-between"><span className="nt-caption">Sample bids</span><span className="nt-lot">Lot 01 · Steel</span></div>
    <div className="nt-switch" role="group" aria-label="Auction type">
      <button type="button" aria-pressed={!sale} onClick={()=>setSale(false)}>Purchase</button>
      <button type="button" aria-pressed={sale} onClick={()=>setSale(true)}>Sale</button>
    </div>
    <div aria-live="polite" aria-atomic="true">
      <div className="nt-between nt-result">
        <div><span>{sale?'Highest':'Lowest'} offer per unit</span><strong>{price(best.amount)}</strong></div>
        <div className="nt-leader"><b>{prefix}1</b> {best.name}</div>
      </div>
      <svg className="nt-chart" role="img" aria-label={points.map(p=>p.name+' '+price(p.amount)).join(', ')} viewBox="0 0 470 174">
        <defs><linearGradient id="ntFill" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".18"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/>
        </linearGradient></defs>
        {[39,85,131].map(y=><path key={y} d={'M16 '+y+'H454'} stroke="#dce3ed" strokeDasharray="4 5"/>)}
        <path fill="url(#ntFill)" d={'M62 146 L'+points.map(p=>p.x+' '+p.y).join(' L')+' L'+best.x+' 146Z'}/>
        <polyline points={points.map(p=>p.x+','+p.y).join(' ')} stroke="currentColor" strokeWidth="3" fill="none"/>
        {points.map(p=><g key={p.name} textAnchor="middle">
          {p===best&&<circle cx={p.x} cy={p.y} r="12" fill="currentColor" opacity=".13"/>}
          <circle cx={p.x} cy={p.y} r="5.5" fill="white" stroke="currentColor" strokeWidth="3"/>
          <text x={p.x} y={p.y-16} fontSize="16" fontWeight="700" fill="#172f50">{price(p.amount)}</text>
          <text x={p.x} y="167" fontSize="15" fill="#455972">{p.name}</text>
        </g>)}
      </svg>
      <p className="nt-rule">{sale?'Forward auction · Bids rise by at least ₹50.':'Reverse auction · Bids fall by at least ₹50.'}</p>
    </div>
    {walkthrough&&<div className="nt-walk">
      <button className="nt-btn" type="button" onClick={()=>setStep((step+1)%3)}>{step===2?'Restart example':'Show next bid'}</button>
      <span>Bid {step+1} of 3</span>
    </div>}
  </div>;
}
