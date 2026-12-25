import test from 'node:test';
import assert from 'node:assert/strict';

import { buildAuthenticationComponents, buildTemplateComponents } from './templateSyncService.js';

test('buildTemplateComponents reconstructs the full template payload used by create and edit', () => {
  const components = buildTemplateComponents({
    headerType: 'TEXT',
    headerText: 'Donation update',
    body: 'Namaste {{1}}, your receipt for {{2}} is ready.',
    bodyExamples: ['Riya', '80G'],
    footer: 'Thank you',
    buttons: [
      { type: 'URL', text: 'View receipt', url: 'https://example.org/{{1}}', example: 'https://example.org/123' },
      { type: 'QUICK_REPLY', text: 'Talk to us' },
    ],
  });

  assert.deepEqual(components, [
    { type: 'HEADER', format: 'TEXT', text: 'Donation update' },
    { type: 'BODY', text: 'Namaste {{1}}, your receipt for {{2}} is ready.', example: { body_text: [['Riya', '80G']] } },
    { type: 'FOOTER', text: 'Thank you' },
    {
      type: 'BUTTONS',
      buttons: [
        { type: 'URL', text: 'View receipt', url: 'https://example.org/{{1}}', example: ['https://example.org/123'] },
        { type: 'QUICK_REPLY', text: 'Talk to us' },
      ],
    },
  ]);
});

test('buildTemplateComponents keeps an existing media header handle when nothing is replaced', () => {
  const components = buildTemplateComponents({
    headerType: 'IMAGE',
    headerHandle: 'https://example.org/header.png',
    body: 'Hello',
  });

  assert.deepEqual(components[0], {
    type: 'HEADER',
    format: 'IMAGE',
    example: { header_handle: ['https://example.org/header.png'] },
  });
  assert.deepEqual(components[1], { type: 'BODY', text: 'Hello' });
});

test('buildAuthenticationComponents converts Meta copy-code URL into an OTP button and keeps auth flags', () => {
  const current = {
    components: [
      { type: 'BODY', text: '*{{1}}* is your verification code.', add_security_recommendation: true },
      { type: 'FOOTER', text: 'Expires in 5 minutes.', code_expiration_minutes: 5 },
      {
        type: 'BUTTONS',
        buttons: [{
          type: 'URL',
          text: 'Copy code',
          url: 'https://www.whatsapp.com/otp/code/?otp_type=COPY_CODE&code_expiration_minutes=5&code=otp{{1}}',
        }],
      },
    ],
  };
  const components = buildAuthenticationComponents({
    addSecurityRecommendation: true,
    codeExpirationMinutes: 10,
    buttons: [{ text: 'Copy code' }],
  }, current);

  assert.deepEqual(components, [
    { type: 'BODY', add_security_recommendation: true },
    { type: 'FOOTER', code_expiration_minutes: 10 },
    { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: 'Copy code' }] },
  ]);
});

test('buildAuthenticationComponents omits expiry and disables security when requested', () => {
  const components = buildAuthenticationComponents({
    addSecurityRecommendation: false,
    codeExpirationMinutes: null,
  }, { components: [{ type: 'BODY' }, { type: 'FOOTER' }] });

  assert.deepEqual(components, [{ type: 'BODY', add_security_recommendation: false }]);
});

test('buildAuthenticationComponents preserves one-tap OTP metadata and rejects bad expiry', () => {
  const current = {
    components: [{
      type: 'BUTTONS',
      buttons: [{
        type: 'OTP',
        otp_type: 'ONE_TAP',
        text: 'Autofill',
        autofill_text: 'Autofill code',
        supported_apps: [{ package_name: 'com.example.app', signature_hash: 'abc' }],
      }],
    }],
  };
  const components = buildAuthenticationComponents({ codeExpirationMinutes: 5, buttons: [{ text: 'Autofill' }] }, current);
  assert.deepEqual(components[2], {
    type: 'BUTTONS',
    buttons: [{
      type: 'OTP',
      otp_type: 'ONE_TAP',
      text: 'Autofill',
      autofill_text: 'Autofill code',
      supported_apps: [{ package_name: 'com.example.app', signature_hash: 'abc' }],
    }],
  });
  assert.throws(() => buildAuthenticationComponents({ codeExpirationMinutes: 0 }), /between 1 and 90/);
  assert.throws(() => buildAuthenticationComponents({ codeExpirationMinutes: 91 }), /between 1 and 90/);
});

test('buildTemplateComponents maps payment request and drops empty optional components', () => {
  const components = buildTemplateComponents({
    headerType: 'NONE',
    body: 'Pay now',
    footer: '',
    buttons: [
      { type: 'PAYMENT_REQUEST', paymentType: 'payment_link', paymentValue: 'https://pay.example.org/1' },
      { type: 'URL', text: '', url: 'https://ignored.example.org' },
    ],
  });

  assert.equal(components.length, 2);
  assert.deepEqual(components[1], {
    type: 'BUTTONS',
    buttons: [{
      type: 'PAYMENT_REQUEST',
      text: 'Open payment link',
      payment_setting: { type: 'payment_link', payment_link: { uri: 'https://pay.example.org/1' } },
    }],
  });
});
