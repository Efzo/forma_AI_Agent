import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindFileTransfers, validateAttachmentBatch } from '../lib/file-transfers';

function transfer(type: string, data: Record<string, unknown>) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, data);
  return event;
}

test('workspace drops accept multiple files once, keep nested drag state, and leave text drags alone', () => {
  const target = new EventTarget(), states: boolean[] = [], received: File[][] = [];
  const files = [new File(['notes'], 'notes.txt'), new File(['%PDF-'], 'chapter.pdf')];
  const dataTransfer = { types: ['Files'], files, dropEffect: '' };
  const cleanup = bindFileTransfers(target, { disabled: () => false, onFiles: f => received.push(f), onDragging: d => states.push(d) });
  target.dispatchEvent(transfer('dragenter', { dataTransfer }));
  target.dispatchEvent(transfer('dragenter', { dataTransfer }));
  target.dispatchEvent(transfer('dragleave', { dataTransfer }));
  assert.equal(states.at(-1), true);
  const over = transfer('dragover', { dataTransfer }); target.dispatchEvent(over);
  assert.equal(over.defaultPrevented, true); assert.equal(dataTransfer.dropEffect, 'copy');
  const drop = transfer('drop', { dataTransfer }); target.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true); assert.deepEqual(received, [files]); assert.equal(states.at(-1), false);
  const text = transfer('drop', { dataTransfer: { types: ['text/plain'], files: [] } }); target.dispatchEvent(text);
  assert.equal(text.defaultPrevented, false);
  cleanup(); target.dispatchEvent(transfer('drop', { dataTransfer })); assert.equal(received.length, 1);
});

test('pasted screenshots are attached, ordinary text pastes remain editable, and busy uploads cannot race', () => {
  const target = new EventTarget(), received: File[][] = [];
  let busy = false;
  const cleanup = bindFileTransfers(target, { disabled: () => busy, onFiles: f => { busy = true; received.push(f); }, onDragging: () => {} });
  const image = new File(['image'], 'screenshot.png', { type: 'image/png' });
  const paste = transfer('paste', { clipboardData: { files: [image] } }); target.dispatchEvent(paste);
  assert.ok(paste.defaultPrevented); assert.equal(received[0][0].name, 'screenshot.png');
  const drop = transfer('drop', { dataTransfer: { types: ['Files'], files: [image] } }); target.dispatchEvent(drop);
  assert.ok(drop.defaultPrevented); assert.equal(received.length, 1);
  const text = transfer('paste', { clipboardData: { files: [] } }); target.dispatchEvent(text); assert.equal(text.defaultPrevented, false);
  cleanup();
});

test('attachment batches reject file and aggregate limits before uploading', () => {
  const file = (size: number) => ({ size } as File), mb = 1024 * 1024;
  assert.doesNotThrow(() => validateAttachmentBatch([{ bytes: 20 * mb }], [file(20 * mb)]));
  assert.throws(() => validateAttachmentBatch([], [file(0)]), /nonempty/);
  assert.throws(() => validateAttachmentBatch([], [file(21 * mb)]), /20 MB/);
  assert.throws(() => validateAttachmentBatch([{ bytes: 30 * mb }], [file(11 * mb)]), /40 MB/);
  assert.throws(() => validateAttachmentBatch(Array.from({ length: 8 }, () => ({ bytes: 1 })), [file(1)]), /eight/);
});
