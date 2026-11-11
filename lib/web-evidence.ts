import type { Response } from 'openai/resources/responses/responses';
import { publicUrl,type WebSource } from './web';
export function mergeSources(...groups:WebSource[][]):WebSource[] {
  const found=new Map<string,WebSource>();
  for(const source of groups.flat()){try{const url=publicUrl(source.url).href;if(!found.has(url)||found.get(url)?.title===url)found.set(url,{...source,url,title:source.title.slice(0,240)||url});}catch{}}
  return [...found.values()].slice(0,60);
}
const label=(text:string)=>text.replace(/[\[\]\\\n\r]/g,' ').slice(0,100)||'Source';
export function webEvidence(response:Pick<Response,'output'>,known:WebSource[]=[]){
  const sources:WebSource[]=[...known];const paragraphs:string[]=[];let searched=false,unresolvedCitations=0;
  for(const item of response.output){
    if(item.type==='web_search_call'){
      searched=true;
      if('sources' in item.action && item.action.sources)for(const source of item.action.sources)if('url' in source && typeof source.url==='string')sources.push({url:source.url,title:source.url,accessedAt:new Date().toISOString()});
    }
    if(item.type!=='message')continue;
    for(const part of item.content){
      if(part.type!=='output_text')continue;
      let text=part.text;const citations=part.annotations.filter(a=>a.type==='url_citation');
      for(const citation of [...citations].sort((a,b)=>b.start_index-a.start_index)){
        try{
          const url=publicUrl(citation.url).href;sources.push({url,title:citation.title,accessedAt:new Date().toISOString()});
          if(citation.start_index>=0&&citation.end_index>citation.start_index&&citation.end_index<=text.length){text=text.slice(0,citation.start_index)+`[${label(citation.title)}](<${url}>)`+text.slice(citation.end_index);}
        }catch{}
      }
      paragraphs.push(text.replace(/cite[^]*/g,()=>{unresolvedCitations++;return '[source reference unavailable]';}));
    }
  }
  return {content:paragraphs.join('\n\n'),sources:mergeSources(sources),searched,unresolvedCitations};
}
