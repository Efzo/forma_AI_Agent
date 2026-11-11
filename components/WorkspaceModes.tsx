import WorkspaceData from './WorkspaceData';
import { BookOpen, Layers3, MessageCircle } from 'lucide-react';
export default function WorkspaceModes({ active, onStudy, onAgent, onChat }: { active: 'study' | 'agent' | 'chat'; onStudy: () => void; onAgent: () => void; onChat: () => void }) {
  return <><nav className="workspace-modes" aria-label="Workspace mode"><button className={active === 'study' ? 'active' : ''} onClick={onStudy}><BookOpen size={16}/> Study workspace</button><span className="supporting-tools-label">SUPPORTING TOOLS</span><button className={active === 'agent' ? 'active' : ''} onClick={onAgent}><Layers3 size={16}/> Agent tasks</button><button className={active === 'chat' ? 'active' : ''} onClick={onChat}><MessageCircle size={16}/> Quick chat</button></nav><WorkspaceData/></>;
}
