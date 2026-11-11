import { check } from './errors';
import type { Message } from './types';
const identity=(m:Message)=>JSON.stringify({role:m.role,content:m.content.slice(0,12000),files:m.attachments?.map(a=>a.id)||[]});
export function mergeConversation(previous:Message[],incoming:Message[]):Message[] {
  if(!previous.length)return incoming;
  for(let count=Math.min(previous.length,incoming.length);count>0;count--) {
    const old=previous.slice(-count),next=incoming.slice(0,count);
    if(old.every((m,i)=>identity(m)===identity(next[i])))return [...previous,...incoming.slice(count)];
  }
  check(false,409,'This conversation changed in another tab. Refresh it before sending again.');
}
