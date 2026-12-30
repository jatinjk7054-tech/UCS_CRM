import { useEffect, useRef, useState } from 'react';
import { SOCIAL_PLATFORMS, richTextToHtml } from './blocks';
import ImageGalleryModal from './ImageGalleryModal';

function Field({ label, children, span }) {
  return (
    <div className={`eb-inspector-field${span ? ' eb-span-2' : ''}`}>
      <span>{label}</span>
      {children}
    </div>
  );
}

function AlignSelect({ value, onChange }) {
  return (
    <select className="be-select" value={value || 'left'} onChange={(e) => onChange(e.target.value)}>
      <option value="left">Left</option>
      <option value="center">Center</option>
      <option value="right">Right</option>
      <option value="justify">Justify</option>
    </select>
  );
}

function ColorField({ label, value, fallback, onChange }) {
  return (
    <Field label={label}>
      <div className="eb-color-row">
        <input type="color" value={value || fallback} onChange={(e) => onChange(e.target.value)} />
        <input className="be-input" value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={fallback} />
      </div>
    </Field>
  );
}

function RichTextArea({ value, onChange }) {
  const ref = useRef(null);
  const lastHtmlRef = useRef('');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (String(value || '') === lastHtmlRef.current) return;
    const nextHtml = richTextToHtml(value || '');
    if (el.innerHTML !== nextHtml) el.innerHTML = nextHtml;
    lastHtmlRef.current = String(value || '');
  }, [value]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    let html = el.innerHTML;
    if (!el.textContent.trim() && !html.includes('<img') && !/<(br|div|p|li)\b/i.test(html)) html = '';
    lastHtmlRef.current = html;
    onChange(html);
  };

  const exec = (command, argument = null) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, argument);
    emit();
  };

  const addLink = () => {
    const raw = window.prompt('Enter link URL (e.g. https://beingsevak.org)');
    if (!raw) return;
    const url = /^(https?:\/\/|mailto:|tel:)/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    exec('createLink', url);
  };

  const insertToken = (token) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && el.contains(selection.anchorNode)) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode(token);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      el.innerHTML += token;
    }
    emit();
  };

  const onPaste = (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    document.execCommand('insertText', false, text);
    emit();
  };

  const tools = [
    ['Bold', <b>B</b>, () => exec('bold')],
    ['Italic', <i>I</i>, () => exec('italic')],
    ['Underline', <u>U</u>, () => exec('underline')],
    ['Strikethrough', <s>S</s>, () => exec('strikeThrough')],
  ];

  return (
    <div className="eb-rich-editor">
      <div className="eb-format-toolbar" role="toolbar" aria-label="Text formatting">
        {tools.map(([title, icon, action]) => (
          <button
            key={title}
            type="button"
            className="eb-format-btn"
            title={title}
            aria-label={title}
            onMouseDown={(e) => e.preventDefault()}
            onClick={action}
          >
            {icon}
          </button>
        ))}
        <span className="eb-format-sep" aria-hidden="true" />
        <button type="button" className="eb-format-btn is-wide" title="Bullet list" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')}>• List</button>
        <button type="button" className="eb-format-btn is-wide" title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertOrderedList')}>1. List</button>
        <button type="button" className="eb-format-btn is-wide" title="Insert link" onMouseDown={(e) => e.preventDefault()} onClick={addLink}>Link</button>
        <button type="button" className="eb-format-btn is-wide" title="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => { exec('removeFormat'); exec('unlink'); }}>Clear</button>
      </div>
      <div
        ref={ref}
        className="eb-rich-surface"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Block text"
        data-placeholder="Write your text here..."
        onInput={emit}
        onBlur={emit}
        onPaste={onPaste}
      />
    </div>
  );
}

