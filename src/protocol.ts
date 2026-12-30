// Panel ↔ uygulama köprüsünün (App Bridge) mesaj sözleşmesi.
// Panel tarafındaki tek doğru kaynak: t-panel `pages/apps/open/[prefix].vue`.

export const BRIDGE_VERSION = 1;
export const APP_SOURCE = 'tsoft-app';
export const PANEL_SOURCE = 'tsoft-panel';

/** Uygulamadan panele giden istek zarfı. */
export interface BridgeRequest<T extends RequestType = RequestType> {
  source: typeof APP_SOURCE;
  version: typeof BRIDGE_VERSION;
  /** İsteğe özgü kimlik; panel en fazla 64 karakterini kullanır. */
  id: string;
  type: T;
  payload: RequestPayloads[T];
}

/** Panelden uygulamaya dönen yanıt zarfı. */
export type BridgeResponse =
  | { source: typeof PANEL_SOURCE; version: typeof BRIDGE_VERSION; id: string; ok: true; payload: unknown }
  | { source: typeof PANEL_SOURCE; version: typeof BRIDGE_VERSION; id: string; ok: false; error: BridgeErrorCode };

export type ToastVariant = 'success' | 'error';

/** Kimlik istemeyen panel sayfaları. */
export type PanelListResource = 'orders' | 'products' | 'apps' | 'marketing_report';
/** Kimlikle açılan panel sayfaları; kimlik `^[A-Za-z0-9_-]{1,64}$` olmalı. */
export type PanelDetailResource = 'order' | 'product' | 'ad_platform';
export type PanelResource = PanelListResource | PanelDetailResource;

/**
 * Seçici türü ve istediği kapsam: `product` ve `category` → `read_products`.
 * `category` eski panellerde `unsupported_resource` döner.
 */
export type PickableResource = 'product' | 'category';

/**
 * Panelin dosya yöneticisinden seçilebilen görsel uzantıları. Uygulama dosya alanına erişmez;
 * yalnız kullanıcının seçtiği dosyanın adresi döner. Eski panellerde `unsupported_type`.
 */
export type PickableFileExtension = 'png' | 'jpg' | 'jpeg' | 'webp' | 'svg' | 'gif';

/**
 * Kaydetme çubuğundaki düğme: `save` (Kaydet), `discard` (Vazgeç). `dismissed`: çubuk kullanıcı düğmeye basmadan
 * kapandı (uygulama `hide` çağırdı, yeni `show` geldi ya da kullanıcı sayfadan çıkmayı onayladı).
 */
export type SaveBarAction = 'save' | 'discard' | 'dismissed';

/** Tek seferlik ücretin durumu. */
export type ChargeStatus = 'pending' | 'active' | 'declined' | 'expired';

/**
 * Panelin sol menüsünde uygulamanın adı altında görünen bağlantı. `path` uygulamanın
 * kendi adresi altında `/` ile başlayan yol olmalı (`/orders?status=1` gibi); etiket
 * en fazla 40 karakter. Liste en fazla 8 öğe; boş liste menüyü kaldırır.
 */
export interface NavItem {
  label: string;
  path: string;
}

export interface RequestPayloads {
  'session-token.get': Record<string, never>;
  'toast.show': { message: string; variant?: ToastVariant };
  'confirm.open': { message: string; title?: string; confirmText?: string };
  'navigate.app': { path: string };
  'navigate.panel': { resource: PanelResource; id?: string };
  'resource.pick': { type: PickableResource; multiple?: boolean };
  'files.pick': { accept?: PickableFileExtension[] };
  'size.set': { height: number };
  'layout.set': { fullWidth: boolean };
  'nova.ask': { question: string };
  'nav.set': { items: NavItem[] };
  'modal.close': { refresh?: boolean };
  'billing.confirm': { id: string };
  'billing.selectPlan': Record<string, never>;
  'save-bar.show': { message?: string };
  'save-bar.hide': Record<string, never>;
  'bridge.ping': Record<string, never>;
}

export interface ResponsePayloads {
  'session-token.get': { token: string; expires_in: number; scopes: string[] };
  'toast.show': Record<string, never>;
  'confirm.open': { confirmed: boolean };
  'navigate.app': Record<string, never>;
  'navigate.panel': Record<string, never>;
  'resource.pick': { ids: Array<string | number>; cancelled?: boolean };
  'files.pick': { url: string | null; previewUrl?: string | null; cancelled?: boolean };
  'size.set': Record<string, never>;
  'layout.set': Record<string, never>;
  'nova.ask': Record<string, never>;
  'nav.set': Record<string, never>;
  'modal.close': Record<string, never>;
  'billing.confirm': { status: ChargeStatus };
  'billing.selectPlan': Record<string, never>;
  'save-bar.show': { action: SaveBarAction };
  'save-bar.hide': Record<string, never>;
  'bridge.ping': Record<string, never>;
}

export type RequestType = keyof RequestPayloads;

/**
 * Panelin döndürdüğü hata kodları ile istemcinin kendi ürettikleri.
 * Bilinmeyen kodlar da string olarak geçer.
 */
export type BridgeErrorCode =
  // panel
  | 'invalid_payload'
  | 'invalid_path'
  | 'invalid_route'
  | 'missing_scope'
  | 'unsupported_resource'
  | 'unsupported_type'
  | 'charge_not_found'
  | 'internal_error'
  // istemci
  | 'timeout'
  | 'panel_unreachable'
  | 'not_embedded'
  | 'destroyed'
  | (string & {});
