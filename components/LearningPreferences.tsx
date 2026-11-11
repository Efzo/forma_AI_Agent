'use client';
import { useId, useRef } from 'react';
import { Settings2, X } from 'lucide-react';

const presets = [
  { id: 'simple', label: 'Keep it simple', text: 'Explain simply, step by step. Use a worked example and check my understanding.' },
  { id: 'deep', label: 'Go deeper', text: 'Give a rigorous explanation. Define notation, state assumptions, derive results step by step, and discuss limitations.' },
  { id: 'socratic', label: 'Help me work it out', text: 'Ask one Socratic question at a time. Wait for my answer. Give hints before revealing the solution.' },
  { id: 'concise', label: 'Keep it concise', text: 'Give a concise explanation with the key points and a short example. Avoid unnecessary detail.' },
];

export default function LearningPreferences({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId(), descriptionId = useId();
  const preset = presets.find(p => p.text === value)?.id || 'custom';
  return <>
    <button type="button" className="text-button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}><Settings2 size={12}/>How I like to learn</button>
    <dialog className="learning-preferences-dialog" ref={dialog} aria-labelledby={headingId} aria-describedby={descriptionId} onClick={e => {
      if (e.target !== e.currentTarget) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dialog.current?.close();
    }}>
      <div className="preferences-heading"><h2 id={headingId}>How I like to learn</h2><button type="button" className="icon-button" aria-label="Close learning preferences" onClick={() => dialog.current?.close()}><X size={18}/></button></div>
      <form method="dialog" className="preferences-form">
        <div className="preferences-body">
          <p id={descriptionId}>Choose how Forma explains things. Your conversation and reading position stay where they are.</p>
          <label>Start with a style<select value={preset} onChange={e => { const choice = presets.find(p => p.id === e.target.value); if (choice) onChange(choice.text); }}>{presets.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}<option value="custom">My own preferences</option></select></label>
          <label>Make it yours<textarea value={value} maxLength={1000} rows={4} onChange={e => onChange(e.target.value)}/></label>
          <p className="preferences-note">Changes apply to your next question. Previous answers stay unchanged.</p>
        </div>
        <div className="preferences-footer"><button className="primary-button" type="submit">Done</button></div>
      </form>
    </dialog>
  </>;
}
