import {
  APP_SOURCE,
  BRIDGE_VERSION,
  PANEL_SOURCE,
  type BridgeErrorCode,
  type ChargeStatus,
  type NavItem,
  type PanelDetailResource,
  type PanelListResource,
  type PickableFileExtension,
  type SaveBarAction,
  type PickableResource,
  type RequestPayloads,
  type RequestType,
  type ResponsePayloads,
  type ToastVariant,
} from './protocol.js';

export class AppBridgeError extends Error {
  readonly code: BridgeErrorCode;

  constructor(code: BridgeErrorCode, message?: string) {
    super(message ?? `T-Soft App Bridge: ${code}`);
    this.name = 'AppBridgeError';
    this.code = code;
  }
}

export interface AppOptions {
  /**
   * Panelin origin'i. Verilmezse `location.ancestorOrigins` ya da `document.referrer`
   * üzerinden bulunur ve T-Soft panel alan adlarından biri olmalıdır. Elle verilen
   * değer bu listeyle denetlenmez; yerel geliştirme içindir.
   */
  panelOrigin?: string;
  /** Kullanıcı etkileşimi beklemeyen isteklerin zaman aşımı (ms). Varsayılan 10000. */
  timeout?: number;
}

export interface RequestOptions {
  /** Bu isteğin zaman aşımı (ms). `0` zaman aşımını kapatır. */
  timeout?: number;
}

/** Oturum token'ının içeriği. İmza doğrulanmadan okunur; güvenmeden önce sunucuda doğrulayın. */
export interface SessionClaims {
  iss: string;
  /** Uygulamanın prefix'i. */
  aud: string;
  /** Uygulamayı açan panel kullanıcısı. */
  sub: string;
  store_id: string;
  /** Mağaza alan adı. */
  dest: string;
  iat: number;
  nbf: number;
  exp: number;
  jti: string;
  [claim: string]: unknown;
}

export interface SessionToken {
  token: string;
  claims: SessionClaims | null;
  /** Token'ın geçerliliğini yitirdiği an (epoch ms). */
  expiresAt: number;
  /** Panelden alınmışsa uygulamanın kapsamları; URL'deki token için `null`. */
  scopes: string[] | null;
}

export interface ToastOptions extends RequestOptions {
  variant?: ToastVariant;
}

export interface ConfirmOptions extends RequestOptions {
  message: string;
  title?: string;
  confirmText?: string;
}

export interface PickOptions extends RequestOptions {
  type: PickableResource;
  multiple?: boolean;
}

export interface PickResult {
  ids: Array<string | number>;
  cancelled: boolean;
}

export interface PickFileOptions extends RequestOptions {
  /** İzin verilen uzantılar; verilmezse bütün görsel uzantıları. */
  accept?: PickableFileExtension[];
}

export interface PickFileResult {
  /** Mağaza içi yol (panelin kaydettiği biçim); iptalde `null`. */
  url: string | null;
  /** Görseli göstermek için tam adres; iptalde `null`. */
  previewUrl: string | null;
  cancelled: boolean;
}

export interface SaveBarOptions extends RequestOptions {
  /** Çubukta gösterilecek kısa metin (en fazla 100 karakter); verilmezse panelin varsayılan metni. */
  message?: string;
}

export interface SaveBarResult {
  action: SaveBarAction;
}

export interface BillingConfirmOptions extends RequestOptions {
  /** Uygulamanın sunucusunun Admin API ile oluşturduğu tek seferlik ücretin kimliği. */
  id: string;
}

export interface BillingConfirmResult {
  status: ChargeStatus;
}

export interface AutoResizeOptions {
  /** Yüksekliği ölçülecek öğe. Varsayılan `document.body`. */
  target?: Element;
}

export interface App {
  readonly panelOrigin: string;
  /** Elimizdeki son oturum token'ının içeriği; token yoksa `null`. */
  readonly claims: SessionClaims | null;
  /** Panelin kurulumdan hemen sonra URL'e eklediği `?code=` değeri. */
  readonly installCode: string | null;

