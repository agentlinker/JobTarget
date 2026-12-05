use super::{err, Profile, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tauri::ipc::Channel;
use tokio::{net::TcpStream, sync::Mutex, time::timeout};
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, Message};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;
pub type SocketCache = Arc<Mutex<Option<Socket>>>;

pub fn duration(p: &Profile, name: &str, fallback:u64) -> Duration {
    Duration::from_millis(p.runtime[name].as_u64().unwrap_or(fallback).clamp(1,3_600_000))
}
pub fn headers(p: &Profile) -> Result<reqwest::header::HeaderMap> {
    use reqwest::header::{HeaderMap,HeaderName,HeaderValue};
    let mut result=HeaderMap::new();
    if let Some(values)=p.runtime["headers"].as_object() {
        for (key,val) in values {
            let name=HeaderName::from_bytes(key.as_bytes()).map_err(|_|"请求头名称无效")?;
            if matches!(name.as_str(),"authorization"|"x-api-key"|"cookie"|"proxy-authorization"|"host"|"connection"|"content-length"|"transfer-encoding") || name.as_str().starts_with("sec-websocket-") {return Err("保留请求头不可覆盖".into())}
            result.insert(name,HeaderValue::from_str(val.as_str().ok_or("请求头无效")?).map_err(|_|"请求头无效")?);
        }
    }
    Ok(result)
}

pub async fn websocket(p:&Profile, mut url:reqwest::Url, mut body:Value, events:&Channel<Value>, cache:SocketCache) -> Result<()> {
    let reuse=p.runtime["transport"]=="websocket-cached";
    let mut socket=match cache.lock().await.take(){
        Some(socket)=>socket,
        None=>{
            url.set_scheme(if url.scheme()=="https"{"wss"}else{"ws"}).map_err(|_|"WebSocket 地址无效")?;
            let mut request=url.as_str().into_client_request().map_err(|_|"WebSocket 地址无效")?;
            request.headers_mut().extend(headers(p)?);
            request.headers_mut().insert("authorization",format!("Bearer {}",p.key).parse().map_err(|_|"模型凭据无效")?);
            timeout(duration(p,"websocketConnectTimeoutMs",10_000),connect_async(request)).await
                .map_err(|_|"WebSocket 连接超时")?.map_err(|_|"WebSocket 握手失败，请核对服务支持及凭据")?.0
        }
    };
    let object=body.as_object_mut().ok_or("模型请求格式无效")?;
    object.remove("stream"); object.remove("background"); object.insert("type".into(),json!("response.create"));
    socket.send(Message::Text(body.to_string().into())).await.map_err(|_|"WebSocket 写入失败")?;
    events.send(json!({"kind":"headers","status":200,"type":"text/event-stream"})).map_err(err)?;
    loop {
        let next=timeout(duration(p,"streamIdleTimeoutMs",60_000),socket.next()).await.map_err(|_|"模型流空闲超时")?;
        let frame=next.ok_or("WebSocket 提前结束")?.map_err(|_|"WebSocket 流中断")?;
        let raw=match frame {Message::Text(v)=>v,Message::Close(_)=>return Err("WebSocket 提前关闭".into()),_=>continue};
        let event:Value=serde_json::from_str(&raw).map_err(|_|"WebSocket 事件格式无效")?;
        let kind=event["type"].as_str().ok_or("WebSocket 事件缺少类型")?;
        let packet=format!("event: {}\ndata: {}\n\n",kind,event);
        events.send(json!({"kind":"bytes","bytes":packet.as_bytes()})).map_err(err)?;
        if matches!(kind,"response.completed"|"response.failed"|"response.incomplete"|"error") {
            if reuse && kind=="response.completed"{*cache.lock().await=Some(socket);}
            events.send(json!({"kind":"end"})).map_err(err)?;
            return Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;
    use tokio_tungstenite::tungstenite::handshake::server::{Request,Response};

    #[tokio::test]
    async fn cached_responses_use_one_authenticated_socket_and_two_terminal_snapshots(){
        let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address=listener.local_addr().unwrap();
        let server=tokio::spawn(async move{
            let (incoming,_)=listener.accept().await.unwrap();
            let mut socket=tokio_tungstenite::accept_hdr_async(incoming,|req:&Request,res:Response|{
                assert_eq!(req.uri().path(),"/v1/responses");
                assert_eq!(req.headers()["authorization"],"Bearer fixture-key");
                assert_eq!(req.headers()["x-fixture-tag"],"fixture");
                Ok(res)
            }).await.unwrap();
            for index in 0..2{
                let msg=socket.next().await.unwrap().unwrap();
                let event:Value=serde_json::from_str(msg.to_text().unwrap()).unwrap();
                assert_eq!(event["type"],"response.create");
                assert_eq!(event["input"],json!([index]));
                assert!(event.get("stream").is_none());
                socket.send(Message::Text(json!({"type":"response.completed","response":{"status":"completed"}}).to_string().into())).await.unwrap();
            }
        });
        let p=Profile{protocol:"openai-responses".into(),base:String::new(),model:"fixture".into(),key:"fixture-key".into(),
            runtime:json!({"transport":"websocket-cached","headers":{"x-fixture-tag":"fixture"}})};
        let cache=SocketCache::default();
        for i in 0..2{
            let url=reqwest::Url::parse(&format!("http://{address}/v1/responses")).unwrap();
            websocket(&p,url,json!({"stream":true,"input":[i]}),&Channel::new(|_|Ok(())),cache.clone()).await.unwrap();
        }
        server.await.unwrap();
    }
}
