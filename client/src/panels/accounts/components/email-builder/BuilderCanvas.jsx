import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Eraser, IndentDecrease, IndentIncrease,
  Italic, Link2, List, ListOrdered, Paintbrush, Strikethrough, Underline,
} from 'lucide-react';
import { blockLabel, richTextToHtml } from './blocks';

const FONT_FAMILIES = [
  { label: 'System sans', value: "'Segoe UI', Arial, Helvetica, sans-serif" },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia', value: "Georgia, 'Times New Roman', serif" },
  { label: 'Tahoma', value: 'Tahoma, Verdana, sans-serif' },
];
const FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32];
const TEXT_BLOCK_TYPES = new Set(['heading', 'text', 'footer', 'imageText']);
const IMAGE_BLOCK_TYPES = new Set(['logo', 'header', 'image', 'gallery']);

function InlineEditable({
  value,
  onChange,
  placeholder = '',
  className = '',
  style,
  as: Tag = 'div',
  singleLine = false,
  plainText = false,
  onEditingChange,
  onEditorFocus,
}) {
  const ref = useRef(null);
  const html = value ? richTextToHtml(value) : '';

  // Keep the DOM in sync with the right-side settings/editor, but never while
  // the user is typing inline (that would throw the caret to the start).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement === el) return;
    if (el.innerHTML !== html) el.innerHTML = html;
  }, [html]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.innerHTML !== html && document.activeElement !== el) el.innerHTML = html;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    if (plainText) {
      onChange(el.innerText || el.textContent || '');
      return;
    }
    let out = el.innerHTML || '';
    if (!el.textContent.trim() && !/<(br|div|p|li)\b/i.test(out)) out = '';
    onChange(out);
  };

  const handlePaste = (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    if (singleLine) document.execCommand('insertText', false, text.replace(/\s+/g, ' '));
    else document.execCommand('insertText', false, text);
  };

  const handleKeyDown = (event) => {
    if (singleLine && event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };

  return (
    <Tag
      ref={ref}
      className={`eb-inline-edit${className ? ` ${className}` : ''}`}
      style={style}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline={!singleLine}
      aria-label={placeholder || 'Edit text'}
      data-placeholder={placeholder}
      spellCheck
      onInput={emit}
      onBlur={() => { emit(); onEditingChange?.(false); }}
      onFocus={() => { onEditingChange?.(true); onEditorFocus?.(ref.current); }}
      onPaste={handlePaste}
      onKeyDown={handleKeyDown}
      onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
    />
  );
}

function textStyle(block) {
  const size = Number(block.size) || (block.type === 'heading' ? 26 : block.type === 'footer' ? 11.5 : 15);
  const previewSize = block.type === 'heading'
    ? Math.max(14, Math.min(28, Math.round(size * 0.7)))
    : block.type === 'footer'
      ? Math.max(9, Math.min(16, size))
      : Math.max(10, Math.min(24, size));
  return {
    fontFamily: block.fontFamily || undefined,
    color: block.color || undefined,
    textAlign: block.align || undefined,
    fontSize: `${previewSize}px`,
  };
}