function ImageField({ label, value, alt, onAltChange, onSrcChange, onUpload, uploading, hideRemove = false }) {
  const isLogo = /logo/i.test(String(label || ''));
  const [galleryOpen, setGalleryOpen] = useState(false);

  return (
    <Field label={label}>
      <div className="eb-image-picker">
        {value ? <img src={value} alt="" /> : null}
        <label className="be-btn-small eb-upload-btn" style={{ cursor: uploading ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center' }}>
          {uploading ? 'Uploading...' : value ? (isLogo ? 'Replace logo' : 'Replace') : (isLogo ? 'Upload logo' : 'Upload')}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onUpload(file);
            }}
          />
        </label>
        <button
          type="button"
          className="be-btn-small eb-gallery-btn"
          onClick={() => setGalleryOpen(true)}
          title="Pick from Cloudinary gallery"
        >
          Gallery
        </button>
        {value && !hideRemove ? <button type="button" className="be-link-btn be-danger-link" onClick={() => onSrcChange('')}>Remove</button> : null}
        {onAltChange ? (
          <label className="eb-image-alt">
            <span>Alt text</span>
            <input
              className="be-input"
              value={alt || ''}
              onChange={(e) => onAltChange(e.target.value)}
              placeholder={isLogo ? 'NGO logo' : 'Alt text'}
              aria-label={label ? `${label} alt text` : 'Alt text'}
            />
          </label>
        ) : null}
      </div>
      <ImageGalleryModal
        open={galleryOpen}
        currentUrl={value || ''}
        onClose={() => setGalleryOpen(false)}
        onPick={(url) => onSrcChange(url)}
        onDeleted={(url) => { if (String(value || '') === String(url)) onSrcChange(''); }}
      />
    </Field>
  );
}

