import {prepareChatImages} from './providers/images';

export async function checkImage(){
  const source=document.createElement('canvas');
  source.width=160;source.height=80;
  const paint=source.getContext('2d')!;
  paint.fillStyle='green';paint.fillRect(0,0,160,80);
  const original=source.toDataURL('image/png').split(',')[1];
  const [image]=await prepareChatImages([{content:'图片',reviewed:true,originalFile:{name:'fixture.png',base64:original}}],
    {input:['text','image'],inputLimits:{images:{resize:{maxWidth:32,maxBytes:2400,jpegQuality:80}}}});
  if(image.mimeType!=='image/jpeg'||image.data.length>2400)throw Error('图片编码或体积上限未生效');
  const resized=await createImageBitmap(new Blob([Uint8Array.from(atob(image.data),c=>c.charCodeAt(0))],{type:image.mimeType}));
  try{if(resized.width!==32||resized.height!==16)throw Error('图片未按比例缩放');}
  finally{resized.close();}
}
