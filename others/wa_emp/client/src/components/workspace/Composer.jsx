import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle, FileAudio, FileText, Image as ImageIcon, Loader2, Mic, Paperclip, Reply,
  Send, Smile, Trash2, X,
} from 'lucide-react';
import { formatBytes, formatClock, messagePreview } from '../../utils.js';
import EmojiPicker from './EmojiPicker.jsx';
import Modal from '../Modal.jsx';
import { useToast } from '../Toast.jsx';

const MAX_RECORD_SECONDS = 120;

export default function Composer({ chat, replyTo, onCancelReply, onSendText, onSendMedia, onTyping, disabledReason }) {
  const { toast } = useToast();
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [sendingText, setSendingText] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [attachmentCaption, setAttachmentCaption] = useState('');
  const [originalQuality, setOriginalQuality] = useState(true);

  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [micStarting, setMicStarting] = useState(false);

  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const attachRef = useRef(null);
  const pendingKindRef = useRef('auto');
  const typingRef = useRef(false);
  const typingTimerRef = useRef(null);

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const recTimerRef = useRef(null);
  const recStartedAtRef = useRef(0);
  const discardRef = useRef(false);

  // Auto-grow the text box up to ~5 lines.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [text]);

  // Tell WhatsApp we are typing (throttled, with idle pause).
  useEffect(() => {
    if (disabledReason) return undefined;
    if (!text.trim()) {
      if (typingRef.current) {
        typingRef.current = false;
        onTyping?.('paused');
      }
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      return undefined;
    }
    if (!typingRef.current) {
      typingRef.current = true;
      onTyping?.('composing');
    }
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      typingRef.current = false;
      onTyping?.('paused');
    }, 2200);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, disabledReason]);

  useEffect(() => () => {
    if (typingRef.current) onTyping?.('paused');
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close attach menu on outside click.
  useEffect(() => {
    if (!attachOpen) return undefined;
    const onDown = (event) => {
      if (attachRef.current && !attachRef.current.contains(event.target)) setAttachOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [attachOpen]);

  const cleanupRecorder = useCallback(() => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try { track.stop(); } catch { /* noop */ }
      });
      streamRef.current = null;
    }
  }, []);

  const cancelRecording = useCallback(() => {
    discardRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try { rec.stop(); } catch { cleanupRecorder(); recorderRef.current = null; setRecording(false); setRecSeconds(0); }
    } else {
      cleanupRecorder();
      recorderRef.current = null;
      setRecording(false);
      setRecSeconds(0);
    }
    chunksRef.current = [];
  }, [cleanupRecorder]);

  // Never leave the microphone hot when the chat closes or sending becomes unavailable.
  useEffect(() => {
    if (disabledReason && recorderRef.current) cancelRecording();
  }, [disabledReason, cancelRecording]);

  useEffect(() => () => {
    discardRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try { rec.stop(); } catch { /* noop */ }
    }
    cleanupRecorder();
  }, [cleanupRecorder]);

  const startRecording = async () => {
    if (micStarting || recording || uploading) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('Voice recording is not supported in this browser. Try a recent Chrome, Edge or Firefox.', 'error');
      return;
    }
    setEmojiOpen(false);
    setAttachOpen(false);
    setMicStarting(true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setMicStarting(false);
      toast(
        err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
          ? 'Microphone permission was blocked. Allow microphone access and try again.'
          : 'Could not start recording. Check that a microphone is connected.',
        'error',
      );
      return;
    }
    setMicStarting(false);
    streamRef.current = stream;

    const candidates = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'];
    let mime = '';
    try {
      mime = candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recorderRef.current = rec;
      chunksRef.current = [];
      discardRef.current = false;
      rec.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      rec.onstop = async () => {
        const elapsed = (Date.now() - recStartedAtRef.current) / 1000;
        cleanupRecorder();
        recorderRef.current = null;
        setRecording(false);
        setRecSeconds(0);
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (discardRef.current) {
          discardRef.current = false;
          return;
        }
        if (elapsed < 0.7) {
          toast('That recording was too short. Hold on a little longer.', 'info');
          return;
        }
        const type = rec.mimeType || mime || 'audio/webm';
        const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunks, { type });
        if (!blob.size) {
          toast('The voice note came back empty. Please try again.', 'error');
          return;
        }
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type });
        setUploading(true);
        try {
          await onSendMedia(file, { kind: 'audio', caption: '', ptt: true });
        } finally {
          setUploading(false);
        }
      };
      rec.start(250);
      recStartedAtRef.current = Date.now();
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - recStartedAtRef.current) / 1000);
        setRecSeconds(seconds);
        if (seconds >= MAX_RECORD_SECONDS && rec.state === 'recording') {
          rec.stop();
        }
      }, 250);
    } catch (err) {
      cleanupRecorder();
      recorderRef.current = null;
      setRecording(false);
      toast(err?.message || 'Could not start voice recording.', 'error');
    }
  };

  const finishRecording = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    discardRef.current = false;
    setRecording(false);
    try { rec.stop(); } catch { cleanupRecorder(); }
  };

  const insertEmoji = (emoji) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    window.requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + emoji.length;
      try { el.setSelectionRange(pos, pos); } catch { /* noop */ }
    });
  };

  const handleSendText = async () => {
    const value = text.trim();
    if (!value || sendingText || uploading) return;
    setSendingText(true);
    try {
      const ok = await onSendText(value);
      if (ok) {
        setText('');
        setEmojiOpen(false);
      }
    } finally {
      setSendingText(false);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
      event.preventDefault();
      handleSendText();
    }
  };

  /* ------------------------- Attachments ------------------------- */

  const openFilePicker = (kind) => {
    pendingKindRef.current = kind;
    setAttachOpen(false);
    setEmojiOpen(false);
    const input = fileInputRef.current;
    if (!input) return;
    input.accept = kind === 'photo' ? 'image/*,video/*' : kind === 'audio' ? 'audio/*' : '*/*';
    input.value = '';
    input.click();
  };

  const onFileChosen = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const requested = pendingKindRef.current;
    const mime = String(file.type || '').toLowerCase();
    let kind = 'document';
    if (requested === 'photo') {
      // Mobile pickers sometimes allow picking a PDF here — send it as a document.
      if (mime.startsWith('image/')) kind = 'image';
      else if (mime.startsWith('video/')) kind = 'video';
      else kind = 'document';
    } else if (requested === 'audio') {
      kind = mime.startsWith('audio/') || mime.startsWith('video/webm')
        ? 'audio'
        : (mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : 'document');
    } else {
      kind = 'document';
    }
    const previewUrl = ['image', 'video', 'audio'].includes(kind) ? URL.createObjectURL(file) : '';
    setAttachmentCaption('');
    setOriginalQuality(true);
    setPendingFile({ file, kind, previewUrl });
    setEmojiOpen(false);
  };

  const closeAttachment = () => {
    if (uploading) return;
    if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
    setPendingFile(null);
    setAttachmentCaption('');
  };

  const sendAttachment = async () => {
    if (!pendingFile || uploading) return;
    setUploading(true);
    try {
      const ok = await onSendMedia(pendingFile.file, {
        kind: pendingFile.kind,
        caption: attachmentCaption.trim(),
        ptt: false,
        originalQuality: ['image', 'video'].includes(pendingFile.kind) ? originalQuality : false,
      });
      if (ok) {
        if (pendingFile.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
        setPendingFile(null);
        setAttachmentCaption('');
      }
    } finally {
      setUploading(false);
    }
  };

  if (disabledReason) {
    return (
      <div className="composer-wrap composer-wrap-disabled">
        <div className="composer-disabled" role="status"><AlertCircle size={16} /><span>{disabledReason}</span></div>
      </div>
    );
  }

  const replyLabel = replyTo ? (replyTo.fromMe ? 'You' : replyTo.senderName || chat.name || 'Contact') : '';

  return (
    <div className="composer-wrap">
      {replyTo && (
        <div className="composer-reply">
          <Reply size={16} className="composer-reply-ico" />
          <div className="composer-reply-copy">
            <strong style={{ color: replyTo.fromMe ? '#0b6b52' : '#7c3aed' }}>{replyLabel}</strong>
            <small>{messagePreview(replyTo, { forQuote: true })}</small>
          </div>
          <button type="button" className="icon-btn composer-reply-close" onClick={onCancelReply} aria-label="Cancel reply"><X size={17} /></button>
        </div>
      )}

      {attachOpen && (
        <div ref={attachRef} className="attach-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => openFilePicker('photo')}><span className="attach-ico attach-photo"><ImageIcon size={19} /></span><span><strong>Photos &amp; videos</strong><small>Images and video clips</small></span></button>
          <button type="button" role="menuitem" onClick={() => openFilePicker('doc')}><span className="attach-ico attach-doc"><FileText size={19} /></span><span><strong>Document</strong><small>PDF, sheets, zip and more</small></span></button>
          <button type="button" role="menuitem" onClick={() => openFilePicker('audio')}><span className="attach-ico attach-audio"><FileAudio size={19} /></span><span><strong>Audio</strong><small>Send a music or audio file</small></span></button>
        </div>
      )}

      {emojiOpen && !recording && (
        <EmojiPicker onPick={insertEmoji} onClose={() => setEmojiOpen(false)} className="composer-emoji" />
      )}

      <div className={`composer-bar ${recording ? 'is-recording' : ''}`}>
        {recording ? (
          <>
            <button type="button" className="composer-icon composer-trash" onClick={cancelRecording} aria-label="Cancel voice recording"><Trash2 size={20} /></button>
            <div className="recording-strip" role="status" aria-live="polite">
              <span className="rec-dot" aria-hidden="true" />
              <span className="rec-time">{formatClock(recSeconds)}</span>
              <span className="rec-wave" aria-hidden="true">
                {[6, 12, 8, 16, 10, 18, 7, 14, 9, 16, 11, 6, 13, 8, 15, 9].map((h, i) => <i key={i} style={{ height: `${h}px`, animationDelay: `${i * 70}ms` }} />)}
              </span>
              <span className="rec-label">Recording voice note…</span>
              <span className="rec-limit">{formatClock(MAX_RECORD_SECONDS)}</span>
            </div>
            <button type="button" className="composer-send" onClick={finishRecording} aria-label="Send voice note"><Send size={19} /></button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`composer-icon ${emojiOpen ? 'is-active' : ''}`}
              onClick={() => { setEmojiOpen((v) => !v); setAttachOpen(false); }}
              aria-label="Insert emoji"
              aria-expanded={emojiOpen}
              data-emoji-toggle
              disabled={uploading}
            >
              <Smile size={22} />
            </button>
            <button
              type="button"
              className={`composer-icon ${attachOpen ? 'is-active' : ''}`}
              onClick={() => { setAttachOpen((v) => !v); setEmojiOpen(false); }}
              aria-label="Attach a file"
              aria-expanded={attachOpen}
              disabled={uploading || micStarting}
            >
              <Paperclip size={21} />
            </button>
            <textarea
              ref={textareaRef}
              className="composer-input"
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={uploading ? 'Sending attachment…' : 'Type a message'}
              aria-label="Type a message"
              maxLength={65536}
              disabled={uploading || micStarting}
            />
            {uploading || micStarting ? (
              <span className="composer-busy" aria-label={uploading ? 'Sending attachment' : 'Starting microphone'}>
                <Loader2 size={19} className="spin" />
              </span>
            ) : text.trim() ? (
              <button type="button" className="composer-send" onClick={handleSendText} disabled={sendingText} aria-label="Send message">
                {sendingText ? <Loader2 size={19} className="spin" /> : <Send size={19} />}
              </button>
            ) : (
              <button type="button" className="composer-icon" onClick={startRecording} aria-label="Record voice note" title="Record voice note">
                <Mic size={22} />
              </button>
            )}
          </>
        )}
      </div>

      {uploading && !recording && (
        <div className="composer-uploading"><Loader2 size={13} className="spin" /> {pendingFile ? 'Uploading and sending…' : 'Sending voice note…'}</div>
      )}

      <input ref={fileInputRef} type="file" className="sr-only" tabIndex={-1} onChange={onFileChosen} aria-hidden="true" />

      <Modal
        open={Boolean(pendingFile)}
        onClose={closeAttachment}
        title="Send attachment"
        subtitle={pendingFile ? `${pendingFile.file.name} · ${formatBytes(pendingFile.file.size)}` : ''}
        size="md"
        closeOnBackdrop={!uploading}
        footer={(
          <>
            <button type="button" className="btn btn-ghost" onClick={closeAttachment} disabled={uploading}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={sendAttachment} disabled={uploading}>
              {uploading ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
              {uploading ? 'Sending…' : 'Send'}
            </button>
          </>
        )}
      >
        {pendingFile && (
          <div className="attach-preview">
            <div className={`attach-preview-media kind-${pendingFile.kind}`}>
              {pendingFile.kind === 'image' && pendingFile.previewUrl && <img src={pendingFile.previewUrl} alt="Attachment preview" />}
              {pendingFile.kind === 'video' && pendingFile.previewUrl && <video src={pendingFile.previewUrl} controls playsInline />}
              {pendingFile.kind === 'audio' && pendingFile.previewUrl && (
                <div className="attach-preview-audio"><FileAudio size={28} /><audio src={pendingFile.previewUrl} controls /></div>
              )}
              {pendingFile.kind === 'document' && (
                <div className="attach-preview-doc"><FileText size={34} /><div><strong>{pendingFile.file.name}</strong><small>{pendingFile.file.type || 'File'} · {formatBytes(pendingFile.file.size)}</small></div></div>
              )}
            </div>
            {['image', 'video'].includes(pendingFile.kind) && (
              <label className="attach-original-quality">
                <input
                  type="checkbox"
                  checked={originalQuality}
                  onChange={(event) => setOriginalQuality(event.target.checked)}
                  disabled={uploading}
                />
                <span>
                  <strong>Send in original quality</strong>
                  <small>Sends the file as a document so WhatsApp does not compress or resize it.</small>
                </span>
              </label>
            )}
            <div className="field attach-caption-field">
              <label htmlFor="attach-caption">Caption <span className="optional">optional</span></label>
              <textarea
                id="attach-caption"
                value={attachmentCaption}
                onChange={(e) => setAttachmentCaption(e.target.value)}
                placeholder="Add a message with this attachment…"
                rows={2}
                maxLength={4096}
                disabled={uploading}
              />
            </div>
            {uploading && <div className="attach-uploading"><Loader2 size={15} className="spin" /> Uploading to WhatsApp and sending…</div>}
          </div>
        )}
      </Modal>
    </div>
  );
}
