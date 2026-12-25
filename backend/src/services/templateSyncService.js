import db from '../config/db.js';
import config from '../config/whatsappConfig.js';
import { getAccountByProject, getAccountById } from '../models/whatsappAccountModel.js';
import { ngoIdFromProjectId } from '../models/bankAuditModel.js';

function metaErrorMessage(result, fallback) {
  const error = result?.error
  if (!error) return fallback
  const details = error.error_data?.details || error.error_user_msg || ''
  const message = error.message || fallback
  return details && details !== message ? `${message}: ${details}` : message
}

function otpButtonFromCurrent(current) {
  const buttonsComponent = (Array.isArray(current?.components) ? current.components : [])
    .find((component) => String(component?.type || '').toUpperCase() === 'BUTTONS')
  const original = Array.isArray(buttonsComponent?.buttons) ? buttonsComponent.buttons[0] : null
  if (!original) return null
  const type = String(original.type || '').toUpperCase()
  if (type === 'OTP') {
    return { ...original, type: 'OTP', otp_type: String(original.otp_type || 'COPY_CODE').toUpperCase() }
  }
  if (type === 'URL' && /whatsapp\.com\/otp\/code/i.test(String(original.url || ''))) {
    let otpType = 'COPY_CODE'
    try {
      const parsed = new URL(original.url)
      otpType = String(parsed.searchParams.get('otp_type') || 'COPY_CODE').toUpperCase()
    } catch { /* default copy-code */ }
    return { type: 'OTP', otp_type: otpType, text: String(original.text || '').trim() }
  }
  if (type === 'COPY_CODE') {
    return { type: 'OTP', otp_type: 'COPY_CODE', text: String(original.text || '').trim() }
  }
  return null
}

/**
 * Authentication templates have a fixed body and a special OTP button shape on
 * Meta. The standard template form cannot send raw body/footer text for them:
 * Meta expects `add_security_recommendation` on BODY, `code_expiration_minutes`
 * on FOOTER, and an OTP button (`otp_type: COPY_CODE` / ONE_TAP / ZERO_TAP)
 * instead of the copy-code URL returned by list/get.
 */
export function buildAuthenticationComponents(input = {}, current = null) {
  const components = [{
    type: 'BODY',
    add_security_recommendation: input?.addSecurityRecommendation !== false,
  }];

  const rawMinutes = input?.codeExpirationMinutes;
  if (rawMinutes !== null && rawMinutes !== undefined && String(rawMinutes).trim() !== '') {
    const minutes = Number(rawMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 90) {
      throw new Error('Code expiry must be a whole number between 1 and 90 minutes.');
    }
    components.push({ type: 'FOOTER', code_expiration_minutes: minutes });
  }

  const originalOtp = otpButtonFromCurrent(current);
  if (originalOtp) {
    const inputButton = Array.isArray(input?.buttons) ? input.buttons[0] : null;
    const text = String(inputButton?.text ?? originalOtp.text ?? '').trim().slice(0, 25);
    const button = { type: 'OTP', otp_type: originalOtp.otp_type || 'COPY_CODE' };
    if (text) button.text = text;
    if (originalOtp.type === 'OTP') {
      for (const [key, value] of Object.entries(originalOtp)) {
        if (['type', 'otp_type', 'text'].includes(key)) continue;
        if (value !== undefined && value !== null) button[key] = value;
      }
    }
    components.push({ type: 'BUTTONS', buttons: [button] });
  }
  return components;
}

