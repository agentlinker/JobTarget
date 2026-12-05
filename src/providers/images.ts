import type { ImageContent } from '@earendil-works/pi-ai';
import type { ChatAttachment } from '../core/chat-composer';
import type { PiModelOptions } from '../core/pi-config';

export async function prepareChatImages(files:ChatAttachment[],model?:PiModelOptions):Promise<ImageContent[]>{
  const images=files.filter(f=>/\.(png|jpe?g)$/i.test(f.originalFile.name));
  if(!images.length)return [];
  if(!model?.input?.includes('image'))throw Error('所选模型未启用图片输入，请移除图片或切换模型');
  const limits=model.inputLimits?.images;
  if(images.length>Math.min(limits?.maxPerRequest??3,limits?.maxPerMessage??3))throw Error('图片数量超过模型限制');
  return Promise.all(images.map(async ({originalFile:file})=>{
    const mimeType=/\.png$/i.test(file.name)?'image/png':'image/jpeg';
    const resize=limits?.resize;
    if(!resize)return {type:'image',mimeType,data:file.base64};
    const bytes=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0));
    const image=await createImageBitmap(new Blob([bytes],{type:mimeType}));
    try {
    const scale=Math.min(1,(resize.maxWidth??image.width)/image.width,(resize.maxHeight??image.height)/image.height);
    if(scale===1 && !resize.jpegQuality && file.base64.length<=(resize.maxBytes??Infinity))return {type:'image',mimeType,data:file.base64};
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.floor(image.width*scale));canvas.height=Math.max(1,Math.floor(image.height*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法调整图片尺寸');
    for(;;){
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',(resize.jpegQuality??85)/100).split(',')[1];
      if(data&&data.length<=(resize.maxBytes??Infinity))return {type:'image',mimeType:'image/jpeg',data};
      if(canvas.width===1&&canvas.height===1)throw Error('图片无法缩小到配置的字节限制');
      canvas.width=Math.max(1,Math.floor(canvas.width*0.75));canvas.height=Math.max(1,Math.floor(canvas.height*0.75));
    }
    } finally {image.close();}
  }));
}
