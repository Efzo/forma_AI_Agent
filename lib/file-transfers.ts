type TransferCallbacks = {
  disabled: () => boolean;
  onFiles: (files: File[]) => void;
  onDragging: (dragging: boolean) => void;
};

// Bind at the workspace level so drops and screenshot pastes work over the composer too.
export function bindFileTransfers(target: EventTarget, callbacks: TransferCallbacks) {
  let depth = 0;
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const enter = (event: Event) => {
    const e = event as DragEvent;
    if (!hasFiles(e)) return;
    e.preventDefault(); depth++; callbacks.onDragging(true);
  };
  const over = (event: Event) => {
    const e = event as DragEvent;
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = callbacks.disabled() ? 'none' : 'copy';
  };
  const leave = (event: Event) => {
    if (!hasFiles(event as DragEvent)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) callbacks.onDragging(false);
  };
  const drop = (event: Event) => {
    const e = event as DragEvent;
    const files = Array.from(e.dataTransfer?.files || []);
    if (!hasFiles(e) && !files.length) return;
    e.preventDefault(); depth = 0; callbacks.onDragging(false);
    if (files.length && !callbacks.disabled()) callbacks.onFiles(files);
  };
  const paste = (event: Event) => {
    const e = event as ClipboardEvent;
    const files = Array.from(e.clipboardData?.files || []);
    if (!files.length) return;
    e.preventDefault();
    if (!callbacks.disabled()) callbacks.onFiles(files);
  };
  const reset = () => { depth = 0; callbacks.onDragging(false); };
  const handlers = { dragenter: enter, dragover: over, dragleave: leave, drop, paste, blur: reset, dragend: reset };
  for (const [type, handler] of Object.entries(handlers)) target.addEventListener(type, handler);
  return () => { for (const [type, handler] of Object.entries(handlers)) target.removeEventListener(type, handler); };
}

export function validateAttachmentBatch(existing: { bytes: number }[], chosen: File[]) {
  if (existing.length + chosen.length > 8) throw Error('Attach up to eight files.');
  if (chosen.some(f => !f.size || f.size > 20 * 1024 * 1024)) throw Error('Each attachment must be nonempty and 20 MB or smaller.');
  if (existing.reduce((n, f) => n + f.bytes, 0) + chosen.reduce((n, f) => n + f.size, 0) > 40 * 1024 * 1024) throw Error('Attachments must total 40 MB or less.');
}