export async function syncTemplatesForProject(accountProject) {
  const account = await getAccountByProject(accountProject);
  if (!account?.waba_id || !account?.access_token) {
    throw new Error(`WhatsApp account for project "${accountProject}" needs waba_id and access_token`);
  }

  const templates = [];
  let url = `https://graph.facebook.com/${config.apiVersion}/${account.waba_id}/message_templates?fields=name,status,category,language,components,id&limit=200`;
  for (let page = 0; page < 5 && url; page++) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${account.access_token}` } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || 'Meta API error while fetching templates');
    templates.push(...(result.data || []));
    url = result.paging?.next || null;
  }

  const { inserted, updated } = await syncLocalTemplates(accountProject, templates);
  return { project: accountProject, fetched: templates.length, inserted, updated };
}

/** Mirror Meta's current template statuses into the local `whatsapp_templates` table. */
async function syncLocalTemplates(accountProject, templates) {
  let inserted = 0;
  let updated = 0;

  let ngoId = null;
  try { ngoId = await ngoIdFromProjectId(accountProject); } catch { ngoId = null; }
  if (!ngoId) {
    const { data: ngos } = await db.from('ngos').select('id').limit(1);
    ngoId = ngos?.[0]?.id || null;
  }

  for (const tpl of templates) {
    const { data: existing } = await db
      .from('whatsapp_templates')
      .select('id')
      .eq('project', accountProject)
      .eq('name', tpl.name)
      .eq('language', tpl.language || 'en')
      .maybeSingle();

    const row = {
      name: tpl.name,
      language: tpl.language || 'en',
      category: tpl.category || null,
      status: (tpl.status || '').toUpperCase(),
      meta_template_id: tpl.id ? String(tpl.id) : null,
      components: tpl.components || null,
      project: accountProject,
      ngo_id: ngoId,
      updated_at: new Date().toISOString(),
    };

    if (existing) {
      const { error: updErr } = await db.from('whatsapp_templates').update(row).eq('id', existing.id);
      if (updErr) throw updErr;
      updated++;
    } else {
      const { error: insErr } = await db.from('whatsapp_templates').insert(row);
      if (insErr) throw insErr;
      inserted++;
    }
  }

  const fetchedNames = new Set(templates.map((t) => t.name));

  // Templates that no longer exist on Meta (or are no longer approved) must
  // stop appearing as sendable: mark any DB row for this project whose name is
  // not in the freshly fetched set as PAUSED so getTemplates filters it out.
  try {
    const { data: existingRows } = await db
      .from('whatsapp_templates')
      .select('id, name, status')
      .eq('project', accountProject);
    const staleIds = (existingRows || [])
      .filter((r) => !fetchedNames.has(r.name) && String(r.status || '').toUpperCase() === 'APPROVED')
      .map((r) => r.id);
    if (staleIds.length > 0) {
      await db.from('whatsapp_templates').update({ status: 'PAUSED', updated_at: new Date().toISOString() }).in('id', staleIds);
    }
  } catch (e) {
    console.warn('[templateSync] stale-mark failed:', e?.message || e);
  }

  return { inserted, updated };
}

async function resolveMetaAppCandidates(account, apiVersion) {
  const ids = [];
  const add = (v) => {
    const s = String(v || '').trim();
    if (s && !ids.includes(s)) ids.push(s);
  };
  add(config.appId);
  add(process.env.WHATSAPP_APP_ID);
  add(process.env.META_APP_ID);
  add(process.env.META_ADS_APP_ID);

  // No WHATSAPP_APP_ID in env: ask Meta which apps are subscribed to this WABA
  // (the same token that manages templates usually has permission to read it).
  if (account?.waba_id && account?.access_token) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${apiVersion}/${account.waba_id}/subscribed_apps`,
        { headers: { Authorization: `Bearer ${account.access_token}` } }
      );
      const json = await res.json();
      if (!res.ok) {
        console.warn('[templateSync] subscribed_apps lookup failed:', json?.error?.message || res.status);
      } else {
        for (const app of json?.data || []) {
          add(app?.whatsapp_business_api_data?.id);
          add(app?.id);
        }
      }
    } catch (e) {
      console.warn('[templateSync] subscribed_apps lookup error:', e?.message || e);
    }
  }
  return ids;
}

