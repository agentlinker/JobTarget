import type { PiRuntime } from '../core/pi-config.ts';

function wait(ms:number,signal:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}

// Retry only the model request. The Agent executes tools after a complete, validated turn.
export async function retryRequest<T>(run:()=>Promise<T>, policy:PiRuntime['retryPolicy'],signal:AbortSignal,started:()=>boolean){
  for(let attempt=0;;attempt++){
    signal.throwIfAborted();
    try{return await run();}
    catch(error){
      signal.throwIfAborted();
      if(!policy || started())throw error;
      const fields=error as {status?:number;failureCode?:string;retryAfterMs?:number};
      const code=fields.failureCode ?? (fields.status===429?'RATE_LIMIT':fields.status===408?'TIMEOUT':
        fields.status && fields.status>=500?'SERVER':undefined);
      if(policy.mode==='normal' && (attempt >= (policy.maxRetries??2) || !code ||
        !(policy.retryableCodes??['EMPTY_RESPONSE','RATE_LIMIT','SERVER','TIMEOUT','TRANSPORT']).includes(code)))throw error;
      const backoff=policy.backoff,cap=backoff?.maxDelayMs??10000,jitter=backoff?.jitterRatio??0.1;
      if((fields.retryAfterMs??0)>cap)throw error;
      const delay=Math.min(cap,(backoff?.initialDelayMs??500)*2**Math.min(attempt,30)*(1+jitter*(2*Math.random()-1)));
      await wait(Math.max(delay,fields.retryAfterMs??0),signal);
    }
  }
}
