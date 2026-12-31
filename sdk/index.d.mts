// SPDX-License-Identifier: MIT
export type Money = number;
export type Environment = 'sandbox' | 'live';
export type Grant = 'billing:read' | 'billing:prepare' | 'billing:files';
export interface Binding {
  organizationId: string;
  connectionId: string;
  branchId: string;
  environment: Environment;
}
export interface BillingContext extends Binding {
  applicationId: string;
  grants: Grant[];
  currencies: 'CZK'[];
  maxLines: number;
  capabilities: string[];
}
export interface BillingLine {
  lineId: string;
  description: string;
  quantity: number;
  unit: 'ks' | 'hod' | 'služba';
  unitGrossMinor: Money;
}
interface Order extends Binding {
  externalOrderId: string;
  revision: number;
  currency: 'CZK';
  agreedGrossMinor: Money;
}
export interface Prepare extends Order {
  serviceDate: string;
  requestedDueDate: string;
  customer: { name: string; address: string; ico?: string; dic?: string };
  lines: BillingLine[];
}
export interface BillingDocument {
  documentId: string;
  kind: 'invoice' | 'payment_receipt' | 'service_confirmation' | 'cash_receipt' | 'advance_request' | 'advance_tax_document' | 'correction';
  number: string;
  state: 'issued' | 'cancelled' | 'corrected';
  amountMinor: Money;
  effect: 'charge' | 'credit' | 'evidence';
  issuedAt: string;
  paymentId?: string;
  relatedDocumentId?: string;
  fileAvailable: boolean;
}
export interface BillingPayment {
  paymentId: string;
  method: 'cash' | 'card' | 'bank' | 'other';
  amountMinor: Money;
  refundedMinor: Money;
  state: 'confirmed' | 'partially_refunded' | 'refunded' | 'reversed';
  confirmedAt: string;
}
export interface BillingRequest extends Order {
  requestId: string;
  version: number;
  reviewPath?: string;
  documentState: 'draft' | 'issued' | 'cancelled' | 'deleted' | 'conflict' | 'superseded';
  paymentState: 'unpaid' | 'partial' | 'paid' | 'overpaid' | 'partially_refunded' | 'refunded' | 'reversed' | 'unverified';
  reconciliation: 'matched' | 'review_required' | 'unavailable';
  invoicedMinor: Money;
  appliedMinor: Money;
  outstandingMinor: Money;
  creditMinor: Money;
  documents: BillingDocument[];
  payments: BillingPayment[];
  updatedAt: string;
}
export interface BillingEvent extends Binding {
  eventId: string;
  eventType: 'billing.draft_created' | 'billing.draft_deleted' | 'billing.invoice_issued' |
    'billing.payment_recorded' | 'billing.payment_reversed' | 'billing.payment_refunded' | 'billing.receipt_issued' |
    'billing.document_corrected' | 'billing.document_cancelled' | 'billing.conflict' | 'billing.updated';
  requestId: string;
  version: number;
  sequence: number;
  occurredAt: string;
}
export interface Changes {
  events: BillingEvent[];
  hasMore: boolean;
  nextCursor: string;
}
export class KerfineHttpError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly traceId?: string;
  readonly code?: string;
  readonly field?: string;
}
export function verifyBillingWebhook(input: {
  headers: HeadersInit;
  rawBody: ArrayBuffer | Uint8Array;
  secret: string;
  binding: Binding;
}): Promise<BillingEvent>;
export interface WorkBrief {
  format: 'kerfine.work.v1';
  client: string;
  description: string;
  currency: 'CZK' | 'EUR';
  minutes: number;
  hourlyMinor: Money;
  amountMinor: Money;
}
export function parseWorkBrief(value: unknown): WorkBrief;
export function toMinor(value: number | string): Money;
export function splitMinor(total: Money, weights: number[]): Money[];
export function timeMinor(minutes: number, hourlyMinor: Money): Money;

type Page = { limit?: number; offset?: number };
type LegacyList = { data: Record<string,unknown>[]; nextOffset: number | null };
type Entity = 'clients' | 'invoices' | 'documents';
interface CursorOptions { cursor?: string; limit?: number }
export interface KerfineClient {
  sync(options?: CursorOptions & { entity?: Entity }): Promise<{
    entity: Entity; throughSequence: number; hasMore: boolean; nextCursor: string;
    events: { id: string; sequence: number; operation: 'delete' | 'upsert'; at: string; data: Record<string,unknown> | null }[];
  }>;
  clients(options?: Page): Promise<LegacyList>;
  invoices(options?: Page): Promise<LegacyList>;
  documents(options?: Page): Promise<LegacyList>;
  prepareDraft(draft: object, requestId: string): Promise<{
    id: string; status: string; invoiceId: string | null; reused: boolean; reviewPath: string | null;
  }>;
  getBillingContext(): Promise<BillingContext>;
  prepareBillingRequest(order: Prepare, idempotencyKey: string): Promise<BillingRequest>;
  lookupBillingRequest(externalOrderId: string, revision: number): Promise<BillingRequest>;
  getBillingRequest(requestId: string): Promise<BillingRequest>;
  listBillingChanges(options?: CursorOptions): Promise<Changes>;
  downloadBillingDocument(requestId: string, documentId: string): Promise<Uint8Array>;
}
export function createKerfineClient(options: {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  binding?: Binding & { applicationId?: string };
}): Readonly<KerfineClient>;
export interface PendingAuthorization {
  origin:string; clientId:string; redirectUri:string; scope:string; state:string; verifier:string; expiresAt:number;
}
export function beginBillingAuthorization(options: {
  baseUrl:string; clientId:string; redirectUri:string; grants:Grant[];
}): Promise<{authorizationUrl:string; pending:PendingAuthorization}>;
export function completeBillingAuthorization(options: {
  pending:PendingAuthorization; callbackUrl:string; clientSecret:string;
  fetchImpl?:(url:string, init:RequestInit)=>Promise<Response>;
}): Promise<Binding & {
  access_token:string; token_type:'Bearer'; expires_in:number; scope:string; applicationId:string; environment:'sandbox';
}>;
