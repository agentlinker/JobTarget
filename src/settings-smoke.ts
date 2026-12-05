import {emit} from "@tauri-apps/api/event";
import {invoke} from "@tauri-apps/api/core";
import {listModels} from "./models";
import type {ModelProfile} from "./core/model-settings";

function check(value:unknown,message:string){if(!value)throw Error(message)}
async function waitFor(read:()=>boolean,label:string){
  const deadline=Date.now()+12000;
  while(Date.now()<deadline){if(read())return;await new Promise(ok=>setTimeout(ok,30))}
  throw Error(label+" · "+(document.querySelector('[role="alert"]')?.textContent ?? document.querySelector('button[aria-current="page"]')?.textContent ?? ""));
}
const button=(label:string)=>[...document.querySelectorAll("button")].find(b=>b.textContent===label);

export async function checkModelSettings(model:ModelProfile){
  const name=model.model;
  let denied=false;
  try{await invoke("begin",{message:"未验证模型",modelId:model.id,version:model.version})}
  catch(error){denied=String(error).includes("流式与工具测试")}
  check(denied,"尚未验证的模型被允许启动 Agent");
  button("模型设置")!.click();
  const card=()=>[...document.querySelectorAll('article')].find(el=>el.querySelector('h2')?.textContent===model.name);
  await waitFor(()=>!!card(),'缺少服务连接');
  check(![...document.querySelectorAll('summary')].some(s=>s.textContent==='按模型验证') && !button('测试文本连接') && !button('测试流式与工具'),'首页仍显示模型测试入口');
  [...card()!.querySelectorAll('button')].find(b=>b.textContent==='编辑配置')!.click();
  const item=(id:string)=>[...document.querySelectorAll<HTMLElement>('.model-editor-item')].find(el=>el.querySelector<HTMLInputElement>('[aria-label="模型 ID"]')?.value===id);
  const variant=()=>item(name);
  const action=(label:string)=>[...(variant()?.querySelectorAll('button')??[])].find(b=>b.textContent===label);
  const probe='测试流式与工具',text='测试文本连接';
  await waitFor(()=>!!action(text),"未找到目标模型的连接测试");
  const other=item('default')!;
  const otherOutput=other.querySelector<HTMLInputElement>('[aria-label="最大输出 maxTokens"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(otherOutput,'1234');
  otherOutput.dispatchEvent(new Event('input',{bubbles:true}));
  await waitFor(()=>[...other.querySelectorAll('button')].find(b=>b.textContent===text)?.disabled===true && !action(text)?.disabled,'测试目标未隔离');
  action(text)!.click();
  await waitFor(()=>variant()?.textContent?.includes("文本连接测试通过")===true,"文本测试未通过");
  action(probe)!.click();
  await waitFor(()=>variant()?.textContent?.includes("流式与工具测试通过")===true,"工具测试未通过");
  check(otherOutput.value==='1234','测试刷新丢失了另一行的草稿');
  const rows=await listModels(),saved=rows.find(p=>p.id===model.id);
  check(saved?.textTestedAt&&saved.capabilitiesTestedAt&&!rows.find(p=>p.id===model.connectionId)?.capabilitiesTestedAt,"测试结果没有按具体模型保存");
  if(model.protocol==="openai-responses"){
    action(text)!.click();
    await waitFor(()=>!!action("取消测试"),"缺少取消操作");
    // The fixture holds the connection open to test native request cancellation.
    await new Promise(ok=>setTimeout(ok,200));
    action("取消测试")!.click();
    await waitFor(()=>document.querySelector('[role="alert"]')?.textContent?.includes("测试已取消")===true,"取消后的反馈错误");
    action(text)!.click();
    await waitFor(()=>document.querySelector('[role="alert"]')?.textContent?.includes("HTTP 404")===true,"服务错误未提示 HTTP 状态");
    check(!document.querySelector('[role="alert"]')?.textContent?.includes("private-fixture"),"错误暴露服务响应内容");
    action(text)!.click();
    await waitFor(()=>variant()?.textContent?.includes("文本连接测试通过")===true,"同一配置重试失败");
  }
  button("教练")!.click();
  await waitFor(()=>!!document.querySelector('button[aria-label="模型选项"]'),"教练未显示模型入口");
  const popup=document.querySelector<HTMLButtonElement>('button[aria-label="模型选项"]')!;
  popup.click();
  const select=document.querySelector<HTMLSelectElement>('[aria-label="对话模型"]')!;
  const provider=document.querySelector<HTMLSelectElement>('[aria-label="对话服务商"]')!;
  provider.value=model.connectionId!; provider.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>[...select.options].some(o=>o.dataset.profileId===model.id && !o.textContent?.includes("需验证")),"验证后模型仍不可选");
  if(model.protocol!=="anthropic-messages") await waitFor(()=>[...select.options].some(o=>o.value==="custom-only"),"自定义连接目录未载入");
  check([...select.options].some(o=>o.value==="default"),"未显示手工模型");
  select.value=model.model;select.dispatchEvent(new Event("change",{bubbles:true}));
  const effort=document.querySelector<HTMLSelectElement>('[aria-label="思考强度"]')!,fast=document.querySelector<HTMLInputElement>('[aria-label="Fast 模式"]')!;
  await waitFor(()=>!effort.disabled&&!fast.disabled,"模型能力未加载");
  effort.value="high";effort.dispatchEvent(new Event("change",{bubbles:true}));fast.click();
  document.querySelector<HTMLDialogElement>('dialog[open]')!.close();
  await waitFor(()=>/high.*Fast 开/.test(popup.textContent??""),"聊天入口未显示所选推理参数");
  const draft=document.querySelector<HTMLTextAreaElement>('textarea[aria-label="消息"]')!;
  await waitFor(()=>!draft.disabled,"会话尚未就绪");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(draft,"请查询本机练习概况，再复核一次，最后告诉我回执编号。");
  draft.dispatchEvent(new Event("input",{bubbles:true}));await waitFor(()=>!button("发送")?.disabled,"输入没有生效");
  draft.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
  await waitFor(()=>!!button("停止"),"按 Enter 后未开始回复");
  await waitFor(()=>!!button("停止")&&!![...document.querySelectorAll(".chat-history>p:not(.user)")].at(-1)?.textContent?.includes("JT"),"流式结束前没有显示回执文本");
  await emit("protocol-stream-visible");
  await waitFor(()=>!!button("发送")&&!button("停止"),"运行没有结束");
  const receipt=[...document.querySelectorAll('details.turn-details')].at(-1);
  check(receipt?.textContent?.includes("read_practice_summary")&&receipt.querySelector("summary")?.textContent?.includes("2 次"),"会话中未看到两个工具回执");

}

