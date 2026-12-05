import { Channel, invoke } from "@tauri-apps/api/core";
type Packet =
  | { kind: "headers"; status: number; type: string; retryAfter?:string }
  | { kind: "bytes"; bytes: number[] }
  | { kind: "end" };

export function nativeFetch(id: number): typeof fetch {
  return async (_url, init) => {
    if (typeof init?.body !== "string") throw Error("请求缺少 JSON 正文");
    const body = JSON.parse(init.body), signal=init.signal;
    signal?.throwIfAborted();
    const requestId=crypto.randomUUID();
    return new Promise<Response>((resolve, reject) => {
      let sink: ReadableStreamDefaultController<Uint8Array>, ended=false;
      const stop=()=>{void invoke("cancel_transport",{id,requestId}).catch(()=>{})};
      const detach=()=>{ended=true;signal?.removeEventListener("abort",abort)};
      const fail=(cause:unknown)=>{
        if(ended)return;
        detach();
        const error=cause instanceof Error?cause:new Error(String(cause));
        sink.error(error);reject(error);
      };
      const abort=()=>{stop();fail(signal?.reason??new DOMException("已取消","AbortError"))};
      const stream=new ReadableStream<Uint8Array>({
        start(controller){sink=controller},
        cancel(){if(!ended){detach();stop()}}
      });
      const events = new Channel<Packet>();
      events.onmessage = p => {
        if(ended)return;
        if(p.kind==="headers")resolve(new Response(stream,{status:p.status,headers:{"content-type":p.type,...(p.retryAfter?{"retry-after":p.retryAfter}:{})}}));
        else if(p.kind==="bytes")sink.enqueue(Uint8Array.from(p.bytes));
        else{detach();sink.close()}
      };
      signal?.addEventListener("abort",abort,{once:true});
      const sdkBeta=new Headers(init.headers).get("anthropic-beta");
      void invoke("responses",{id,requestId,body,events,sdkBeta}).catch(fail);
    });
  };
}
