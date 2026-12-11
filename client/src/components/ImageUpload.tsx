import {useEffect,useId,useRef,useState} from 'react';

export const imageUploadLimit=5*1024*1024;
type ImageChoice={file:File;previewType:string};

export function ImageUpload({label,savedUrl,choice,removed,onChange,onRemove}:{
  label:string;savedUrl?:string;choice:ImageChoice|null;removed:boolean;
  onChange:(item:ImageChoice|null)=>void;onRemove:(remove:boolean)=>void;
}) {
  const input=useRef<HTMLInputElement>(null);
  const inputId=useId();
  const request=useRef(0);
  const [preview,setPreview]=useState('');
  const [error,setError]=useState('');
  const [checking,setChecking]=useState(false);
  const [dragging,setDragging]=useState(false);
  useEffect(()=>{
    if (!choice) {setPreview('');return;}
    const url=URL.createObjectURL(new Blob([choice.file],{type:choice.previewType}));
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[choice]);
  useEffect(()=>()=>{request.current++;},[]);
  async function choose(file?:File) {
    if (!file) return;
    const id=++request.current;
    setError('');setChecking(true);
    try {
      if (file.size>imageUploadLimit) throw new Error('Choose an image no larger than 5 MB.');
      const prefix=new Uint8Array(await file.slice(0,12).arrayBuffer());
      const type=[137,80,78,71,13,10,26,10].every((byte,index)=>prefix[index]===byte)?'image/png':
        prefix[0]===255 && prefix[1]===216 && prefix[2]===255?'image/jpeg':
        String.fromCharCode(...prefix.slice(0,4))==='RIFF' && String.fromCharCode(...prefix.slice(8,12))==='WEBP'?'image/webp':'';
      if (!type) throw new Error('Choose a PNG, JPEG, or WebP image.');
      if (request.current===id) {onRemove(false);onChange({file,previewType:type});}
    } catch (failure) {
      if (request.current===id) setError(failure instanceof Error?failure.message:'Unable to open this image.');
    } finally {
      if (request.current===id) setChecking(false);
    }
  }
  function cancel() {
    request.current++;setError('');setChecking(false);onChange(null);onRemove(false);
    if (input.current) input.current.value='';
  }
  return <section aria-label={label} className="space-y-3 rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex h-24 w-36 max-w-full shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-2">
        {choice && preview?<img src={preview} alt="Selected logo preview" className="max-h-full max-w-full object-contain"
          onError={()=>{onChange(null);setError('The selected image could not be previewed. Choose a valid image.');}}/>:
          savedUrl && !removed?<img src={savedUrl} alt="Current business logo" className="max-h-full max-w-full object-contain"/>:
          <span className="text-xs text-slate-600">No logo</span>}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="font-semibold">{label}</h3>
        <p id={inputId+'-hint'} className="text-xs text-slate-600">PNG, JPEG or WebP, up to 5 MB and 4096 × 4096 pixels. The saved image is optimized automatically.</p>
        <div className={`rounded-lg border border-dashed px-3 py-2 text-sm ${dragging?'border-blue-500 bg-blue-50':'border-slate-300'}`}
          onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)}
          onDrop={event=>{event.preventDefault();setDragging(false);if (!input.current?.disabled && !input.current?.matches(':disabled')) void choose(event.dataTransfer.files[0]);}}>
          <input ref={input} id={inputId} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" aria-label={label}
            aria-describedby={inputId+'-hint'} className="sr-only"
            onChange={event=>{void choose(event.target.files?.[0]);event.target.value='';}}/>
          <button type="button" className="rounded-md px-1 py-1 font-semibold text-blue-800 underline focus-visible:outline-blue-600"
            onClick={()=>input.current?.click()}>{choice || savedUrl?'Replace image':'Browse files'}</button>
          <span className="text-slate-600"> or drag an image here</span>
        </div>
        {choice && <p className="break-all text-sm">{choice.file.name} · Selected for saving</p>}
        {checking && <p role="status" className="text-sm">Checking image…</p>}
        {removed && <p role="status" className="text-sm">The logo will be removed when you save.</p>}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <div className="flex flex-wrap gap-3 text-sm">
          {choice && <button type="button" className="font-semibold text-slate-700 underline" onClick={cancel}>Cancel selected image</button>}
          {savedUrl && !choice && <button type="button" className="font-semibold text-slate-700 underline" onClick={()=>{setError('');onRemove(!removed);}}>
            {removed?'Keep saved logo':'Remove logo on save'}
          </button>}
        </div>
      </div>
    </div>
  </section>;
}