export async function uploadTemplateHeaderMedia(accountId, { buffer, mimeType }) {
  const account = await getAccountById(accountId);
  if (!account) throw new Error('WhatsApp account not found');
  if (!account.access_token) throw new Error('WhatsApp account needs access_token');
  const apiVersion = config.apiVersion || 'v23.0';
  const appIds = await resolveMetaAppCandidates(account, apiVersion);
  if (!appIds.length) {
    throw new Error('WHATSAPP_APP_ID is not configured. Add your Meta App ID to backend .env as WHATSAPP_APP_ID and restart the server.');
  }

  // 1. Create an upload session, trying each candidate Meta app ID.
  let sessionJson = null;
  let lastError = '';
  for (const appId of appIds) {
    const sessionRes = await fetch(
      `https://graph.facebook.com/${apiVersion}/${appId}/uploads?file_length=${buffer.length}&file_type=${encodeURIComponent(mimeType)}&access_token=${encodeURIComponent(account.access_token)}`,
      { method: 'POST' }
    );
    sessionJson = await sessionRes.json();
    if (sessionRes.ok && sessionJson?.id) break;
    lastError = sessionJson?.error?.message || 'Failed to create Meta upload session';
    sessionJson = null;
  }
  if (!sessionJson?.id) {
    throw new Error(lastError || 'Failed to create Meta upload session');
  }
  const sessionId = sessionJson.id;

  // 2. Upload the file bytes.
  const uploadRes = await fetch(`https://graph.facebook.com/${apiVersion}/${sessionId}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${account.access_token}`,
      'Content-Type': mimeType,
      'file_offset': '0',
    },
    body: buffer,
  });
  const uploadJson = await uploadRes.json();
  if (!uploadRes.ok || !uploadJson?.h) {
    throw new Error(uploadJson?.error?.message || 'Failed to upload media to Meta');
  }
  return uploadJson.h;
}

