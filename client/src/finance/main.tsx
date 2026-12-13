import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BrandMark} from '../components/BrandMark';
import {paymentJson,paymentMoney,PaymentSubmission,ReceivingBank} from '../components/PaymentSubmission';
import {tenderTimeLabel} from '../types/tender-schedule';

const capability=/^#([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
if (location.hash) history.replaceState(null,'','/finance');

type View={reference:string;version:number;company:string;outstanding:number;bank:Record<string,string>;pending:boolean;dueAt:number|null};
const endpoint='/api/finance/payment';
const headers=()=>({Authorization:'Bearer '+capability,'Content-Type':'application/json'});

function FinancePage() {
  const [view,setView]=useState<View>();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState(capability?'':'Open the finance link shared by your billing contact.');
  useEffect(()=>{
    if (!capability) return;
    const request=new AbortController();
    paymentJson<View>(endpoint,{headers:headers(),credentials:'omit',signal:request.signal})
      .then(result=>{if(!request.signal.aborted)setView(result);})
      .catch(failure=>{if(!request.signal.aborted)setError(failure.message);});
    return ()=>request.abort();
  },[]);
  return <main className="mx-auto max-w-2xl space-y-4 p-4 sm:p-8">
    <div className="flex items-center gap-3"><BrandMark/><h1 className="text-xl font-bold">NexTrade payment submission</h1></div>
    {error?<p role="alert" className="rounded-lg border bg-white p-4">{error}</p>:!view?<p role="status">Loading payment instructions…</p>:
      <>
        <section className="rounded-lg border bg-white p-4">
          <h2 className="font-semibold">{view.company}</h2>
          <p>Quotation {view.reference} · Version {view.version}</p>
          <p>Outstanding <strong>{paymentMoney(view.outstanding)}</strong></p>
          {view.dueAt&&<p>Payment deadline {tenderTimeLabel(new Date(view.dueAt).toISOString())}</p>}
        </section>
        <ReceivingBank bank={view.bank}/>
        {view.pending||pending?<p role="status" className="rounded-lg border bg-white p-4">A payment reference is pending bank verification.</p>:
          <PaymentSubmission finance send={payload=>paymentJson(endpoint,{method:'POST',headers:headers(),credentials:'omit',body:JSON.stringify(payload)})}
            onSubmitted={()=>setPending(true)}/>}
      </>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<FinancePage/>);