function BlockPreview({ block, onUpdate, onEditingChange, onEditorFocus }) {
  const edit = (patch) => onUpdate?.(patch);

  switch (block.type) {
    case 'logo':
    case 'header':
    case 'image':
      return block.src
        ? <img className="eb-block-thumb" src={block.src} alt={block.alt || ''} />
        : <div className="eb-block-preview-muted">No image selected</div>;

    case 'heading':
      return (
        <InlineEditable
          className="eb-block-preview-text"
          style={{ ...textStyle(block), fontWeight: 800 }}
          value={block.text || ''}
          placeholder="Empty heading"
          onChange={(text) => edit({ text })}
          onEditingChange={onEditingChange}
          onEditorFocus={onEditorFocus}
        />
      );

    case 'text':
      return (
        <InlineEditable
          className="eb-block-preview-text"
          style={textStyle(block)}
          value={block.text || ''}
          placeholder="Empty text block"
          onChange={(text) => edit({ text })}
          onEditingChange={onEditingChange}
          onEditorFocus={onEditorFocus}
        />
      );

    case 'imageText':
      return (
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          {block.src ? <img className="eb-block-thumb" src={block.src} alt={block.alt || ''} style={{ width: 90, height: 70 }} /> : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <InlineEditable
              className="eb-block-preview-text"
              style={{ ...textStyle({ ...block, type: 'heading' }), fontWeight: 700 }}
              value={block.heading || ''}
              placeholder="Heading"
              onChange={(heading) => edit({ heading })}
              onEditingChange={onEditingChange}
              onEditorFocus={onEditorFocus}
            />
            <InlineEditable
              className="eb-block-preview-text"
              style={textStyle({ ...block, type: 'text' })}
              value={block.text || ''}
              placeholder="Text"
              onChange={(text) => edit({ text })}
              onEditingChange={onEditingChange}
              onEditorFocus={onEditorFocus}
            />
          </div>
        </div>
      );

    case 'gallery': {
      const images = (block.images || []).filter((img) => img?.src);
      return images.length ? (
        <div className="eb-block-thumb-row">
          {images.map((img, index) => <img key={index} src={img.src} alt={img.alt || ''} />)}
        </div>
      ) : <div className="eb-block-preview-muted">No images selected</div>;
    }

    case 'button':
      return (
        <div style={{ textAlign: block.align || 'center' }}>
          <InlineEditable
            as="span"
            singleLine
            plainText
            className="eb-inline-btn-label"
            value={block.label || ''}
            placeholder="Button"
            style={{
              display: 'inline-block',
              padding: '8px 18px',
              borderRadius: Number(block.radius ?? 8),
              background: block.backgroundColor || '#0284c7',
              color: block.textColor || '#fff',
              fontSize: 12,
              fontWeight: 700,
            }}
            onChange={(label) => edit({ label })}
            onEditingChange={onEditingChange}
          />
        </div>
      );

    case 'social': {
      const items = (block.items || []).filter((item) => item?.url);
      return items.length ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {items.map((item, index) => (
            <span key={index} style={{ fontSize: 11, fontWeight: 700, color: 'var(--sage)' }}>{item.label || item.platform}</span>
          ))}
        </div>
      ) : <div className="eb-block-preview-muted">No social links added</div>;
    }

    case 'attachments': {
      const files = Array.isArray(block.files) ? block.files : [];
      return files.length ? (
        <div className="eb-block-attachments-preview">
          <div className="eb-block-attachments-title">{block.title || 'Attachments'}</div>
          {files.map((file) => (
            <div key={file.id || file.name} className="eb-block-attachment-preview">
              <span aria-hidden="true">&#128206;</span>
              <strong>{file.name || file.filename || 'attachment'}</strong>
              {Number(file.size) > 0 ? <em>{Math.round(Number(file.size) / 1024)} KB</em> : null}
            </div>
          ))}
        </div>
      ) : <div className="eb-block-preview-muted">No files attached</div>;
    }

    case 'divider':
      return <hr style={{ border: 0, borderTop: `1px solid ${block.color || '#e2e8f0'}`, margin: 0 }} />;

    case 'spacer':
      return <div style={{ height: Math.min(Number(block.height ?? 24), 60), background: 'repeating-linear-gradient(45deg, #f8fafc, #f8fafc 6px, #eef2f1 6px, #eef2f1 12px)', borderRadius: 6 }} />;

    case 'footer':
      return (
        <InlineEditable
          className="eb-block-preview-muted"
          style={textStyle(block)}
          value={block.text || ''}
          placeholder="Footer"
          onChange={(text) => edit({ text })}
          onEditingChange={onEditingChange}
          onEditorFocus={onEditorFocus}
        />
      );

    default:
      return <div className="eb-block-preview-muted">{blockLabel(block.type)}</div>;
  }
}

