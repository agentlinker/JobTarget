import {invoke} from "@tauri-apps/api/core";
import type {TokenUsage} from "./core/conversations";
import type {ModelTurn} from "./providers/types";

export class AssistantTurnWriter {
  private readonly messageId=crypto.randomUUID();
  private text="";
  private written="";
  private pending:Promise<void>=Promise.resolve();
  private lastScheduled=0;
  private error:unknown;

  constructor(private readonly id:number){}

  append(delta:string){
    this.text+=delta;
    if(Date.now()-this.lastScheduled<150)return;
    this.lastScheduled=Date.now();
    const snapshot=this.text;
    this.pending=this.pending.then(async()=>{
      if(!this.error)await this.write(snapshot);
    }).catch(error=>{this.error=error});
  }

  private async write(text:string,turn?:ModelTurn,usage?:TokenUsage){
    await invoke("save_assistant_turn",{id:this.id,messageId:this.messageId,text,native:turn?.native,usage});
    this.written=text;
  }

  async flush(){
    await this.pending;
    if(this.error)throw this.error;
    if(this.text!==this.written)await this.write(this.text);
  }

  async complete(turn:ModelTurn,usage:TokenUsage){
    await this.pending;
    if(this.error)throw this.error;
    this.text=turn.text||this.text;
    await this.write(this.text,turn,usage);
  }
}