function formatFileSize(size) {
  const bytes = Number(size) || 0;
  if (bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function BlockInspector({ block, onChange, onUpload, uploading, onAttachFiles, onRemoveAttachment }) {
  if (!block) {
    return <div className="eb-empty-note">Select a block on the canvas to edit it.</div>;
  }

  const patch = (value) => onChange({ ...block, ...value });

  const textWithTokens = (field, label = 'Text') => (
    <Field label={label}>
      <RichTextArea value={block[field] || ''} onChange={(next) => patch({ [field]: next })} />
    </Field>
  );

  const imageSrc = (field, label = 'Image') => (
    <ImageField
      label={label}
      value={block[field] || ''}
      alt={block.alt}
      onAltChange={(value) => patch({ alt: value })}
      uploading={uploading}
      onSrcChange={(src) => patch({ [field]: src })}
      onUpload={(file) => onUpload(file, (url) => patch({ [field]: url }))}
    />
  );

  switch (block.type) {
    case 'logo':
      return (
        <>
          {imageSrc('src', 'Logo image')}
          <div className="eb-inspector-row">
            <Field label="Width (px)">
              <input className="be-input" type="number" min="40" max="320" value={block.width ?? 150} onChange={(e) => patch({ width: Number(e.target.value) })} />
            </Field>
            <Field label="Align">
              <AlignSelect value={block.align} onChange={(align) => patch({ align })} />
            </Field>
          </div>
        </>
      );

    case 'header':
      return (
        <>
          {imageSrc('src', 'Header image')}
        </>
      );

    case 'heading':
      return (
        <>
          {textWithTokens('text', 'Heading')}
          <div className="eb-inspector-row">
            <Field label="Align">
              <AlignSelect value={block.align} onChange={(align) => patch({ align })} />
            </Field>
            <Field label="Size (px)">
              <input className="be-input" type="number" min="16" max="40" value={block.size ?? 26} onChange={(e) => patch({ size: Number(e.target.value) })} />
            </Field>
          </div>
          <ColorField label="Color" value={block.color} fallback="#1f2937" onChange={(color) => patch({ color })} />
        </>
      );

    case 'text':
      return (
        <>
          {textWithTokens('text', 'Text')}
          <div className="eb-inspector-row">
            <Field label="Align">
              <AlignSelect value={block.align} onChange={(align) => patch({ align })} />
            </Field>
            <Field label="Size (px)">
              <input className="be-input" type="number" min="10" max="24" value={block.size ?? 15} onChange={(e) => patch({ size: Number(e.target.value) })} />
            </Field>
          </div>
          <ColorField label="Color" value={block.color} fallback="#1f2937" onChange={(color) => patch({ color })} />
        </>
      );

    case 'image':
      return (
        <>
          {imageSrc('src', 'Image')}
          <Field label="Caption (optional)">
            <input className="be-input" value={block.caption || ''} onChange={(e) => patch({ caption: e.target.value })} />
          </Field>
          <div className="eb-inspector-row">
            <Field label="Width (px)">
              <input className="be-input" type="number" min="100" max="600" value={block.width ?? 520} onChange={(e) => patch({ width: Number(e.target.value) })} />
            </Field>
            <Field label="Align">
              <AlignSelect value={block.align} onChange={(align) => patch({ align })} />
            </Field>
          </div>
        </>
      );

    case 'imageText':
      return (
        <>
          {imageSrc('src', 'Image')}
          <div className="eb-inspector-row">
            <Field label="Image position">
              <select className="be-select" value={block.imagePosition || 'left'} onChange={(e) => patch({ imagePosition: e.target.value })}>
                <option value="left">Left</option>
                <option value="right">Right</option>
              </select>
            </Field>
          </div>
          <div className="eb-inspector-hint">Heading and text edit directly on the canvas — select the block to use the formatting toolbar above it.</div>
        </>
      );

    case 'gallery': {
      const images = Array.isArray(block.images) ? block.images : [];
      const updateImage = (index, value) => {
        const next = images.map((img, i) => (i === index ? { ...img, ...value } : img));
        patch({ images: next });
      };
      const removeImage = (index) => patch({ images: images.filter((_, i) => i !== index) });
      return (
        <div className="eb-gallery-settings">
          {images.length === 0 ? (
            <div className="eb-social-empty">No images yet. Add up to 6 images.</div>
          ) : (
            <div className="eb-gallery-grid">
              {images.map((img, index) => (
                <div key={index} className="eb-gallery-card">
                  <div className="eb-gallery-card-head">
                    <span className="eb-gallery-num">{String(index + 1).padStart(2, '0')}</span>
                    <span className="eb-gallery-title">Image {index + 1}</span>
                    <button
                      type="button"
                      className="eb-gallery-remove"
                      title={`Remove image ${index + 1}`}
                      aria-label={`Remove image ${index + 1}`}
                      onClick={() => removeImage(index)}
                    >×</button>
                  </div>
                  <ImageField
                    label="Image"
                    value={img.src || ''}
                    uploading={uploading}
                    hideRemove
                    onSrcChange={(src) => updateImage(index, { src })}
                    onUpload={(file) => onUpload(file, (url) => updateImage(index, { src: url }))}
                  />
                  <label className="eb-gallery-caption">
                    <span>Caption (optional)</span>
                    <input className="be-input" value={img.caption || ''} onChange={(e) => updateImage(index, { caption: e.target.value })} placeholder="Optional caption" />
                  </label>
                </div>
              ))}
            </div>
          )}
          {images.length < 6 ? (
            <button
              type="button"
              className="eb-gallery-add"
              onClick={() => patch({ images: [...images, { src: '', alt: '', caption: '', href: '' }] })}
            >+ Add image</button>
          ) : null}
        </div>
      );
    }

    case 'button':
      return (
        <>
          <Field label="Button label">
            <input className="be-input" value={block.label || ''} onChange={(e) => patch({ label: e.target.value })} />
          </Field>
          <Field label="Link URL">
            <input className="be-input" value={block.url || ''} onChange={(e) => patch({ url: e.target.value })} placeholder="https://..." />
          </Field>
          <div className="eb-inspector-row">
            <ColorField label="Button color" value={block.backgroundColor} fallback="#0284c7" onChange={(backgroundColor) => patch({ backgroundColor })} />
            <ColorField label="Text color" value={block.textColor} fallback="#ffffff" onChange={(textColor) => patch({ textColor })} />
          </div>
          <div className="eb-inspector-row">
            <Field label="Align">
              <AlignSelect value={block.align} onChange={(align) => patch({ align })} />
            </Field>
            <Field label="Radius (px)">
              <input className="be-input" type="number" min="0" max="40" value={block.radius ?? 8} onChange={(e) => patch({ radius: Number(e.target.value) })} />
            </Field>
          </div>
          <label className="eb-inspector-field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={block.fullWidth === true} onChange={(e) => patch({ fullWidth: e.target.checked })} />
            <span style={{ margin: 0, textTransform: 'none', letterSpacing: 0, fontSize: 12 }}>Full width button</span>
          </label>
          <label className="eb-inspector-field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={block.sideBySide === true}
              onChange={(e) => patch({ sideBySide: e.target.checked })}
              disabled={block.fullWidth === true}
            />
            <span style={{ margin: 0, textTransform: 'none', letterSpacing: 0, fontSize: 12 }}>
              Side by side with next button
            </span>
          </label>
          {block.sideBySide === true && (
            <div className="eb-inspector-hint">Place the next button block right below this one — they will render on the same row.</div>
          )}
        </>
      );

    case 'social': {
      const items = Array.isArray(block.items) ? block.items : [];
      const updateItem = (index, value) => {
        const next = items.map((item, i) => (i === index ? { ...item, ...value } : item));
        patch({ items: next });
      };
      return (
        <div className="eb-social-settings">
          {items.length === 0 ? (
            <div className="eb-social-empty">No social links yet. Add one below.</div>
          ) : (
            <div className="eb-social-grid">
              {items.map((item, index) => (
                <div key={index} className="eb-social-card">
                  <div className="eb-social-head">
                    <span className="eb-social-num">{String(index + 1).padStart(2, '0')}</span>
                    <span className="eb-social-title">{item.label || SOCIAL_PLATFORMS.find((p) => p.value === item.platform)?.label || `Link ${index + 1}`}</span>
                    <button
                      type="button"
                      className="eb-social-remove"
                      title="Remove social link"
                      aria-label={`Remove social link ${index + 1}`}
                      onClick={() => patch({ items: items.filter((_, i) => i !== index) })}
                    >×</button>
                  </div>
                  <div className="eb-social-two">
                    <label className="eb-social-field">
                      <span>Platform</span>
                      <select
                        className="be-select"
                        value={item.platform || 'facebook'}
                        onChange={(e) => {
                          const platform = e.target.value;
                          const label = SOCIAL_PLATFORMS.find((p) => p.value === platform)?.label || '';
                          updateItem(index, { platform, label });
                        }}
                      >
                        {SOCIAL_PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                      </select>
                    </label>
                    <label className="eb-social-field">
                      <span>Label</span>
                      <input className="be-input" value={item.label || ''} onChange={(e) => updateItem(index, { label: e.target.value })} placeholder="Display label" />
                    </label>
                  </div>
                  <label className="eb-social-field">
                    <span>URL</span>
                    <input className="be-input" value={item.url || ''} onChange={(e) => updateItem(index, { url: e.target.value })} placeholder="https://..." />
                  </label>
                </div>
              ))}
            </div>
          )}
          <button
            type="button"
            className="eb-social-add"
            onClick={() => patch({ items: [...items, { platform: 'facebook', label: 'Facebook', url: '' }] })}
          >
            + Add social link
          </button>
        </div>
      );
    }

    case 'attachments': {
      const files = Array.isArray(block.files) ? block.files : [];
      return (
        <>
          <Field label="Section title">
            <input
              className="be-input"
              value={block.title || ''}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder="Attachments"
            />
          </Field>
          <div className="eb-attachments-editor">
            {files.length === 0 ? (
              <div className="eb-social-empty">No files attached yet.</div>
            ) : files.map((file) => (
              <div key={file.id || file.name} className="eb-attachment-row">
                <span className="eb-attachment-file">
                  <strong>{file.name || file.filename || 'attachment'}</strong>
                  {Number(file.size) > 0 ? <em>{formatFileSize(file.size)}</em> : null}
                </span>
                <button
                  type="button"
                  className="eb-social-remove"
                  title="Remove attachment"
                  aria-label={`Remove ${file.name || 'attachment'}`}
                  onClick={() => onRemoveAttachment?.(block, file)}
                >x</button>
              </div>
            ))}
            <label className={`be-btn-small eb-upload-btn eb-attachment-add${files.length >= 10 ? ' is-disabled' : ''}`}>
              + Add files
              <input
                type="file"
                multiple
                hidden
                disabled={files.length >= 10}
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,image/*"
                onChange={(e) => {
                  const list = Array.from(e.target.files || []);
                  e.target.value = '';
                  if (list.length) onAttachFiles?.(block, list);
                }}
              />
            </label>
            <div className="eb-inspector-hint">Attach up to 10 files, max 20 MB each. These files are attached to outgoing emails.</div>
          </div>
        </>
      );
    }

    case 'divider':
      return <ColorField label="Line color" value={block.color} fallback="#e2e8f0" onChange={(color) => patch({ color })} />;

    case 'spacer':
      return (
        <Field label="Height (px)">
          <input className="be-input" type="number" min="4" max="120" value={block.height ?? 24} onChange={(e) => patch({ height: Number(e.target.value) })} />
        </Field>
      );

    case 'footer':
      return (
        <>
          {textWithTokens('text', 'Footer text', 3)}
          <div className="eb-inspector-row">
            <Field label="Align">
              <AlignSelect value={block.align} onChange={(align) => patch({ align })} />
            </Field>
            <Field label="Size (px)">
              <input className="be-input" type="number" min="9" max="16" value={block.size ?? 11.5} onChange={(e) => patch({ size: Number(e.target.value) })} />
            </Field>
          </div>
          <ColorField label="Color" value={block.color} fallback="#6b7280" onChange={(color) => patch({ color })} />
        </>
      );

    default:
      return <div className="eb-empty-note">This block has no settings.</div>;
  }
}
