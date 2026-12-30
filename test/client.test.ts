import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createApp, AppBridgeError } from '../dist/index.js';

const PANEL = 'https://magaza.tsoftpanel.com';

type Handler = (message: any) => { ok: boolean; payload?: unknown; error?: string } | undefined;

function setup({ search = '', origin = PANEL, handler = (() => ({ ok: true, payload: {} })) as Handler, ping = (() => ({ ok: true, payload: {} })) as Handler } = {}) {
  const sent: any[] = [];
  const pings: any[] = [];
  const win = new EventTarget() as any;
  const parent = {
    postMessage(message: any, targetOrigin: string) {
      if (message.type === 'bridge.ping') {
        pings.push({ message, targetOrigin });
        const answer = ping(message);
        if (answer) queueMicrotask(() => reply({ source: 'tsoft-panel', version: 1, id: message.id, ...answer }));
        return;
      }
      sent.push({ message, targetOrigin });
      const answer = handler(message);
      if (answer) queueMicrotask(() => reply({ source: 'tsoft-panel', version: 1, id: message.id, ...answer }));
    },
  };
  const reply = (data: unknown, origin = PANEL, source: unknown = parent) =>
    win.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }));
  win.parent = parent;
  win.location = { search, ancestorOrigins: [origin] };
  (globalThis as any).window = win;
  (globalThis as any).document = { referrer: '' };
  return { sent, pings, reply };
}

const jwt = (exp: number, extra: object = {}) => `x.${Buffer.from(JSON.stringify({ exp, ...extra })).toString('base64url')}.y`;

test('panel dışında açılınca not_embedded fırlatır', () => {
  const win = new EventTarget() as any;
  win.parent = win;
  (globalThis as any).window = win;
  assert.throws(() => createApp(), (e: any) => e instanceof AppBridgeError && e.code === 'not_embedded');
});

test('zarf sözleşmeye uyar ve panel origin\'ine gider', async () => {
  const { sent } = setup();
  const app = createApp();
  await app.toast('Kaydedildi', { variant: 'error' });
  assert.equal(sent[0].targetOrigin, PANEL);
  assert.deepEqual({ ...sent[0].message, id: undefined }, {
    source: 'tsoft-app', version: 1, id: undefined, type: 'toast.show', payload: { message: 'Kaydedildi', variant: 'error' },
  });
  assert.ok(sent[0].message.id.length <= 64);
  app.destroy();
});

test('panel hata kodu AppBridgeError olarak döner', async () => {
  setup({ handler: () => ({ ok: false, error: 'missing_scope' }) });
  const app = createApp();
  await assert.rejects(app.pickResource({ type: 'product' }), (e: any) => e.code === 'missing_scope');
  app.destroy();
});

test('yanıt gelmezse timeout ile reddedilir', async () => {
  setup({ handler: () => undefined });
  const app = createApp({ timeout: 20 });
  await assert.rejects(app.setHeight(400), (e: any) => e.code === 'timeout');
  app.destroy();
});

test('başka origin ya da pencereden gelen yanıt yok sayılır', async () => {
  const { sent, reply } = setup({ handler: () => undefined });
  const app = createApp({ timeout: 30 });
  const pending = app.navigate.panel('orders');
  const id = sent[0].message.id;
  reply({ source: 'tsoft-panel', version: 1, id, ok: true, payload: {} }, 'https://evil.example.com');
  reply({ source: 'tsoft-panel', version: 1, id, ok: true, payload: {} }, PANEL, {});
  await assert.rejects(pending, (e: any) => e.code === 'timeout');
  app.destroy();
});

test('URL\'deki geçerli token önbellekten döner, süresi yakınsa yenilenir', async () => {
  const fresh = jwt(Math.floor(Date.now() / 1000) + 600);
  const { sent } = setup({ search: `?session=${fresh}&code=abc`, handler: () => ({ ok: true, payload: { token: 'yeni', expires_in: 600, scopes: ['read_products'] } }) });
  const app = createApp();
  assert.equal(app.installCode, 'abc');
  assert.equal(await app.getSessionToken(), fresh);
  assert.equal(sent.length, 0);
  const [a, b] = await Promise.all([app.getSession({ forceRefresh: true }), app.getSession({ forceRefresh: true })]);
  assert.equal(sent.length, 1, 'eşzamanlı yenilemeler tek istekte birleşir');
  assert.deepEqual(a.scopes, ['read_products']);
  assert.equal(b.token, 'yeni');
  app.destroy();

  setup({ search: `?session=${jwt(Math.floor(Date.now() / 1000) + 5)}`, handler: () => ({ ok: true, payload: { token: 'yeni', expires_in: 600, scopes: [] } }) });
  const expiring = createApp();
  assert.equal(await expiring.getSessionToken(), 'yeni');
  expiring.destroy();
});

