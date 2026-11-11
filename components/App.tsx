'use client';
import { useState } from 'react';
import AgentWorkspace from './AgentWorkspace';
import ChatApp from './ChatApp';
import StudyWorkspace from './StudyWorkspace';
import './theme.css';

export default function App() {
  const [mode, setMode] = useState<'study' | 'agent' | 'chat'>('study');
  return mode === 'study' ? <StudyWorkspace onAgent={() => setMode('agent')} onChat={() => setMode('chat')}/> : mode === 'agent' ? <AgentWorkspace onStudy={() => setMode('study')} onChat={() => setMode('chat')}/> : <ChatApp onStudy={() => setMode('study')} onAgent={() => setMode('agent')}/>;
}
