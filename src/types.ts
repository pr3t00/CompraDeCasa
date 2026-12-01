import { Timestamp } from 'firebase/firestore';

export type UnitType = 'un' | 'kg' | 'pct' | 'L';
export type PurchaseType = 'Compra Grande' | 'Carnes' | 'Verduras' | 'Extra';
export type PurchaseStatus = 'open' | 'closed_pending_prices' | 'completed';
export type NavTab = 'lista' | 'historico' | 'relatorios' | 'catalogo';

export const UNITS: { value: UnitType; label: string }[] = [
  { value: 'un', label: 'Unidade (un)' },
  { value: 'kg', label: 'Quilo (kg)' },
  { value: 'pct', label: 'Pacote (pct)' },
  { value: 'L', label: 'Litro (L)' },
];

export const PURCHASE_TYPES: PurchaseType[] = [
  'Compra Grande',
  'Carnes',
  'Verduras',
  'Extra',
];

export const GEMINI_RECEIPT_PROMPT =
  'Extraia todos os itens desta nota fiscal no formato exato de uma linha por produto, separados por barra vertical (|), sem cabeçalho e sem texto extra: DESCRICAO_DO_PRODUTO | QUANTIDADE | PRECO_UNITARIO | PRECO_TOTAL | DESCONTO. Se houver "desconto sobre o item", informe o valor positivo na coluna DESCONTO (caso contrário informe 0). Use ponto para decimais (ex: 1.350 ou 19.90).';

export const SEED_SECTORS: { name: string; icon: string; order_index: number }[] = [
  { name: 'Cozinha', icon: 'utensils', order_index: 0 },
  { name: 'Geladeira', icon: 'refrigerator', order_index: 1 },
  { name: 'Banheiro', icon: 'bath', order_index: 2 },
  { name: 'Lavanderia', icon: 'shirt', order_index: 3 },
];

export const FIELD_LIMITS = {
  DISPLAY_NAME_MAX: 80,
  WORKSPACE_NAME_MAX: 80,
  SECTOR_NAME_MAX: 60,
  SECTOR_ICON_MAX: 40,
  PRODUCT_NAME_MAX: 100,
  RECEIPT_TEXT_MAX: 180,
  STORE_NAME_MAX: 80,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  workspace_id: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Workspace {
  id: string;
  name: string;
  invite_code: string;
  owner_uid: string;
  member_uids: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WorkspaceMember {
  id: string;
  uid: string;
  displayName: string;
  role: 'owner' | 'partner';
  joinedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Sector {
  id: string;
  workspace_id: string;
  name: string;
  icon: string;
  order_index: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BaseProduct {
  id: string;
  workspace_id: string;
  name: string;
  normalized_name: string;
  sector_id: string;
  default_unit: UnitType;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProductAlias {
  id: string;
  workspace_id: string;
  receipt_text: string;
  normalized_text: string;
  base_product_id: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Purchase {
  id: string;
  workspace_id: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  store_name: string;
  purchase_type: PurchaseType;
  status: PurchaseStatus;
  total_paid: number;
  total_discount?: number;
  items_total: number;
  items_count: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PurchaseItem {
  id: string;
  workspace_id: string;
  purchase_id: string;
  base_product_id: string;
  receipt_description: string;
  is_checked: boolean;
  quantity: number;
  unit_price: number;
  discount?: number;
  total_price: number;
  purchase_status: PurchaseStatus;
  date: string;
  month: string;
  store_name: string;
  purchase_type: PurchaseType;
  sector_id: string;
  sector_name: string;
  product_name: string;
  default_unit: UnitType;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ParsedReceiptLine {
  lineNumber: number;
  raw: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalPrice: number;
}

export interface ParseReceiptResult {
  items: ParsedReceiptLine[];
  errors: { lineNumber: number; raw: string; reason: string }[];
}

export interface ReconciliationRow {
  rowId: string;
  receiptDescription: string;
  normalizedReceiptText: string;
  quantity: number;
  unitPrice: number; // gross unit price shown on receipt
  discount: number; // positive discount amount in R$
  totalPrice: number; // final net total paid for this item (after discount)
  baseProductId: string | null;
  matchedByAlias: boolean;
  isIgnored: boolean;
  existingPurchaseItemId?: string | null;
}
