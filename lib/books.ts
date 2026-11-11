import { getDocumentProxy } from 'unpdf';
import { get, put, byField } from './store';
import { readBytes, requireFile } from './files';
import { check } from './errors';
import type { Book, Passage } from './types';
export async function requireBook(id: string, ready=true) {
  const book=await get<Book>('books',id); check(book,404,'Book not found.'); check(!ready || book.status==='ready',409,'This book is not ready. Wait for indexing or inspect its error.'); return book;
}
export async function openPdf(id: string) {
  return getDocumentProxy(new Uint8Array(await readBytes(await requireFile(id))),{disableFontFace:true,maxImageSize:1});
}
export async function page(id:string,num:number):Promise<Passage> {
  const book=await requireBook(id);check(Number.isInteger(num) && num>=1 && num<=book.pages,400,'Choose a page within the book.');
  const p=await get<Passage>('pages',`${id}_${num}`);check(p,404,'Page text is unavailable.');return {page:p.page,text:p.text.slice(0,12000)};
}
export function rankPassages(pages:Passage[],query:string):Passage[] {
  const words=[...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[])].filter(w=>!['the','and','what','this','book','explain','please','about','with','from','that','how'].includes(w));
  const hits:{passage:Passage;score:number}[]=[];
  for(const p of pages) for(let start=0;start<p.text.length;start+=1600) {
    const text=p.text.slice(start,start+2000), lower=text.toLowerCase();
    const score=words.reduce((n,w)=>n+(lower.split(w).length-1),0);
    if(score) hits.push({passage:{page:p.page,text},score});
  }
  return hits.sort((a,b)=>b.score-a.score).slice(0,6).map(h=>h.passage);
}
export async function searchBook(id:string,query:string,range?:{start:number;end:number}) {await requireBook(id);const pages=await byField<Passage>('pages','bookId',id);return rankPassages(range?pages.filter(p=>p.page>=range.start&&p.page<=range.end):pages,query);}
export async function newBook(id:string) {
  const file=await requireFile(id);check(file.kind==='book',400,'This upload is not a textbook.');
  const old=await get<Book>('books',id);if(old)return old;
  const book:Book={id,title:file.name,status:'indexing',createdAt:file.createdAt,bytes:file.bytes,pages:0,processedPages:0,textPages:0,warning:'',error:''};
  await put('books',id,book); await put('chats',id,{id,title:file.name,bookId:id,messages:[],updated:Date.now()}); return book;
}
export function cite(text:string,id:string,evidence:Passage[]) {
  const allowed=new Set(evidence.map(p=>p.page));
  return text.replace(/\[p\.\s*(\d+)\]/g,(_,n)=>allowed.has(Number(n))?`[p. ${n}](/api/books/${id}/pdf#page=${n})`:'[page reference unavailable]');
}