test('bilgisayar saati geriyken URL token\'ı ömrü dolunca yenilenir', async (t) => {
  const opened = performance.timeOrigin;
  const serverNow = Math.floor(opened / 1000) + 300;
  const token = jwt(serverNow + 60, { iat: serverNow });
  const { sent } = setup({ search: `?session=${token}`, handler: () => ({ ok: true, payload: { token: 'yeni', expires_in: 60, scopes: [] } }) });
  const now = t.mock.method(Date, 'now', () => opened + 10_000);
  const app = createApp();
  assert.equal(await app.getSessionToken(), token);
  assert.equal(sent.length, 0);

  now.mock.mockImplementation(() => opened + 50_000);
  assert.equal(await app.getSessionToken(), 'yeni');
  assert.equal(sent.length, 1);

  now.mock.mockImplementation(() => opened + 80_000);
  assert.equal(await app.getSessionToken(), 'yeni');
  assert.equal(sent.length, 1);
  app.destroy();
});

test('pickFile seçilen görselin yolunu ve önizleme adresini döner, iptal cancelled olur', async () => {
  const replies = [
    { url: 'Data/Images/banner.webp', previewUrl: 'https://magaza.test/Data/Images/banner.webp' },
    { url: null, cancelled: true },
  ];
  const { sent } = setup({ handler: () => ({ ok: true, payload: replies.shift() }) });
  const app = createApp();
  assert.deepEqual(await app.pickFile({ accept: ['png', 'webp'] }), {
    url: 'Data/Images/banner.webp',
    previewUrl: 'https://magaza.test/Data/Images/banner.webp',
    cancelled: false,
  });
  assert.deepEqual(await app.pickFile(), { url: null, previewUrl: null, cancelled: true });
  assert.deepEqual(sent.map((s) => [s.message.type, s.message.payload]), [
    ['files.pick', { accept: ['png', 'webp'] }],
    ['files.pick', {}],
  ]);
  app.destroy();
});

test('pickFile eski panelde unsupported_type ile reddedilir', async () => {
  setup({ handler: () => ({ ok: false, error: 'unsupported_type' }) });
  const app = createApp();
  await assert.rejects(app.pickFile(), (e: any) => e.code === 'unsupported_type');
  app.destroy();
});

test('saveBar.show kullanıcının düğmesini döner, zaman aşımı yoktur; hide çubuğu kapatır', async () => {
  const replies: any[] = [{ action: 'save' }, { action: 'garip' }, {}];
  const { sent } = setup({ handler: () => ({ ok: true, payload: replies.shift() }) });
  const app = createApp({ timeout: 5 });
  assert.deepEqual(await app.saveBar.show({ message: 'Düzen değişti' }), { action: 'save' });
  assert.deepEqual(await app.saveBar.show(), { action: 'dismissed' });
  await app.saveBar.hide();
  assert.deepEqual(sent.map((s) => [s.message.type, s.message.payload]), [
    ['save-bar.show', { message: 'Düzen değişti' }],
    ['save-bar.show', {}],
    ['save-bar.hide', {}],
  ]);
  app.destroy();
});

test('saveBar.show eski panelde unsupported_type ile reddedilir', async () => {
  setup({ handler: () => ({ ok: false, error: 'unsupported_type' }) });
  const app = createApp();
  await assert.rejects(app.saveBar.show(), (e: any) => e.code === 'unsupported_type');
  app.destroy();
});

test('confirm, navigate ve pickResource yükleri', async () => {
  const { sent } = setup({
    handler: (m) => ({ ok: true, payload: m.type === 'confirm.open' ? { confirmed: true } : m.type === 'resource.pick' ? { ids: [7, 9] } : {} }),
  });
  const app = createApp();
  assert.equal(await app.confirm('Silinsin mi?'), true);
  await app.navigate.panel('order', 42);
  await app.navigate.app('/ayarlar?sekme=2');
  assert.deepEqual(await app.pickResource({ type: 'product', multiple: true }), { ids: [7, 9], cancelled: false });
  assert.deepEqual(await app.pickResource({ type: 'category' }), { ids: [7, 9], cancelled: false });
  assert.deepEqual(sent.map((s) => [s.message.type, s.message.payload]), [
    ['confirm.open', { message: 'Silinsin mi?', title: undefined, confirmText: undefined }],
    ['navigate.panel', { resource: 'order', id: '42' }],
    ['navigate.app', { path: '/ayarlar?sekme=2' }],
    ['resource.pick', { type: 'product', multiple: true }],
    ['resource.pick', { type: 'category', multiple: false }],
  ]);
  app.destroy();
});