// Shared by create and edit so an edit never silently drops a component type
// the form already supports (header, body, footer, buttons).
export function buildTemplateComponents(input = {}) {
  const components = [];
  const headerType = String(input?.headerType || 'NONE').toUpperCase();
  const headerText = String(input?.headerText || input?.header || '').trim();
  const headerHandle = String(input?.headerHandle || input?.header_handle || '').trim();
  const body = String(input?.body || '').trim();
  const footer = String(input?.footer || '').trim();

  if (headerType === 'TEXT' && headerText) {
    components.push({ type: 'HEADER', format: 'TEXT', text: headerText });
  } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerType)) {
    const comp = { type: 'HEADER', format: headerType };
    if (headerHandle) comp.example = { header_handle: [headerHandle] };
    components.push(comp);
  }

  // Meta requires an example for any body text containing {{n}} variables.
  const bodyComponent = { type: 'BODY', text: body };
  const varMatches = [...body.matchAll(/\{\{(\d+)\}\}/g)];
  if (varMatches.length > 0) {
    const maxVar = Math.max(...varMatches.map((m) => parseInt(m[1], 10)));
    const rawExamples = Array.isArray(input?.bodyExamples)
      ? input.bodyExamples
      : Array.isArray(input?.exampleValues) ? input.exampleValues : [];
    const exampleValues = Array.from({ length: maxVar }, (_, i) => {
      const value = String(rawExamples[i] ?? '').trim();
      return value || `sample${i + 1}`;
    });
    bodyComponent.example = { body_text: [exampleValues] };
  }
  components.push(bodyComponent);
  if (footer) components.push({ type: 'FOOTER', text: footer });

  const buttons = Array.isArray(input?.buttons) ? input.buttons : [];
  const btnComponents = buttons.map((b) => {
    const type = String(b?.type || 'QUICK_REPLY').toUpperCase();
    const text = String(b?.text || '').trim();
    if (type === 'URL') {
      if (!text) return null;
      const button = { type: 'URL', text, url: String(b?.url || '').trim() };
      const example = String(b?.example || '').trim();
      if (example && /\{\{\d+\}\}/.test(button.url)) button.example = [example];
      return button;
    }
    if (type === 'VOICE_CALL') return text ? { type: 'VOICE_CALL', text } : null;
    if (type === 'PHONE_NUMBER') {
      if (!text) return null;
      return { type: 'PHONE_NUMBER', text, phone_number: String(b?.phone_number || b?.phone || '').trim() };
    }
    if (type === 'FLOW') {
      if (!text) return null;
      const flowId = String(b?.flowId || b?.flow_id || '').trim();
      const flowName = String(b?.flowName || b?.flow_name || '').trim();
      if (!flowId && !flowName) return null;
      const button = {
        type: 'FLOW',
        text,
        flow_action: String(b?.flowAction || b?.flow_action || 'navigate').toLowerCase(),
      };
      if (flowId) button.flow_id = flowId;
      else button.flow_name = flowName;
      const navigateScreen = String(b?.navigateScreen || b?.navigate_screen || '').trim();
      if (button.flow_action === 'navigate' && navigateScreen) button.navigate_screen = navigateScreen;
      return button;
    }
    if (type === 'COPY_CODE') {
      const example = String(b?.example || '').trim();
      return example ? { type: 'COPY_CODE', example } : null;
    }
    if (type === 'PAYMENT_REQUEST') {
      const paymentType = String(b?.paymentType || b?.payment_type || '').trim();
      const paymentValue = String(b?.paymentValue || b?.payment_value || '').trim();
      let textOut = '';
      let paymentSetting = null;
      if (paymentType === 'payment_link' && paymentValue) {
        textOut = 'Open payment link';
        paymentSetting = { type: 'payment_link', payment_link: { uri: paymentValue } };
      } else if (paymentType === 'pix_dynamic_code' && paymentValue) {
        textOut = 'Copy Pix code';
        paymentSetting = { type: 'pix_dynamic_code', pix_dynamic_code: { code: paymentValue } };
      } else if (paymentType === 'boleto' && paymentValue) {
        textOut = 'Copy Boleto code';
        paymentSetting = { type: 'boleto', boleto: { digitable_line: paymentValue } };
      } else if (paymentType === 'offsite_card_pay') {
        textOut = 'Review payment';
        paymentSetting = { type: 'offsite_card_pay' };
      }
      if (!paymentSetting) return null;
      return { type: 'PAYMENT_REQUEST', text: textOut, payment_setting: paymentSetting };
    }
    if (type === 'REQUEST_CONTACT_INFO') {
      return { type: 'REQUEST_CONTACT_INFO', text: text || 'Share Contact Info' };
    }
    return text ? { type: 'QUICK_REPLY', text } : null;
  }).filter(Boolean);
  if (btnComponents.length) components.push({ type: 'BUTTONS', buttons: btnComponents });

  return components;
}

export async function createTemplateForAccount(accountId, input) {
  const account = await getAccountById(accountId);
  if (!account) throw new Error('WhatsApp account not found');
  if (!account.waba_id || !account.access_token) {
    throw new Error('WhatsApp account needs waba_id and access_token');
  }

  const name = String(input?.name || '').trim().toLowerCase().replace(/\s+/g, '_');
  const language = String(input?.language || 'en').trim() || 'en';
  const category = String(input?.category || 'UTILITY').trim().toUpperCase();
  const body = String(input?.body || '').trim();
  if (!name) throw new Error('Template name is required');
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error('Template name can only contain lowercase letters, numbers and underscores');
  }
  if (name.length > 80) throw new Error('Template name must be 80 characters or fewer');
  if (!body) throw new Error('Template body is required');

  const components = buildTemplateComponents(input);
  const payload = { name, language, category, components };

  const res = await fetch(
    `https://graph.facebook.com/${config.apiVersion}/${account.waba_id}/message_templates`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${account.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );
  const result = await res.json();
  if (!res.ok) {
    throw new Error(result?.error?.message || 'Meta API error while creating template');
  }

  let ngoId = null;
  try { ngoId = await ngoIdFromProjectId(account.project); } catch { ngoId = null; }
  if (!ngoId) {
    const { data: ngos } = await db.from('ngos').select('id').limit(1);
    ngoId = ngos?.[0]?.id || null;
  }

  const row = {
    name,
    language,
    category,
    status: String(result?.status || 'PENDING').toUpperCase(),
    meta_template_id: result?.id ? String(result.id) : null,
    components,
    project: account.project,
    ngo_id: ngoId,
    updated_at: new Date().toISOString(),
  };

  const { data: existing } = await db
    .from('whatsapp_templates')
    .select('id')
    .eq('project', account.project)
    .eq('name', name)
    .eq('language', language)
    .maybeSingle();

  if (existing) {
    await db.from('whatsapp_templates').update(row).eq('id', existing.id);
  } else {
    await db.from('whatsapp_templates').insert(row);
  }

  return { ...result, name, language, category, status: row.status, components };
}