  getSessionToken(options?: { forceRefresh?: boolean } & RequestOptions): Promise<string>;
  getSession(options?: { forceRefresh?: boolean } & RequestOptions): Promise<SessionToken>;
  toast(message: string, options?: ToastOptions): Promise<void>;
  /** Kullanıcı onaylarsa `true`, vazgeçerse `false`. Varsayılan olarak zaman aşımı yoktur. */
  confirm(options: ConfirmOptions | string): Promise<boolean>;
  navigate: {
    /** Panel adres çubuğunu uygulama içi yola eşitler; iframe'i yeniden yüklemez. */
    app(path: string, options?: RequestOptions): Promise<void>;
    panel(resource: PanelListResource, options?: RequestOptions): Promise<void>;
    panel(resource: PanelDetailResource, id: string | number, options?: RequestOptions): Promise<void>;
  };
  nav: {
    /**
     * Panelin sol menüsünde uygulamanın altındaki bağlantıları ayarlar (en fazla 8).
     * Tıklanan bağlantı iframe'i o yolla yeniden yükler; panel listeyi tarayıcıda saklar.
     */
    set(items: NavItem[], options?: RequestOptions): Promise<void>;
  };
  modal: {
    /**
     * Uygulama bir modal aksiyondan (`[[extensions]]` `.detail.action`) açıldıysa modalı kapatır.
     * `refresh: true` panelin o sayfanın verisini yeniden yüklemesini ister. Tam sayfada açılmışsa `unsupported_type`.
     */
    close(options?: { refresh?: boolean } & RequestOptions): Promise<void>;
  };
  saveBar: {
    /**
     * Panelin üstünde Kaydet / Vazgeç çubuğunu açar ve kullanıcı düğmeye basınca `{ action }` ile çözülür.
     * Çubuk açıkken panel, kullanıcı menüden ya da alt menüden ayrılmak veya sekmeyi kapatmak isterse onay ister.
     * `save` gelince kaydedin; başarılıysa `hide()`, değişiklik sürüyorsa yeniden `show()` çağırın.
     * Varsayılan olarak zaman aşımı yoktur.
     */
    show(options?: SaveBarOptions): Promise<SaveBarResult>;
    /** Çubuğu kapatır ve çıkış onayını kaldırır; bekleyen `show` `dismissed` ile çözülür. */
    hide(options?: RequestOptions): Promise<void>;
  };
  billing: {
    /**
     * Tek seferlik ücretin onay ekranını panelde açar; kullanıcı onaylar ve öderse `active`,
     * reddederse `declined`, ekranı kapatırsa son bilinen durum (çoğunlukla `pending`) döner.
     * Ödeme dakikalar sürebileceği için varsayılan olarak zaman aşımı yoktur. Sonucu her zaman
     * sunucunuzda Admin API ile doğrulayın.
     */
    confirm(options: BillingConfirmOptions): Promise<BillingConfirmResult>;
    /**
     * Panelin plan seçme ekranını açar: mağaza sahibi partner panelinde tanımladığınız planlardan birini
     * seçer, ücretliyse öder; ardından panel uygulamanızı yeniden açar. Promise, panel ekrana geçerken
     * çözülür (iframe kapanır). Yeni planı uygulama açılınca Admin API'den (`app-subscriptions`) okuyun.
     */
    selectPlan(options?: RequestOptions): Promise<void>;
  };
  layout: {
    /**
     * Uygulama sayfasını panelin tam genişliğine açar ya da varsayılan dar düzene döndürür (varsayılan kapalı).
     * iframe her yeniden yüklendiğinde sıfırlanır. Eski panellerde ve modalda `unsupported_type`.
     */
    set(options: { fullWidth: boolean } & RequestOptions): Promise<void>;
  };
  nova: {
    /**
     * Paneldeki Nova sohbetini açar ve soruyu giriş kutusuna yazar; göndermez, kullanıcı isterse değiştirip gönderir.
     * Soru en fazla 500 karakter. Eski panellerde, modalda ve Nova'sı kapalı mağazada `unsupported_type`.
     */
    ask(options: { question: string } & RequestOptions): Promise<void>;
  };
  /** Panelin seçicisini açar. Varsayılan olarak zaman aşımı yoktur. */
  pickResource(options: PickOptions): Promise<PickResult>;
  /** Panelin dosya yöneticisini açar, seçilen görselin adresini döner. Varsayılan olarak zaman aşımı yoktur. */
  pickFile(options?: PickFileOptions): Promise<PickFileResult>;
  /** iframe yüksekliğini ayarlar; panel 300–5000 px aralığına sıkıştırır. */
  setHeight(height: number, options?: RequestOptions): Promise<void>;
  /** İçerik boyu değiştikçe yüksekliği bildirir; durdurmak için dönen fonksiyonu çağırın. */
  autoResize(options?: AutoResizeOptions): () => void;
  /** Ham istek; yeni mesaj tipleri için kaçış kapısı. */
  request<T extends RequestType>(type: T, payload: RequestPayloads[T], options?: RequestOptions): Promise<ResponsePayloads[T]>;
  /** Dinleyicileri kaldırır, bekleyen istekleri `destroyed` ile reddeder. */
  destroy(): void;
}