test('nav.set yalnız label ve path gönderir', async () => {
  const { sent } = setup();
  const app = createApp();
  await app.nav.set([{ label: 'Gönderiler', path: '/shipments', extra: 1 } as any, { label: 'Ayarlar', path: '/settings' }]);
  await app.nav.set([]);
  assert.deepEqual(sent.map((s) => [s.message.type, s.message.payload]), [
    ['nav.set', { items: [{ label: 'Gönderiler', path: '/shipments' }, { label: 'Ayarlar', path: '/settings' }] }],
    ['nav.set', { items: [] }],
  ]);
  app.destroy();
});

test('modal.close yalnız refresh bayrağını gönderir', async () => {
  const { sent } = setup();
  const app = createApp();
  await app.modal.close();
  await app.modal.close({ refresh: true });
  assert.deepEqual(sent.map((s) => [s.message.type, s.message.payload]), [
    ['modal.close', { refresh: false }],
    ['modal.close', { refresh: true }],
  ]);
  app.destroy();
});

test('billing.confirm kimliği gönderir, zaman aşımı yoktur, durumu döner', async () => {
  const { sent } = setup({
    handler: (m) => (m.payload.id === 'yok' ? { ok: false, error: 'charge_not_found' } : { ok: true, payload: { status: m.payload.id === 'garip' ? 'paid' : 'active' } }),
  });
  const app = createApp({ timeout: 1 });
  assert.deepEqual(await app.billing.confirm({ id: 'c-1' }), { status: 'active' });
  assert.deepEqual(await app.billing.confirm({ id: 'garip' }), { status: 'pending' }, 'tanınmayan durum pending sayılır');
  await assert.rejects(app.billing.confirm({ id: 'yok' }), (e: any) => e instanceof AppBridgeError && e.code === 'charge_not_found');
  assert.deepEqual(sent[0].message.type, 'billing.confirm');
  assert.deepEqual(sent[0].message.payload, { id: 'c-1' });
  app.destroy();

  setup({ handler: () => undefined });
  const slow = createApp({ timeout: 1 });
  const waiting = slow.billing.confirm({ id: 'c-2' });
  let settled = false;
  waiting.catch(() => {}).finally(() => (settled = true));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(settled, false, 'varsayılan zaman aşımı uygulanmaz');
  await assert.rejects(slow.billing.confirm({ id: 'c-3', timeout: 5 }), (e: any) => e.code === 'timeout');
  slow.destroy();
  await assert.rejects(waiting, (e: any) => e.code === 'destroyed');
});

test('kullanıcıyı bekleyen çağrılardan önce panel bir kez yoklanır', async () => {
  const { sent, pings } = setup();
  const app = createApp();
  await app.confirm('Emin misiniz?');
  await app.billing.confirm({ id: 'c-1' });
  await app.pickResource({ type: 'product' });
  assert.equal(pings.length, 1);
  assert.deepEqual(pings[0].message.payload, {});
  assert.equal(pings[0].targetOrigin, PANEL);
  assert.equal(sent.length, 3);
  app.destroy();
});

test('panel yoklamaya yanıt vermezse billing.confirm panel_unreachable ile reddedilir, yoklama tekrarlanır', async () => {
  let answer = false;
  const { sent, pings } = setup({ ping: () => (answer ? { ok: true, payload: {} } : undefined) });
  const app = createApp({ timeout: 5 });
  await assert.rejects(app.billing.confirm({ id: 'c-1' }), (e: any) => e instanceof AppBridgeError && e.code === 'panel_unreachable' && e.message.includes(PANEL));
  assert.equal(sent.length, 0, 'yanıt alınamayan kanala ücret isteği gönderilmez');
  answer = true;
  assert.deepEqual(await app.billing.confirm({ id: 'c-1' }), { status: 'pending' });
  assert.equal(pings.length, 2);
  app.destroy();
});

test('eski panelin unsupported_type yanıtı kanalın açık olduğunu gösterir', async () => {
  const { sent } = setup({ ping: () => ({ ok: false, error: 'unsupported_type' }), handler: () => ({ ok: true, payload: { confirmed: true } }) });
  const app = createApp();
  assert.equal(await app.confirm('Emin misiniz?'), true);
  assert.equal(sent[0].message.type, 'confirm.open');
  app.destroy();
});