/**
 * Edit an existing Meta template. Meta replaces the entire components array,
 * so the complete set (header, body, footer, buttons) is rebuilt on every save.
 * Only approved, rejected and paused templates can be edited; an approved
 * template's category cannot change. Name and language are immutable on Meta.
 */
export async function updateTemplateForAccount(accountId, templateId, input = {}) {
  const account = await getAccountById(accountId);
  if (!account) throw new Error('WhatsApp account not found');
  if (!account.waba_id || !account.access_token) {
    throw new Error('WhatsApp account needs waba_id and access_token');
  }
  const id = String(templateId || '').trim();
  if (!id) throw new Error('Template ID is required');
  const body = String(input?.body || '').trim();

  const authHeaders = { Authorization: `Bearer ${account.access_token}` };
  const templateUrl = `https://graph.facebook.com/${config.apiVersion}/${id}`;

  const currentRes = await fetch(`${templateUrl}?fields=id,name,language,status,category,components`, { headers: authHeaders });
  const current = await currentRes.json().catch(() => ({}));
  if (!currentRes.ok) {
    throw new Error(current?.error?.message || 'Meta API error while loading template');
  }

  const status = String(current?.status || '').toUpperCase();
  if (!['APPROVED', 'REJECTED', 'PAUSED'].includes(status)) {
    throw new Error(`Templates with status ${status || 'UNKNOWN'} cannot be edited. Only approved, rejected or paused templates can be edited.`);
  }

  const currentCategory = String(current?.category || 'UTILITY').toUpperCase();
  const requestedCategory = String(input?.category || currentCategory).trim().toUpperCase();
  const isAuthTemplate = currentCategory === 'AUTHENTICATION';
  if (isAuthTemplate && requestedCategory !== 'AUTHENTICATION') {
    throw new Error("Category of an authentication template can't be changed.");
  }
  if (status === 'APPROVED' && requestedCategory !== currentCategory) {
    throw new Error("Category of an approved template can't be changed.");
  }
  if (!isAuthTemplate && !body) {
    throw new Error('Template body is required');
  }

  const components = isAuthTemplate
    ? buildAuthenticationComponents(input, current)
    : buildTemplateComponents(input);
  if (!components.some((component) => component.type === 'BODY')) {
    throw new Error('Template body is required');
  }

  if (!isAuthTemplate) {
    // An unchanged header must keep Meta's original HEADER component verbatim.
    // Reconstructing a media header from the sample URL returned by list/get can
    // invalidate it even when the operator only edited the body text.
    const originalHeader = (Array.isArray(current?.components) ? current.components : [])
      .find((component) => String(component?.type || '').toUpperCase() === 'HEADER')
    const headerIndex = components.findIndex((component) => component.type === 'HEADER')
    if (originalHeader && input?.keepHeader === true && headerIndex >= 0) {
      components[headerIndex] = originalHeader
    }
  }

  const payload = { components };
  if (status !== 'APPROVED' && !isAuthTemplate) payload.category = requestedCategory;

  const res = await fetch(templateUrl, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(metaErrorMessage(result, 'Meta API error while editing template'));
  }

  // Fetch Meta's post-edit view so the local mirror immediately reflects any
  // status/category/review changes instead of serving the stale pre-edit copy.
  let latest = null;
  try {
    const latestRes = await fetch(`${templateUrl}?fields=id,name,language,status,category,components`, { headers: authHeaders });
    const latestJson = await latestRes.json();
    if (latestRes.ok && latestJson?.id) latest = latestJson;
  } catch { /* best effort; local row still gets the submitted components */ }

  const name = String(latest?.name || current?.name || '').trim();
  const language = String(latest?.language || current?.language || 'en').trim() || 'en';
  const resolvedCategory = String(latest?.category || requestedCategory).toUpperCase();
  const resolvedStatus = String(latest?.status || status).toUpperCase();
  const resolvedComponents = Array.isArray(latest?.components) && latest.components.length
    ? latest.components
    : components;

  if (name) {
    let ngoId = null;
    try { ngoId = await ngoIdFromProjectId(account.project); } catch { ngoId = null; }
    if (!ngoId) {
      const { data: ngos } = await db.from('ngos').select('id').limit(1);
      ngoId = ngos?.[0]?.id || null;
    }
    const row = {
      name,
      language,
      category: resolvedCategory,
      status: resolvedStatus,
      meta_template_id: String(latest?.id || id),
      components: resolvedComponents,
      project: account.project,
      updated_at: new Date().toISOString(),
    };
    const { data: existing } = await db
      .from('whatsapp_templates')
      .select('id')
      .eq('project', account.project)
      .eq('name', name)
      .eq('language', language)
      .maybeSingle();
    if (existing) {
      await db.from('whatsapp_templates').update(row).eq('id', existing.id);
    } else {
      await db.from('whatsapp_templates').insert({ ...row, ngo_id: ngoId });
    }
  }

  return {
    ...result,
    success: true,
    template: {
      id: String(latest?.id || id),
      name: name || current?.name || null,
      language,
      status: resolvedStatus,
      category: resolvedCategory,
      components: resolvedComponents,
    },
  };
}