export async function checkNewPreset(provider: string) {
  if (provider === 'saved-OpenAI') {
    await waitFor(() => !!button('模型设置'), '缺少模型设置入口');
    document.querySelector<HTMLButtonElement>('[aria-label="模型选项"]')!.click();
    await waitFor(() => !!document.querySelector('[aria-label="对话模型"] option[value="new-catalog-model"]'), '旧连接没有自动载入目录');
    const models = await listModels();
    const defaultModel=models.find(p=>p.model==='default')!;
    const manual=models.find(p=>p.model==='manual-model')!;
    check(defaultModel.capabilitiesTestedAt && manual.capabilitiesTestedAt && manual.context?.windowTokens===32000,
      '升级影响了已有模型的验证或显式窗口');
    const added = models.find(p=>p.model==='added-in-editor');
    if (added) {
      check(added.context?.windowTokens===256000 && added.inferenceCapabilities?.efforts.includes('high') &&
        added.inferenceCapabilities.fast && added.modelOptions?.maxTokens===4096 && !added.capabilitiesTestedAt && defaultModel.context?.windowTokens===96000 && defaultModel.runtime?.thresholdPercent===83 && manual.runtime?.thresholdPercent===83,
        '离线重启没有保留手工模型或窗口兜底');
      return;
    }
    check(defaultModel.context?.configuredWindowTokens===null && defaultModel.context.windowTokens===272000,'默认窗口未生效');
    document.querySelector<HTMLDialogElement>('dialog[open]')!.close();
    button('模型设置')!.click();
    await waitFor(()=>!!button('编辑配置'),'缺少模型配置入口');
    check(!!button('＋ 添加模型') && !document.body.textContent?.includes('模型连接与压缩策略') && !document.body.textContent?.includes('全局上下文'),'模型设置首页未精简');
    button('编辑配置')!.click();
    const fill = (el: HTMLInputElement,value:string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    };
    await waitFor(()=>!!document.querySelector('[aria-label="默认上下文窗口"]'),'连接窗口未打开');
    const kbInput=document.querySelector<HTMLInputElement>('[aria-label="默认上下文窗口"]')!;
    check(kbInput.valueAsNumber===272 && kbInput.checkValidity() && document.querySelector<HTMLInputElement>('[aria-label="自动压缩阈值"]')?.value==='95' ,'旧窗口没有准确换算为 KB');
    fill(kbInput,'96');
    fill(document.querySelector<HTMLInputElement>('[aria-label="自动压缩阈值"]')!,'83');
    const plus=()=>document.querySelector<HTMLButtonElement>('[aria-label="新增一行模型"]');
    await waitFor(()=>!!plus(),'缺少新增模型行');
    plus()!.click();
    await waitFor(()=>document.querySelectorAll('.model-config-row').length===3,'未新增模型行');
    const row=document.querySelectorAll('.model-config-row')[2];
    fill(row.querySelector<HTMLInputElement>('[aria-label="模型 ID"]')!,'added-in-editor');
    fill(row.querySelector<HTMLInputElement>('input[type="number"]')!,'256');
    fill(row.querySelector<HTMLInputElement>('[aria-label="最大输出 maxTokens"]')!,'4096');
    const high=[...row.querySelectorAll('label')].find(l=>l.textContent==='high')!;
    high.querySelector('input')!.click();
    [...row.querySelectorAll('label')].find(l=>l.textContent==='Fast')!.querySelector('input')!.click();
    button('保存模型配置')!.click();
    await waitFor(()=>!!button('编辑配置'),'编辑模型保存失败');
    const updated=await listModels();
    check(updated.find(p=>p.id===defaultModel.id)?.capabilitiesTestedAt===defaultModel.capabilitiesTestedAt &&
      updated.find(p=>p.id===manual.id)?.inferenceCapabilities?.fast && updated.find(p=>p.id===manual.id)?.context?.windowTokens===32000,
      '编辑其他行改变了已有验证、窗口或能力');
    return;
  }
  const draftText = '今天应该先准备什么？';
  const draft = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="消息"]');
  await waitFor(() => !!draft() && !draft()!.disabled, '初始会话未就绪');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(draft(), draftText);
  draft()!.dispatchEvent(new Event('input', {bubbles: true}));
  await waitFor(() => !!button('发送') && !button('发送')!.disabled, '草稿未就绪');
  button('发送')!.click();
  await waitFor(() => !!document.querySelector('[role="alert"] button'), '缺少前往设置入口');
  document.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
  const select = () => document.querySelector<HTMLSelectElement>('[aria-label="模型厂商"]');
  await waitFor(() => !!select(), '缺少厂商选择');
  const choose = (value: string) => { select()!.value=value; select()!.dispatchEvent(new Event('change',{bubbles:true})); };
  choose('custom');
  await waitFor(() => !!document.querySelector('[aria-label="接口地址"]'), '缺少自定义配置');
  choose(provider);
  const key = () => document.querySelector<HTMLInputElement>('input[aria-label="API Key"]');
  await waitFor(() => !!key() && !document.querySelector('[aria-label="接口地址"]'), '预设仍要求手填服务地址');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(key(),'fixture');
  key()!.dispatchEvent(new Event('input',{bubbles:true}));
  await waitFor(() => !button('连接并开始聊天')?.disabled, '密钥未生效');
  button('连接并开始聊天')!.click();
  if (provider === 'DeepSeek') {
    await waitFor(() => document.querySelector('[role="alert"]')?.textContent?.includes('HTTP 401') === true, '预设失败无反馈');
    const saved = await listModels();
    check(saved.length === 1 && !saved[0].capabilitiesTestedAt, '失败预设被启用或重复保存');
    button('验证并开始聊天')!.click();
  }
  const savedModel = () => document.querySelector('button[aria-label="模型选项"]');
  await waitFor(() => !!savedModel() && draft()?.value === draftText,'未返回原会话或丢失草稿');
  const saved = await listModels();
  check(saved.length === 1 && saved[0].name === provider && saved[0].capabilitiesTestedAt &&
    savedModel()?.textContent?.includes(saved[0].model),'未选中已通过验证的模型');
  if (provider === 'OpenAI') {
    const showPicker = () => document.querySelector<HTMLButtonElement>('button[aria-label="模型选项"]')!.click();
    const catalog = () => document.querySelector<HTMLSelectElement>('[aria-label="对话模型"]');
    const has = (id:string) => Array.from(catalog()?.options ?? []).some(option => option.value === id);
    showPicker();
    await waitFor(() => has('fixture-retired'), '聊天框未显示已保存的目录');
    document.querySelector<HTMLDialogElement>('dialog[open]')!.close();
    button('模型设置')!.click();
    await waitFor(()=>!!button('编辑配置'),'设置未载入');
    check(!button('刷新模型列表'),'刷新不应出现在列表页');
    button('编辑配置')!.click();
    await waitFor(()=>!!button('刷新模型列表'),'编辑界面未显示刷新入口');
    const manualWindow=document.querySelector<HTMLInputElement>('.model-config-row [aria-label="上下文窗口"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(manualWindow,'448');
    manualWindow.dispatchEvent(new Event('input',{bubbles:true}));
    button('刷新模型列表')!.click();
    await waitFor(() => !!document.querySelector('.error')?.textContent?.includes('HTTP 403'), '目录刷新失败无反馈');
    button('刷新模型列表')!.click();
    await waitFor(()=>document.querySelector('[role="status"]')?.textContent?.includes('66 个模型')===true,'刷新未合并目录');
    button('保存模型配置')!.click();
    await waitFor(()=>!!button('编辑配置'),'没有返回连接列表');
    button('教练')!.click();
    await waitFor(()=>!!savedModel(),'未回到聊天');
    showPicker();
    await waitFor(() => has('fixture-chat') && !has('fixture-retired'), '刷新没有替换已下线的目录项');
    catalog()!.value='fixture-chat'; catalog()!.dispatchEvent(new Event('change',{bubbles:true}));
    await waitFor(() => button('验证并使用此模型')?.disabled === false, '无法选择目录模型');
    button('验证并使用此模型')!.click();
    await waitFor(() => savedModel()?.textContent?.includes('fixture-chat') === true && draft()?.value === draftText,
      '验证目录模型后丢失选择或草稿');
    document.querySelector<HTMLDialogElement>('dialog[open]')!.close();
    const profiles = await listModels();
    check(profiles.find(p=>p.id===saved[0].id)?.context?.windowTokens===448000 && profiles.length===66 && profiles.find(p=>p.model==='fixture-chat')?.context?.windowTokens===96000 &&
      profiles.find(p=>p.model==='fixture-chat')?.catalogLimits?.maxTokens===6144 && profiles.find(p=>p.id===saved[0].id)?.capabilitiesTestedAt === saved[0].capabilitiesTestedAt,
      '选择目录模型破坏了原模型的测试状态');
  }
  if(provider==='Anthropic'){
    button('模型设置')!.click();
    await waitFor(()=>!!button('编辑配置'),'连接未显示');
    button('编辑配置')!.click();
    await waitFor(()=>!!button('刷新模型列表'),'缺少 Anthropic 刷新入口');
    button('刷新模型列表')!.click();
    await waitFor(()=>document.querySelector('[role="status"]')?.textContent?.includes('2 个模型')===true,'Anthropic 分页不完整');
    button('保存模型配置')!.click();
    await waitFor(()=>!!button('编辑配置'),'未保存 Anthropic 模型');
    const second=(await listModels()).find(p=>p.model==='fixture-page-2');
    check(second?.context?.windowTokens===180000 && second?.catalogLimits?.maxTokens===20000,'Anthropic 容量未保存');
    button('教练')!.click();
    await waitFor(()=>draft()?.value===draftText,'返回会话后没有恢复草稿');
  }
  button('发送')!.click();
  await waitFor(() => document.querySelector('.chat-history')?.textContent?.includes('预设聊天成功') === true, '新连接首轮聊天失败');
}
