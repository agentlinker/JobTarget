import {cp,mkdir} from "node:fs/promises";
const destination=new URL("../public/pdf-assets/",import.meta.url);
const source=new URL("../node_modules/pdfjs-dist/",import.meta.url);
await mkdir(destination,{recursive:true});
for(const [input,output] of [["build/pdf.worker.min.mjs","pdf.worker.min.mjs"],["cmaps","cmaps"],["standard_fonts","standard_fonts"],["wasm","wasm"],["LICENSE","LICENSE"]]){
 await cp(new URL(input,source),new URL(output,destination),{recursive:true});
}