const DEFAULT_TIMEOUT = 10_000;
const SAVE_BAR_ACTIONS: SaveBarAction[] = ['save', 'discard', 'dismissed'];
const CHARGE_STATUSES: readonly ChargeStatus[] = ['pending', 'active', 'declined', 'expired'];
// Token 60 sn yaşar; sunucuya giderken süresi dolmasın diye 15 sn kala yenilenir.
const REFRESH_MARGIN = 15_000;

/** Panelin yayınlandığı alan adları (t-panel `PANEL_DOMAINS`). */
export const PANEL_ORIGIN_PATTERN = /^https:\/\/([a-z0-9-]+\.)*(tsoftpanel\.com|tsoftpanel\.net|paneltsoft\.com)$/;

/** Sayfa bir iframe içinde mi açılmış. */
export function isEmbedded(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

interface Pending {
  resolve: (payload: any) => void;
  reject: (error: AppBridgeError) => void;
  timer?: ReturnType<typeof setTimeout>;
}

function detectPanelOrigin(): string | null {
  const ancestors = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
  if (ancestors && ancestors.length > 0) {
    return ancestors[0];
  }
  try {
    return document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    return null;
  }
}

/** JWT gövdesini imza doğrulamadan okur. */
export function decodeSessionToken(token: string): SessionClaims | null {
  try {
    const binary = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    return claims && typeof claims.exp === 'number' ? claims : null;
  } catch {
    return null;
  }
}

function isFresh(session: SessionToken | null): session is SessionToken {
  return session !== null && session.expiresAt - REFRESH_MARGIN > Date.now();
}

// `exp` sunucu saatidir; bilgisayar saati geriyse süresi dolmuş token geçerli görünür. Bu yüzden ömür sayfanın açılışından da sayılır.
function urlTokenExpiry({ exp, iat }: SessionClaims): number {
  const serverExpiry = exp * 1000;
  return typeof iat === 'number' ? Math.min(serverExpiry, performance.timeOrigin + (exp - iat) * 1000) : serverExpiry;
}

export function createApp(options: AppOptions = {}): App {
  if (!isEmbedded()) {
    throw new AppBridgeError('not_embedded', 'T-Soft App Bridge: uygulama panel iframe\'i içinde açılmamış');
  }

  const detected = options.panelOrigin ? null : detectPanelOrigin();
  if (!options.panelOrigin && !(detected && PANEL_ORIGIN_PATTERN.test(detected))) {
    throw new AppBridgeError('not_embedded', `T-Soft App Bridge: üst pencere bir T-Soft paneli değil (${detected ?? 'bilinmiyor'})`);
  }
  const panelOrigin = (options.panelOrigin ?? detected) as string;

  const defaultTimeout = options.timeout ?? DEFAULT_TIMEOUT;
  const pending = new Map<string, Pending>();
  const params = new URLSearchParams(window.location.search);
  const urlToken = params.get('session');
  let counter = 0;
  let destroyed = false;
  let session: SessionToken | null = null;
  let refreshing: Promise<SessionToken> | null = null;

  if (urlToken) {
    const claims = decodeSessionToken(urlToken);
    if (claims) {
      session = { token: urlToken, claims, expiresAt: urlTokenExpiry(claims), scopes: null };
    }
  }

  function onMessage(event: MessageEvent) {
    if (event.source !== window.parent || event.origin !== panelOrigin) {
      return;
    }
    const data = event.data;
    if (data?.source !== PANEL_SOURCE || data?.version !== BRIDGE_VERSION || typeof data?.id !== 'string') {
      return;
    }
    const entry = pending.get(data.id);
    if (!entry) {
      return;
    }
    pending.delete(data.id);
    clearTimeout(entry.timer);
    if (data.ok === true) {
      entry.resolve(data.payload ?? {});
    } else {
      entry.reject(new AppBridgeError(typeof data.error === 'string' ? data.error : 'internal_error'));
    }
  }

  window.addEventListener('message', onMessage);

  function request<T extends RequestType>(type: T, payload: RequestPayloads[T], requestOptions: RequestOptions = {}, fallbackTimeout = defaultTimeout): Promise<ResponsePayloads[T]> {
    if (destroyed) {
      return Promise.reject(new AppBridgeError('destroyed'));
    }
    const id = `app-${Date.now().toString(36)}-${(counter++).toString(36)}`;
    const timeout = requestOptions.timeout ?? fallbackTimeout;

    return new Promise((resolve, reject) => {
      const entry: Pending = { resolve, reject };
      if (timeout > 0) {
        entry.timer = setTimeout(() => {
          pending.delete(id);
          reject(new AppBridgeError('timeout'));
        }, timeout);
      }
      pending.set(id, entry);
      window.parent.postMessage({ source: APP_SOURCE, version: BRIDGE_VERSION, id, type, payload }, panelOrigin!);
    });
  }

  let reachable: Promise<void> | null = null;

  function ensureReachable(): Promise<void> {
    reachable ??= request('bridge.ping', {}, {}, defaultTimeout > 0 ? defaultTimeout : DEFAULT_TIMEOUT).then(
      () => undefined,
      (error: AppBridgeError) => {
        if (error.code === 'unsupported_type') return;
        reachable = null;
        if (error.code !== 'timeout') throw error;
        throw new AppBridgeError(
          'panel_unreachable',
          `T-Soft App Bridge: panel yanıt vermiyor. Panelin origin'i ${panelOrigin}; uygulamanın açıldığı adres (${window.location.origin ?? 'bilinmiyor'}) partner panelindeki uygulama adresiyle aynı origin'de olmalı.`,
        );
      },
    );
    return reachable;
  }

  async function awaitUser<T extends RequestType>(type: T, payload: RequestPayloads[T], requestOptions: RequestOptions = {}): Promise<ResponsePayloads[T]> {
    if (!(requestOptions.timeout && requestOptions.timeout > 0)) {
      await ensureReachable();
    }
    return request(type, payload, requestOptions, 0);
  }

  async function getSession(sessionOptions: { forceRefresh?: boolean } & RequestOptions = {}): Promise<SessionToken> {
    if (!sessionOptions.forceRefresh && isFresh(session)) {
      return session;
    }
    refreshing ??= request('session-token.get', {}, sessionOptions)
      .then((response): SessionToken => {
        // expires_in görece olduğu için istemci saatindeki kaymadan etkilenmez.
        session = {
          token: response.token,
          claims: decodeSessionToken(response.token),
          expiresAt: Date.now() + response.expires_in * 1000,
          scopes: Array.isArray(response.scopes) ? response.scopes : [],
        };
        return session;
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  async function empty<T extends RequestType>(type: T, payload: RequestPayloads[T], requestOptions?: RequestOptions): Promise<void> {
    await request(type, payload, requestOptions);
  }

  return {
    panelOrigin,
    get claims() {
      return session?.claims ?? null;
    },
    installCode: params.get('code'),

    getSession,

    async getSessionToken(sessionOptions) {
      return (await getSession(sessionOptions)).token;
    },

    toast(message, { variant, ...rest } = {}) {
      return empty('toast.show', variant ? { message, variant } : { message }, rest);
    },

    async confirm(input) {
      const { message, title, confirmText, ...rest } = typeof input === 'string' ? { message: input } : input;
      const response = await awaitUser('confirm.open', { message, title, confirmText }, rest);
      return response.confirmed === true;
    },

    navigate: {
      app(path, requestOptions) {
        return empty('navigate.app', { path }, requestOptions);
      },
      panel(resource: PanelListResource | PanelDetailResource, idOrOptions?: string | number | RequestOptions, maybeOptions?: RequestOptions) {
        if (typeof idOrOptions === 'string' || typeof idOrOptions === 'number') {
          return empty('navigate.panel', { resource, id: String(idOrOptions) }, maybeOptions);
        }
        return empty('navigate.panel', { resource }, idOrOptions);
      },
    },

    nav: {
      set(items, requestOptions) {
        return empty('nav.set', { items: items.map(({ label, path }) => ({ label, path })) }, requestOptions);
      },
    },

    modal: {
      close({ refresh, ...requestOptions } = {}) {
        return empty('modal.close', { refresh: refresh === true }, requestOptions);
      },
    },

    saveBar: {
      async show({ message, ...rest } = {}) {
        const response = await awaitUser('save-bar.show', message === undefined ? {} : { message: String(message) }, rest);
        return { action: SAVE_BAR_ACTIONS.includes(response.action) ? response.action : 'dismissed' };
      },
      hide(requestOptions) {
        return empty('save-bar.hide', {}, requestOptions);
      },
    },
    billing: {
      async confirm({ id, ...rest }) {
        const response = await awaitUser('billing.confirm', { id: String(id) }, rest);
        // Tanınmayan durum, ödenmiş sayılmasın diye `pending` kabul edilir.
        return { status: CHARGE_STATUSES.includes(response.status) ? response.status : 'pending' };
      },
      selectPlan(requestOptions = {}) {
        return empty('billing.selectPlan', {}, requestOptions);
      },
    },

    nova: {
      ask({ question, ...rest }) {
        return empty('nova.ask', { question }, rest);
      },
    },

    layout: {
      set({ fullWidth, ...requestOptions }) {
        return empty('layout.set', { fullWidth: fullWidth === true }, requestOptions);
      },
    },

    async pickResource({ type, multiple, ...rest }) {
      const response = await awaitUser('resource.pick', { type, multiple: multiple === true }, rest);
      return { ids: Array.isArray(response.ids) ? response.ids : [], cancelled: response.cancelled === true };
    },

    async pickFile({ accept, ...rest } = {}) {
      const response = await awaitUser('files.pick', accept ? { accept: [...accept] } : {}, rest);
      const url = typeof response.url === 'string' && response.url !== '' ? response.url : null;
      return {
        url,
        previewUrl: url && typeof response.previewUrl === 'string' ? response.previewUrl : null,
        cancelled: response.cancelled === true || url === null,
      };
    },

    setHeight(height, requestOptions) {
      return empty('size.set', { height: Math.ceil(height) }, requestOptions);
    },

    autoResize({ target } = {}) {
      const element = target ?? document.body;
      let last = 0;
      let frame = 0;
      const measure = () => {
        frame = 0;
        const style = getComputedStyle(element);
        const height = Math.ceil(element.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom));
        if (height !== last) {
          last = height;
          request('size.set', { height }).catch(() => {});
        }
      };
      const observer = new ResizeObserver(() => {
        if (!frame) frame = requestAnimationFrame(measure);
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        if (frame) cancelAnimationFrame(frame);
      };
    },

    request,

    destroy() {
      destroyed = true;
      window.removeEventListener('message', onMessage);
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new AppBridgeError('destroyed'));
      }
      pending.clear();
    },
  };
}