export async function listTemplatesForAccountAll(accountId) {
  const account = await getAccountById(accountId);
  if (!account) throw new Error('WhatsApp account not found');
  if (!account.waba_id || !account.access_token) {
    throw new Error('WhatsApp account needs waba_id and access_token');
  }
  const base = `https://graph.facebook.com/${config.apiVersion}/${account.waba_id}/message_templates`;
  const headers = { Authorization: `Bearer ${account.access_token}` };
  let res = await fetch(`${base}?fields=id,name,language,status,category,components,rejection_reason&limit=200`, { headers });
  let result = await res.json();
  if (!res.ok && /rejection_reason|components/.test(String(result?.error?.message || ''))) {
    // Older Meta API versions may not expose these fields; fall back to basics.
    res = await fetch(`${base}?fields=name,language,status,category&limit=200`, { headers });
    result = await res.json();
  }
  if (!res.ok) throw new Error(result?.error?.message || 'Meta API error while listing templates');
  const templates = (result?.data || []).map(t => ({
    id: t.id ? String(t.id) : null,
    name: t.name,
    language: t.language,
    status: t.status,
    category: t.category,
    components: t.components || [],
    rejection_reason: t.rejection_reason || null,
  }));
  // Keep local whatsapp_templates in sync so newly approved templates are
  // immediately sendable by every surface that reads the local mirror.
  try { await syncLocalTemplates(account.project, templates); } catch (e) {
    console.warn('[templateSync] local status sync failed:', e?.message || e);
  }
  return templates;
}

export async function deleteTemplateForAccount(accountId, templateName) {
  const account = await getAccountById(accountId);
  if (!account) throw new Error('WhatsApp account not found');
  if (!account.waba_id || !account.access_token) {
    throw new Error('WhatsApp account needs waba_id and access_token');
  }
  const name = String(templateName || '').trim();
  if (!name) throw new Error('Template name is required');

  const res = await fetch(
    `https://graph.facebook.com/${config.apiVersion}/${account.waba_id}/message_templates?name=${encodeURIComponent(name)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${account.access_token}` },
    }
  );
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(result?.error?.message || 'Meta API error while deleting template');

  await db
    .from('whatsapp_templates')
    .delete()
    .eq('project', account.project)
    .eq('name', name);

  return { success: true };
}
