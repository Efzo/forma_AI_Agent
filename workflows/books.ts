import type { WorkspaceScope } from '../lib/auth';
import { inWorkspace } from '../lib/workspace-scope';
import { openPdf, requireBook } from '../lib/books';
import { put, get, mutate } from '../lib/store';
import type { Book } from '../lib/types';
import { check } from '../lib/errors';
async function inspect(id:string, scope?:WorkspaceScope) {
  'use step';
  return inWorkspace(scope, async () => {
    const pdf=await openPdf(id);
    try {check(pdf.numPages>0 && pdf.numPages<=2000,422,'Books must have 1–2,000 pages.');
      const book=await requireBook(id,false);book.pages=pdf.numPages;await put('books',id,book);return pdf.numPages;
    } finally {await pdf.loadingTask.destroy();}
  });
}
async function extractBatch(id:string,first:number,last:number,scope?:WorkspaceScope) {
  'use step';
  return inWorkspace(scope, async () => {
    const pdf=await openPdf(id);let textPages=0,characters=0;
    try {for(let n=first;n<=last;n++) {
      const p=await pdf.getPage(n);const content=await p.getTextContent();
      const text=content.items.map(item=>'str' in item ? item.str+('hasEOL' in item && item.hasEOL?'\n':' '):'').join('').replaceAll('\u0000',' ').trim();
      check(text.length<=100000,422,'A page contains too much text. Split this book into smaller volumes.');
      characters+=text.length;if(text.length>=20)textPages++;
      await put('pages',`${id}_${n}`,{bookId:id,page:n,text});p.cleanup();
    }} finally {await pdf.loadingTask.destroy();}
    await mutate<Book,void>('books',id,b=>{check(b,404,'Book removed.');b.processedPages=Math.max(b.processedPages,last);return {value:b,result:undefined};});
    return {textPages,characters};
  });
}
async function finish(id:string,textPages:number,error:string,scope?:WorkspaceScope) {
  'use step';
  return inWorkspace(scope, async () => {
    const book=await get<Book>('books',id);if(!book)return;
    book.textPages=textPages;book.status=error?'failed':'ready';book.error=error;
    book.warning='Text retrieval does not interpret diagrams. Attach a screenshot in chat or agent tasks for visual analysis. PDF page positions may differ from printed page numbers.';
    await put('books',id,book);
  });
}
export async function indexBook(id:string,scope?:WorkspaceScope) {
  'use workflow';
  let textPages=0,characters=0;
  try {
    const total=await inspect(id,scope);
    for(let n=1;n<=total;n+=40) {const batch=await extractBatch(id,n,Math.min(total,n+39),scope);textPages+=batch.textPages;characters+=batch.characters;if(characters>20_000_000)throw Error('Extracted text exceeds 20 million characters. Split the book.');}
    await finish(id,textPages,textPages?'':'No readable text found. Run OCR on scanned PDFs and upload again.',scope);
  } catch(e) {await finish(id,textPages,e instanceof Error ? e.message.slice(0,400):'Could not index the PDF. Try an unlocked text-based PDF.',scope);}
}