function FormatRibbon({ block, onUpdate, runCommand, alignSelection, painterActive, onTogglePainter }) {
  const setLink = () => {
    const raw = window.prompt('Enter link URL (e.g. https://beingsevak.org)');
    if (!raw) return;
    const url = /^(https?:\/\/|mailto:|tel:)/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    runCommand('createLink', url);
  };

  const iconBtn = (title, Icon, onClick) => (
    <button type="button" className="eb-ribbon-btn" title={title} aria-label={title} onClick={onClick}>
      <Icon size={14} />
    </button>
  );

  return (
    <div className="eb-format-ribbon" role="toolbar" aria-label="Format text"
      onMouseDown={(event) => { if (event.target.closest('button')) event.preventDefault(); }}>
      <div className="eb-ribbon-group">
        <select
          className="eb-ribbon-select"
          value={block.fontFamily || ''}
          onChange={(e) => onUpdate({ fontFamily: e.target.value })}
          title="Font family"
          aria-label="Font family"
        >
          <option value="">Font</option>
          {FONT_FAMILIES.map((font) => <option key={font.label} value={font.value}>{font.label}</option>)}
        </select>
        <select
          className="eb-ribbon-select is-size"
          value={block.size ? String(block.size) : ''}
          onChange={(e) => onUpdate({ size: e.target.value ? Number(e.target.value) : undefined })}
          title="Font size"
          aria-label="Font size"
        >
          <option value="">Size</option>
          {FONT_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </div>
      <span className="eb-ribbon-sep" aria-hidden="true" />
      <div className="eb-ribbon-group">
        {iconBtn('Bold', Bold, () => runCommand('bold'))}
        {iconBtn('Italic', Italic, () => runCommand('italic'))}
        {iconBtn('Underline', Underline, () => runCommand('underline'))}
        {iconBtn('Strikethrough', Strikethrough, () => runCommand('strikeThrough'))}
      </div>
      <span className="eb-ribbon-sep" aria-hidden="true" />
      <label className="eb-ribbon-color" title="Text color">
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(String(block.color || '')) ? block.color : '#1f2937'}
          onChange={(e) => onUpdate({ color: e.target.value })}
          aria-label="Text color"
        />
      </label>
      <span className="eb-ribbon-sep" aria-hidden="true" />
      <div className="eb-ribbon-group">
        {iconBtn('Bullet list', List, () => runCommand('insertUnorderedList'))}
        {iconBtn('Numbered list', ListOrdered, () => runCommand('insertOrderedList'))}
        {iconBtn('Decrease indent', IndentDecrease, () => runCommand('outdent'))}
        {iconBtn('Increase indent', IndentIncrease, () => runCommand('indent'))}
        {iconBtn('Link', Link2, setLink)}
      </div>
      <span className="eb-ribbon-sep" aria-hidden="true" />
      <div className="eb-ribbon-group">
        {iconBtn('Align left', AlignLeft, () => alignSelection('left'))}
        {iconBtn('Align center', AlignCenter, () => alignSelection('center'))}
        {iconBtn('Align right', AlignRight, () => alignSelection('right'))}
        {iconBtn('Justify', AlignJustify, () => alignSelection('justify'))}
      </div>
      <span className="eb-ribbon-sep" aria-hidden="true" />
      <div className="eb-ribbon-group">
        <button
          type="button"
          className={`eb-ribbon-btn eb-ribbon-painter${painterActive ? ' is-active' : ''}`}
          onClick={onTogglePainter}
          title={painterActive ? 'Format Painter active — select text to apply. Click to cancel.' : 'Format Painter — copy formatting, then select text to apply'}
          aria-label="Format Painter"
          aria-pressed={painterActive}
        >
          <Paintbrush size={14} />
        </button>
        {iconBtn('Clear formatting', Eraser, () => { runCommand('removeFormat'); runCommand('unlink'); })}
      </div>
    </div>
  );
}