test('zaman aşımı verilen çağrıda yoklama yapılmaz', async () => {
  const { pings } = setup({ handler: () => ({ ok: true, payload: { status: 'active' } }) });
  const app = createApp();
  assert.deepEqual(await app.billing.confirm({ id: 'c-1', timeout: 1000 }), { status: 'active' });
  assert.equal(pings.length, 0);
  app.destroy();
});

test('billing.selectPlan plan seçimini açar', async () => {
  const { sent } = setup({ handler: () => ({ ok: true, payload: {} }) });
  const app = createApp();
  assert.equal(await app.billing.selectPlan(), undefined);
  assert.equal(sent[0].message.type, 'billing.selectPlan');
  assert.deepEqual(sent[0].message.payload, {});
  app.destroy();
});

test('layout.set tam genişlik ister', async () => {
  const { sent } = setup({ handler: () => ({ ok: true, payload: {} }) });
  const app = createApp();
  assert.equal(await app.layout.set({ fullWidth: true }), undefined);
  assert.equal(sent[0].message.type, 'layout.set');
  assert.deepEqual(sent[0].message.payload, { fullWidth: true });
  app.destroy();
});

test('destroy bekleyen istekleri reddeder', async () => {
  setup({ handler: () => undefined });
  const app = createApp();
  const pending = app.confirm('?');
  app.destroy();
  await assert.rejects(pending, (e: any) => e.code === 'destroyed');
  await assert.rejects(app.toast('x'), (e: any) => e.code === 'destroyed');
});

test('üst pencere T-Soft paneli değilse not_embedded; panelOrigin elle verilirse denetlenmez', () => {
  setup({ origin: 'https://evil.example.com' });
  assert.throws(() => createApp(), (e: any) => e.code === 'not_embedded');
  setup({ origin: 'https://tsoftpanel.com.evil.com' });
  assert.throws(() => createApp(), (e: any) => e.code === 'not_embedded');
  for (const origin of ['https://tsoftpanel.com', 'https://v5--13150.paneltsoft.com', 'https://a.tsoftpanel.net']) {
    setup({ origin });
    createApp().destroy();
  }
  setup({ origin: 'http://localhost:3000' });
  assert.equal(createApp({ panelOrigin: 'http://localhost:3000' }).panelOrigin, 'http://localhost:3000');
});

test('claims URL token\'ından okunur, yenilemede güncellenir', async () => {
  const exp = Math.floor(Date.now() / 1000) + 600;
  setup({
    search: `?session=${jwt(exp, { store_id: 's1', dest: 'magaza.com', aud: 'app.ornek' })}`,
    handler: () => ({ ok: true, payload: { token: jwt(exp, { store_id: 's1', dest: 'çiçek.com' }), expires_in: 60, scopes: [] } }),
  });
  const app = createApp();
  assert.equal(app.claims?.dest, 'magaza.com');
  assert.equal(app.claims?.aud, 'app.ornek');
  await app.getSession({ forceRefresh: true });
  assert.equal(app.claims?.dest, 'çiçek.com', 'UTF-8 çözülür');
  app.destroy();
});

test('nova.ask soruyu panele gönderir; eski panelde unsupported_type ile reddedilir', async () => {
  const { sent } = setup({ handler: () => ({ ok: true, payload: {} }) });
  const app = createApp();
  assert.equal(await app.nova.ask({ question: 'Kargo eşleştirmesini nasıl yaparım?' }), undefined);
  const message = sent.find((item: any) => (item.message ?? item).type === 'nova.ask') as any;
  assert.deepEqual((message.message ?? message).payload, { question: 'Kargo eşleştirmesini nasıl yaparım?' });
  app.destroy();

  setup({ handler: () => ({ ok: false, error: 'unsupported_type' }) });
  const old = createApp();
  await assert.rejects(old.nova.ask({ question: 'x' }), (e: any) => e.code === 'unsupported_type');
  old.destroy();
});

test('tarayıcı derlemesi TSoftAppGate global\'ini tanımlar', () => {
  const source = readFileSync(new URL('../dist/tsoft-app-gate.min.js', import.meta.url), 'utf8');
  const context: any = { window: {}, TextDecoder, atob, URLSearchParams };
  vm.runInNewContext(source + ';window.TSoftAppGate = TSoftAppGate;', context);
  assert.equal(typeof context.window.TSoftAppGate.createApp, 'function');
  assert.equal(typeof context.window.TSoftAppGate.isEmbedded, 'function');
  assert.equal(context.window.TSoftAppGate.BRIDGE_VERSION, 1);
});
