import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';

export function ContextHelp({term,children}:{term:string;children:ReactNode}) {
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const panel=useRef<HTMLSpanElement>(null);
  const [position,setPosition]=useState<{left:number;top:number}>();
  useEffect(()=>{
    if (!position) return;
    const close=()=>setPosition(undefined);
    const outside=(event:PointerEvent)=>{
      const target=event.target as Node;
      if (!trigger.current?.contains(target) && !panel.current?.contains(target)) close();
    };
    const escape=(event:KeyboardEvent)=>{
      if (event.key==='Escape') {close();trigger.current?.focus();}
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    window.addEventListener('resize',close);
    window.addEventListener('scroll',close,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape);
      window.removeEventListener('resize',close);
      window.removeEventListener('scroll',close,true);
    };
  },[position]);
  return <>
    <button ref={trigger} type="button" aria-label={'Help with '+term} aria-expanded={!!position} aria-controls={position?id:undefined}
      className="ml-1 inline-grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold text-blue-800 hover:bg-blue-100 focus-visible:outline focus-visible:outline-blue-700"
      onClick={()=>{
        if (position) {setPosition(undefined);return;}
        const rect=trigger.current?.getBoundingClientRect();
        if (rect) setPosition({left:Math.max(12,Math.min(rect.left,window.innerWidth-292)),top:Math.min(rect.bottom+5,window.innerHeight-115)});
      }}><span aria-hidden="true" className="grid h-4 w-4 place-items-center rounded-full border leading-none">?</span></button>
    {position && createPortal(<span ref={panel} id={id} role="note" aria-label={term}
      style={position} className="fixed z-[100] block max-h-[35vh] w-[280px] max-w-[calc(100vw-24px)] overflow-auto rounded-lg border border-slate-200 bg-white p-3 text-left text-sm font-normal text-slate-800 shadow-xl">
      {children}
    </span>,document.body)}
  </>;
}