function readPayload(event) {
  const raw = event.dataTransfer.getData('application/x-email-block') || event.dataTransfer.getData('text/plain');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function BuilderCanvas({
  blocks,
  selectedId,
  onSelect,
  onInsert,
  onUpdate,
  onMove,
  onDuplicate,
  onDelete,
  settingsPanel,
}) {
  const [overIndex, setOverIndex] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [painterActive, setPainterActive] = useState(false);
  const activeEditorRef = useRef({ blockId: null, el: null });
  const savedRangeRef = useRef(null);
  const painterRef = useRef(null);

  useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const active = activeEditorRef.current;
      if (active?.el && (range.commonAncestorContainer === active.el || active.el.contains(range.commonAncestorContainer))) {
        savedRangeRef.current = range.cloneRange();
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  const handleEditorFocus = (blockId, el) => {
    activeEditorRef.current = { blockId, el };
    savedRangeRef.current = null;
  };

  const restoreEditorSelection = () => {
    const active = activeEditorRef.current;
    if (!active?.el || active.blockId !== selectedId) return null;
    const el = active.el;
    el.focus();
    const range = savedRangeRef.current;
    if (range) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    return el;
  };

  const runCommand = (command, value = null) => {
    const el = restoreEditorSelection();
    if (!el) return;
    try { document.execCommand(command, false, value); } catch { /* ignore */ }
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch { /* ignore */ }
  };

  // Align only the selected text by wrapping the selection in an inline-block
  // span with its own text-align. If nothing is selected, fall back to the
  // whole block's alignment setting.
  const alignSelection = (align) => {
    const active = activeEditorRef.current;
    if (!active?.el || active.blockId !== selectedId) return;
    const el = restoreEditorSelection();
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    let range = sel.getRangeAt(0);
    if (range.collapsed && savedRangeRef.current) {
      try {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
        range = sel.getRangeAt(0);
      } catch { /* keep collapsed range */ }
    }
    if (!range || range.collapsed) {
      onUpdate?.(active.blockId, { align });
      return;
    }
    try {
      const span = document.createElement('span');
      span.style.display = 'inline-block';
      span.style.width = '100%';
      span.style.textAlign = align;
      const fragment = range.extractContents();
      span.appendChild(fragment);
      range.insertNode(span);
      const after = document.createRange();
      after.setStartAfter(span);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
      savedRangeRef.current = after.cloneRange();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } catch {
      try { document.execCommand(align === 'justify' ? 'justifyFull' : align === 'center' ? 'justifyCenter' : align === 'right' ? 'justifyRight' : 'justifyLeft', false, null); } catch { /* ignore */ }
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch { /* ignore */ }
    }
  };

  const toggleFormatPainter = () => {
    if (painterActive) {
      setPainterActive(false);
      painterRef.current = null;
      return;
    }
    const active = activeEditorRef.current;
    const block = blocks.find((item) => item.id === selectedId);
    if (!active?.el || active.blockId !== selectedId || !block) return;
    let states = { bold: false, italic: false, underline: false, strikeThrough: false };
    try {
      states = {
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
      };
    } catch { /* ignore */ }
    painterRef.current = {
      blockId: block.id,
      inline: states,
      block: {
        fontFamily: block.fontFamily || '',
        size: block.size,
        color: block.color || '',
      },
    };
    setPainterActive(true);
  };

  useEffect(() => {
    if (!painterActive) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setPainterActive(false);
        painterRef.current = null;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [painterActive]);

  useEffect(() => {
    if (!painterActive) return undefined;
    const applyToSelection = () => {
      const source = painterRef.current;
      const active = activeEditorRef.current;
      const sel = window.getSelection();
      if (!source || !active?.el || !sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (range.collapsed || !active.el.contains(range.commonAncestorContainer)) return;
      const targetBlock = blocks.find((item) => item.id === active.blockId);
      // Apply source block-wide font styling to the target block when different.
      if (targetBlock && source.blockId && active.blockId !== source.blockId) {
        onUpdate?.(active.blockId, {
          fontFamily: source.block.fontFamily || targetBlock.fontFamily || '',
          size: source.block.size || targetBlock.size,
          color: source.block.color || targetBlock.color || '',
        });
      }
      const el = active.el;
      el.focus();
      sel.removeAllRanges();
      sel.addRange(range);
      Object.entries(source.inline).forEach(([name, want]) => {
        let current = false;
        try { current = document.queryCommandState(name); } catch { /* ignore */ }
        if (current !== Boolean(want)) {
          try { document.execCommand(name, false, null); } catch { /* ignore */ }
        }
      });
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch { /* ignore */ }
      setPainterActive(false);
      painterRef.current = null;
    };
    const onMouseUp = () => window.setTimeout(applyToSelection, 0);
    document.addEventListener('mouseup', onMouseUp);
    return () => document.removeEventListener('mouseup', onMouseUp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [painterActive, blocks, selectedId, onUpdate]);

  const handleDrop = (event, index) => {
    event.preventDefault();
    event.stopPropagation();
    const payload = readPayload(event);
    setOverIndex(null);
    if (!payload) return;
    if (payload.kind === 'palette' && payload.type) {
      onInsert(payload.type, index);
      return;
    }
    if (payload.kind === 'block' && payload.id) {
      const from = blocks.findIndex((block) => block.id === payload.id);
      if (from < 0) return;
      const finalIndex = from < index ? index - 1 : index;
      if (finalIndex !== from) onMove(payload.id, finalIndex);
    }
  };

  return (
    <div className="eb-canvas">
      <div className="eb-canvas-head">
        <span>{blocks.length} block{blocks.length === 1 ? '' : 's'}</span>
        <span>Click text to edit it here · drag blocks to reorder</span>
      </div>

      {blocks.map((block, index) => (
        <div key={block.id} className="eb-block-cell">
          <div
            className={`eb-block${selectedId === block.id ? ' is-selected' : ''}${overIndex === index ? ' is-drop-target' : ''}${editingId === block.id ? ' is-inline-editing' : ''}`}
            draggable={editingId !== block.id}
            onDragStart={(event) => {
              if (editingId === block.id) { event.preventDefault(); return; }
              const payload = JSON.stringify({ kind: 'block', id: block.id });
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('application/x-email-block', payload);
              event.dataTransfer.setData('text/plain', payload);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setOverIndex(index);
            }}
            onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
            onDrop={(event) => handleDrop(event, index)}
            onClick={() => onSelect(block.id)}
          >
            <div className="eb-block-bar">
              <span className="eb-drag-handle" title="Drag to reorder">::</span>
              <span className="eb-block-name">{blockLabel(block.type)}</span>
              <button type="button" className="eb-icon-btn" title="Move up" disabled={index === 0} onClick={(e) => { e.stopPropagation(); onMove(block.id, index - 1); }}>↑</button>
              <button type="button" className="eb-icon-btn" title="Move down" disabled={index === blocks.length - 1} onClick={(e) => { e.stopPropagation(); onMove(block.id, index + 1); }}>↓</button>
              <button type="button" className="eb-icon-btn" title="Duplicate" onClick={(e) => { e.stopPropagation(); onDuplicate(block.id); }}>⧉</button>
              <button type="button" className="eb-icon-btn is-danger" title="Delete" onClick={(e) => { e.stopPropagation(); onDelete(block.id); }}>×</button>
            </div>
            {selectedId === block.id && TEXT_BLOCK_TYPES.has(block.type) ? (
              <FormatRibbon
                block={block}
                onUpdate={(patch) => onUpdate?.(block.id, patch)}
                runCommand={runCommand}
                alignSelection={alignSelection}
                painterActive={painterActive}
                onTogglePainter={toggleFormatPainter}
              />
            ) : null}
            {selectedId === block.id && (!TEXT_BLOCK_TYPES.has(block.type) || block.type === 'imageText') && settingsPanel ? (
              <div className="eb-block-settings-inside" onClick={(event) => event.stopPropagation()}>
                {settingsPanel}
              </div>
            ) : null}
            {!(selectedId === block.id && IMAGE_BLOCK_TYPES.has(block.type)) ? (
              <div className="eb-block-body">
                <BlockPreview
                  block={block}
                  onUpdate={(patch) => onUpdate?.(block.id, patch)}
                  onEditingChange={(active) => setEditingId((current) => (active ? block.id : (current === block.id ? null : current)))}
                  onEditorFocus={(el) => handleEditorFocus(block.id, el)}
                />
              </div>
            ) : null}
          </div>
        </div>
      ))}

      <div
        className={`eb-canvas-drop${overIndex === blocks.length ? ' is-over' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOverIndex(blocks.length);
        }}
        onDragLeave={() => setOverIndex((current) => (current === blocks.length ? null : current))}
        onDrop={(event) => handleDrop(event, blocks.length)}
      >
        {blocks.length ? 'Drop here to add at the end' : 'Drag a block here, or click a block in the palette'}
      </div>
    </div>
  );
}
