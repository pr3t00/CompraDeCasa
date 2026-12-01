import {
  arrayUnion,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BaseProduct,
  FIELD_LIMITS,
  ProductAlias,
  Purchase,
  PurchaseItem,
  PurchaseType,
  ReconciliationRow,
  Sector,
  SEED_SECTORS,
  UnitType,
  UserProfile,
} from '../types';
import {
  generateId,
  generateInviteCode,
  getTodayISO,
  normalizeProductName,
  normalizeReceiptText,
  round2,
  round3,
} from './format';

function sanitizeStr(val: string, maxLen: number): string {
  return val.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

/**
 * Helper to commit arbitrary numbers of write operations in safe <= 450 chunks
 * (Firestore limit is 500 ops per WriteBatch).
 */
async function commitChunked(
  ops: Array<(batch: WriteBatch) => void>,
  operationType: OperationType,
  path: string
): Promise<void> {
  const CHUNK_SIZE = 450;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + CHUNK_SIZE);
      slice.forEach((fn) => fn(batch));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, operationType, path);
  }
}

export async function ensureUserProfile(
  uid: string,
  displayName: string,
  email: string
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const cleanName = sanitizeStr(displayName || email.split('@')[0] || 'Usuário', FIELD_LIMITS.DISPLAY_NAME_MAX);
    const cleanEmail = email.trim().slice(0, 160);
    const payload = {
      uid,
      displayName: cleanName,
      email: cleanEmail,
      workspace_id: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      uid,
      displayName: cleanName,
      email: cleanEmail,
      workspace_id: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserDisplayName(
  uid: string,
  workspaceId: string,
  newDisplayName: string
): Promise<void> {
  const cleanName = sanitizeStr(newDisplayName, FIELD_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) throw new Error('Informe um nome válido.');
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    if (workspaceId) {
      batch.update(doc(db, 'workspaces', workspaceId, 'members', uid), {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createWorkspaceWithSeeds(
  uid: string,
  displayName: string,
  email: string,
  workspaceName: string
): Promise<{ workspaceId: string; inviteCode: string }> {
  const cleanWsName = sanitizeStr(workspaceName || 'Nossa Casa', FIELD_LIMITS.WORKSPACE_NAME_MAX);
  const cleanUserName = sanitizeStr(displayName || email.split('@')[0] || 'Usuário', FIELD_LIMITS.DISPLAY_NAME_MAX);
  const cleanEmail = email.trim().slice(0, 160);
  const workspaceId = generateId('ws');

  // Generate unique invite code (retry up to 5 times in rare collision)
  let inviteCode = generateInviteCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const codeSnap = await getDoc(doc(db, 'invite_codes', inviteCode));
      if (!codeSnap.exists()) break;
      inviteCode = generateInviteCode();
    } catch {
      break;
    }
  }

  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);

  const path = `workspaces/${workspaceId}`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.set(doc(db, 'workspaces', workspaceId), {
      name: cleanWsName,
      invite_code: inviteCode,
      owner_uid: uid,
      member_uids: [uid],
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'invite_codes', inviteCode), {
      code: inviteCode,
      workspace_id: workspaceId,
      workspace_name: cleanWsName,
      owner_uid: uid,
      member_count: 1,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'workspaces', workspaceId, 'members', uid), {
      uid,
      displayName: cleanUserName,
      role: 'owner',
      joinedAt: now,
      updatedAt: now,
    });

    if (userSnap.exists()) {
      batch.update(userRef, {
        displayName: cleanUserName,
        workspace_id: workspaceId,
        updatedAt: now,
      });
    } else {
      batch.set(userRef, {
        uid,
        displayName: cleanUserName,
        email: cleanEmail,
        workspace_id: workspaceId,
        createdAt: now,
        updatedAt: now,
      });
    }

    SEED_SECTORS.forEach((sec) => {
      const sectorId = generateId('sec');
      batch.set(doc(db, 'workspaces', workspaceId, 'sectors', sectorId), {
        workspace_id: workspaceId,
        name: sec.name,
        icon: sec.icon,
        order_index: sec.order_index,
        createdAt: now,
        updatedAt: now,
      });
    });

    await batch.commit();
    return { workspaceId, inviteCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinWorkspaceByCode(
  uid: string,
  displayName: string,
  email: string,
  rawCode: string
): Promise<{ workspaceId: string; workspaceName: string }> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) {
    throw new Error('O código de convite deve ter exatamente 8 caracteres (letras e números).');
  }

  const codeRef = doc(db, 'invite_codes', code);
  let codeSnap;
  try {
    codeSnap = await getDoc(codeRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `invite_codes/${code}`);
  }

  if (!codeSnap.exists()) {
    throw new Error('Código de convite não encontrado. Confira as 8 letras/números com seu parceiro.');
  }

  const inviteData = codeSnap.data() as {
    workspace_id: string;
    workspace_name: string;
    owner_uid: string;
    member_count: number;
  };

  if (inviteData.owner_uid === uid) {
    throw new Error('Você já é o criador deste espaço.');
  }

  if (inviteData.member_count >= 2) {
    throw new Error('Este espaço já atingiu o limite máximo de 2 membros.');
  }

  const cleanUserName = sanitizeStr(displayName || email.split('@')[0] || 'Usuário', FIELD_LIMITS.DISPLAY_NAME_MAX);
  const cleanEmail = email.trim().slice(0, 160);
  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);

  const wsPath = `workspaces/${inviteData.workspace_id}`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.update(doc(db, 'workspaces', inviteData.workspace_id), {
      member_uids: arrayUnion(uid),
      updatedAt: now,
    });

    batch.update(codeRef, {
      member_count: 2,
      updatedAt: now,
    });

    batch.set(doc(db, 'workspaces', inviteData.workspace_id, 'members', uid), {
      uid,
      displayName: cleanUserName,
      role: 'partner',
      joinedAt: now,
      updatedAt: now,
    });

    if (userSnap.exists()) {
      batch.update(userRef, {
        displayName: cleanUserName,
        workspace_id: inviteData.workspace_id,
        updatedAt: now,
      });
    } else {
      batch.set(userRef, {
        uid,
        displayName: cleanUserName,
        email: cleanEmail,
        workspace_id: inviteData.workspace_id,
        createdAt: now,
        updatedAt: now,
      });
    }

    await batch.commit();
    return {
      workspaceId: inviteData.workspace_id,
      workspaceName: inviteData.workspace_name,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, wsPath);
  }
}

export async function renameWorkspace(
  workspaceId: string,
  inviteCode: string,
  newName: string
): Promise<void> {
  const cleanName = sanitizeStr(newName, FIELD_LIMITS.WORKSPACE_NAME_MAX);
  if (!cleanName) throw new Error('O nome do espaço não pode ficar vazio.');
  const path = `workspaces/${workspaceId}`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();
    batch.update(doc(db, 'workspaces', workspaceId), {
      name: cleanName,
      updatedAt: now,
    });
    batch.update(doc(db, 'invite_codes', inviteCode), {
      workspace_name: cleanName,
      updatedAt: now,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ==========================================
// SECTORS
// ==========================================
export async function createSector(
  workspaceId: string,
  name: string,
  icon: string,
  orderIndex: number
): Promise<string> {
  const cleanName = sanitizeStr(name, FIELD_LIMITS.SECTOR_NAME_MAX);
  if (!cleanName) throw new Error('Informe o nome do setor.');
  const sectorId = generateId('sec');
  const path = `workspaces/${workspaceId}/sectors/${sectorId}`;
  try {
    const now = serverTimestamp();
    await setDoc(doc(db, 'workspaces', workspaceId, 'sectors', sectorId), {
      workspace_id: workspaceId,
      name: cleanName,
      icon: icon.slice(0, FIELD_LIMITS.SECTOR_ICON_MAX) || 'package',
      order_index: Math.max(0, Math.min(1000, orderIndex)),
      createdAt: now,
      updatedAt: now,
    });
    return sectorId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSectorWithPropagation(
  workspaceId: string,
  sectorId: string,
  updates: { name: string; icon: string; order_index: number },
  allPurchaseItems: PurchaseItem[]
): Promise<void> {
  const cleanName = sanitizeStr(updates.name, FIELD_LIMITS.SECTOR_NAME_MAX);
  if (!cleanName) throw new Error('Informe o nome do setor.');
  const path = `workspaces/${workspaceId}/sectors/${sectorId}`;
  const ops: Array<(b: WriteBatch) => void> = [];

  ops.push((b) =>
    b.update(doc(db, 'workspaces', workspaceId, 'sectors', sectorId), {
      name: cleanName,
      icon: updates.icon.slice(0, FIELD_LIMITS.SECTOR_ICON_MAX) || 'package',
      order_index: Math.max(0, Math.min(1000, updates.order_index)),
      updatedAt: serverTimestamp(),
    })
  );

  // Propagate denormalized sector_name to all purchase_items linked to this sector
  allPurchaseItems
    .filter((it) => it.sector_id === sectorId && it.sector_name !== cleanName)
    .forEach((it) => {
      ops.push((b) =>
        b.update(doc(db, 'workspaces', workspaceId, 'purchase_items', it.id), {
          sector_id: it.sector_id,
          sector_name: cleanName,
          product_name: it.product_name,
          default_unit: it.default_unit,
          updatedAt: serverTimestamp(),
        })
      );
    });

  await commitChunked(ops, OperationType.UPDATE, path);
}

export async function reorderSectors(
  workspaceId: string,
  orderedSectors: Sector[]
): Promise<void> {
  const path = `workspaces/${workspaceId}/sectors`;
  const ops: Array<(b: WriteBatch) => void> = orderedSectors.map((sec, idx) => (b) =>
    b.update(doc(db, 'workspaces', workspaceId, 'sectors', sec.id), {
      order_index: idx,
      updatedAt: serverTimestamp(),
    })
  );
  await commitChunked(ops, OperationType.UPDATE, path);
}

export async function deleteSector(
  workspaceId: string,
  sectorId: string,
  linkedProductsCount: number
): Promise<void> {
  if (linkedProductsCount > 0) {
    throw new Error(
      `Não é possível excluir este setor pois existem ${linkedProductsCount} produto(s) vinculado(s) a ele.`
    );
  }
  const path = `workspaces/${workspaceId}/sectors/${sectorId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'workspaces', workspaceId, 'sectors', sectorId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// BASE PRODUCTS
// ==========================================
export async function createBaseProduct(
  workspaceId: string,
  data: { name: string; sector_id: string; default_unit: UnitType },
  existingProducts: BaseProduct[]
): Promise<BaseProduct> {
  const cleanName = sanitizeStr(data.name, FIELD_LIMITS.PRODUCT_NAME_MAX);
  const normalized = normalizeProductName(cleanName);
  if (!cleanName) throw new Error('Informe o nome do produto.');

  const dup = existingProducts.find((p) => p.normalized_name === normalized);
  if (dup) {
    throw new Error(`Já existe um produto cadastrado com o nome "${dup.name}".`);
  }

  const productId = generateId('prd');
  const path = `workspaces/${workspaceId}/base_products/${productId}`;
  try {
    const now = serverTimestamp();
    await setDoc(doc(db, 'workspaces', workspaceId, 'base_products', productId), {
      workspace_id: workspaceId,
      name: cleanName,
      normalized_name: normalized,
      sector_id: data.sector_id,
      default_unit: data.default_unit,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id: productId,
      workspace_id: workspaceId,
      name: cleanName,
      normalized_name: normalized,
      sector_id: data.sector_id,
      default_unit: data.default_unit,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBaseProductWithPropagation(
  workspaceId: string,
  productId: string,
  data: { name: string; sector_id: string; default_unit: UnitType },
  existingProducts: BaseProduct[],
  sectorsById: Record<string, Sector>,
  allPurchaseItems: PurchaseItem[]
): Promise<void> {
  const cleanName = sanitizeStr(data.name, FIELD_LIMITS.PRODUCT_NAME_MAX);
  const normalized = normalizeProductName(cleanName);
  if (!cleanName) throw new Error('Informe o nome do produto.');

  const dup = existingProducts.find((p) => p.id !== productId && p.normalized_name === normalized);
  if (dup) {
    throw new Error(`Já existe outro produto chamado "${dup.name}".`);
  }

  const targetSector = sectorsById[data.sector_id];
  if (!targetSector) throw new Error('Setor inválido.');

  const path = `workspaces/${workspaceId}/base_products/${productId}`;
  const ops: Array<(b: WriteBatch) => void> = [];

  ops.push((b) =>
    b.update(doc(db, 'workspaces', workspaceId, 'base_products', productId), {
      name: cleanName,
      normalized_name: normalized,
      sector_id: data.sector_id,
      default_unit: data.default_unit,
      updatedAt: serverTimestamp(),
    })
  );

  // Propagate denormalized fields to all purchase_items referencing this product
  allPurchaseItems
    .filter(
      (it) =>
        it.base_product_id === productId &&
        (it.product_name !== cleanName ||
          it.sector_id !== data.sector_id ||
          it.sector_name !== targetSector.name ||
          it.default_unit !== data.default_unit)
    )
    .forEach((it) => {
      ops.push((b) =>
        b.update(doc(db, 'workspaces', workspaceId, 'purchase_items', it.id), {
          sector_id: data.sector_id,
          sector_name: targetSector.name,
          product_name: cleanName,
          default_unit: data.default_unit,
          updatedAt: serverTimestamp(),
        })
      );
    });

  await commitChunked(ops, OperationType.UPDATE, path);
}

export async function deleteBaseProduct(
  workspaceId: string,
  productId: string,
  linkedAliases: ProductAlias[],
  linkedItemsCount: number
): Promise<void> {
  if (linkedItemsCount > 0) {
    throw new Error(
      `Este produto já aparece em ${linkedItemsCount} registro(s) de compras. Renomeie ou edite o setor em vez de excluir para preservar o histórico.`
    );
  }
  const path = `workspaces/${workspaceId}/base_products/${productId}`;
  const ops: Array<(b: WriteBatch) => void> = [];
  linkedAliases.forEach((al) => {
    ops.push((b) => b.delete(doc(db, 'workspaces', workspaceId, 'product_aliases', al.id)));
  });
  ops.push((b) => b.delete(doc(db, 'workspaces', workspaceId, 'base_products', productId)));
  await commitChunked(ops, OperationType.DELETE, path);
}

// ==========================================
// PRODUCT ALIASES
// ==========================================
export async function updateProductAlias(
  workspaceId: string,
  aliasId: string,
  baseProductId: string
): Promise<void> {
  const path = `workspaces/${workspaceId}/product_aliases/${aliasId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'product_aliases', aliasId), {
      base_product_id: baseProductId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProductAlias(workspaceId: string, aliasId: string): Promise<void> {
  const path = `workspaces/${workspaceId}/product_aliases/${aliasId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'workspaces', workspaceId, 'product_aliases', aliasId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// PURCHASES & SHOPPING LIST (FLUXO A)
// ==========================================
export async function createOpenPurchaseList(
  workspaceId: string,
  purchaseType: PurchaseType,
  storeName = ''
): Promise<string> {
  const purchaseId = generateId('pur');
  const today = getTodayISO();
  const path = `workspaces/${workspaceId}/purchases/${purchaseId}`;
  try {
    const now = serverTimestamp();
    await setDoc(doc(db, 'workspaces', workspaceId, 'purchases', purchaseId), {
      workspace_id: workspaceId,
      date: today,
      month: today.slice(0, 7),
      store_name: sanitizeStr(storeName, FIELD_LIMITS.STORE_NAME_MAX),
      purchase_type: purchaseType,
      status: 'open',
      total_paid: 0,
      items_total: 0,
      items_count: 0,
      createdAt: now,
      updatedAt: now,
    });
    return purchaseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addItemToOpenList(
  workspaceId: string,
  purchase: Purchase,
  product: BaseProduct,
  sector: Sector,
  quantity = 1,
  currentCount: number
): Promise<string> {
  const itemId = generateId('itm');
  const path = `workspaces/${workspaceId}/purchase_items/${itemId}`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.set(doc(db, 'workspaces', workspaceId, 'purchase_items', itemId), {
      workspace_id: workspaceId,
      purchase_id: purchase.id,
      base_product_id: product.id,
      receipt_description: '',
      is_checked: false,
      quantity: round3(Math.max(0.001, quantity)),
      unit_price: 0,
      total_price: 0,
      purchase_status: 'open',
      date: purchase.date,
      month: purchase.month,
      store_name: purchase.store_name,
      purchase_type: purchase.purchase_type,
      sector_id: sector.id,
      sector_name: sector.name,
      product_name: product.name,
      default_unit: product.default_unit,
      createdAt: now,
      updatedAt: now,
    });

    batch.update(doc(db, 'workspaces', workspaceId, 'purchases', purchase.id), {
      items_count: currentCount + 1,
      updatedAt: now,
    });

    await batch.commit();
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function togglePurchaseItemChecked(
  workspaceId: string,
  itemId: string,
  isChecked: boolean
): Promise<void> {
  const path = `workspaces/${workspaceId}/purchase_items/${itemId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'purchase_items', itemId), {
      is_checked: isChecked,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOpenListItemQuantity(
  workspaceId: string,
  itemId: string,
  quantity: number
): Promise<void> {
  const safeQty = round3(Math.max(0.001, quantity));
  const path = `workspaces/${workspaceId}/purchase_items/${itemId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'purchase_items', itemId), {
      quantity: safeQty,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeItemFromOpenList(
  workspaceId: string,
  purchaseId: string,
  itemId: string,
  currentCount: number
): Promise<void> {
  const path = `workspaces/${workspaceId}/purchase_items/${itemId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'workspaces', workspaceId, 'purchase_items', itemId));
    batch.update(doc(db, 'workspaces', workspaceId, 'purchases', purchaseId), {
      items_count: Math.max(0, currentCount - 1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function closeShoppingList(
  workspaceId: string,
  purchaseId: string,
  items: PurchaseItem[],
  details: {
    date: string;
    store_name: string;
    purchase_type: PurchaseType;
    total_paid: number;
  }
): Promise<void> {
  const cleanStore = sanitizeStr(details.store_name, FIELD_LIMITS.STORE_NAME_MAX);
  if (!cleanStore) throw new Error('Informe o nome do mercado.');
  const month = details.date.slice(0, 7);
  const totalPaid = round2(Math.max(0, details.total_paid));
  const path = `workspaces/${workspaceId}/purchases/${purchaseId}`;

  const ops: Array<(b: WriteBatch) => void> = [];

  ops.push((b) =>
    b.update(doc(db, 'workspaces', workspaceId, 'purchases', purchaseId), {
      date: details.date,
      month,
      store_name: cleanStore,
      purchase_type: details.purchase_type,
      status: 'closed_pending_prices',
      total_paid: totalPaid,
      items_count: items.length,
      updatedAt: serverTimestamp(),
    })
  );

  items.forEach((it) => {
    ops.push((b) =>
      b.update(doc(db, 'workspaces', workspaceId, 'purchase_items', it.id), {
        purchase_status: 'closed_pending_prices',
        date: details.date,
        month,
        store_name: cleanStore,
        purchase_type: details.purchase_type,
        updatedAt: serverTimestamp(),
      })
    );
  });

  await commitChunked(ops, OperationType.UPDATE, path);
}

// ==========================================
// FLUXO B & C: RECONCILIATION & DIRECT RECEIPT
// ==========================================
export async function completeReceiptReconciliation(params: {
  workspaceId: string;
  existingPurchase: Purchase | null; // null = Fluxo C (Direct Receipt)
  existingItems: PurchaseItem[];
  header: {
    date: string;
    store_name: string;
    purchase_type: PurchaseType;
    total_paid: number;
  };
  rows: ReconciliationRow[];
  productsById: Record<string, BaseProduct>;
  sectorsById: Record<string, Sector>;
  aliasesByNormalizedText: Record<string, ProductAlias>;
}): Promise<string> {
  const {
    workspaceId,
    existingPurchase,
    existingItems,
    header,
    rows,
    productsById,
    sectorsById,
    aliasesByNormalizedText,
  } = params;

  const cleanStore = sanitizeStr(header.store_name, FIELD_LIMITS.STORE_NAME_MAX);
  if (!cleanStore) throw new Error('Informe o nome do mercado.');
  const month = header.date.slice(0, 7);
  const totalPaid = round2(Math.max(0, header.total_paid));

  const activeRows = rows.filter((r) => !r.isIgnored);
  if (activeRows.length === 0) {
    throw new Error('Adicione ou mantenha pelo menos um item ativo para concluir a nota.');
  }

  for (const row of activeRows) {
    if (!row.baseProductId || !productsById[row.baseProductId]) {
      throw new Error(`O item "${row.receiptDescription}" precisa estar vinculado a um produto base.`);
    }
  }

  const purchaseId = existingPurchase ? existingPurchase.id : generateId('pur');
  const itemsTotal = round2(activeRows.reduce((acc, r) => acc + r.totalPrice, 0));
  const itemsDiscountSum = round2(activeRows.reduce((acc, r) => acc + Math.max(0, r.discount || 0), 0));
  // If register total_paid is still slightly lower than itemsTotal, include that extra discount in total_discount
  const extraCheckoutDiscount = itemsTotal > totalPaid ? round2(itemsTotal - totalPaid) : 0;
  const totalDiscount = round2(itemsDiscountSum + extraCheckoutDiscount);

  const ops: Array<(b: WriteBatch) => void> = [];

  // 1. Purchase document create or update -> completed
  if (existingPurchase) {
    ops.push((b) =>
      b.update(doc(db, 'workspaces', workspaceId, 'purchases', purchaseId), {
        date: header.date,
        month,
        store_name: cleanStore,
        purchase_type: header.purchase_type,
        status: 'completed',
        total_paid: totalPaid,
        total_discount: totalDiscount,
        items_total: itemsTotal,
        items_count: activeRows.length,
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    ops.push((b) =>
      b.set(doc(db, 'workspaces', workspaceId, 'purchases', purchaseId), {
        workspace_id: workspaceId,
        date: header.date,
        month,
        store_name: cleanStore,
        purchase_type: header.purchase_type,
        status: 'completed',
        total_paid: totalPaid,
        total_discount: totalDiscount,
        items_total: itemsTotal,
        items_count: activeRows.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  // 2. Save/update new product_aliases automatically (deduplicated by normalized text)
  const handledAliases = new Set<string>();
  for (const row of activeRows) {
    const norm = normalizeReceiptText(row.receiptDescription);
    if (!norm || handledAliases.has(norm)) continue;
    handledAliases.add(norm);

    const existingAlias = aliasesByNormalizedText[norm];
    if (!existingAlias) {
      const aliasId = generateId('als');
      ops.push((b) =>
        b.set(doc(db, 'workspaces', workspaceId, 'product_aliases', aliasId), {
          workspace_id: workspaceId,
          receipt_text: sanitizeStr(row.receiptDescription, FIELD_LIMITS.RECEIPT_TEXT_MAX),
          normalized_text: norm.slice(0, FIELD_LIMITS.RECEIPT_TEXT_MAX),
          base_product_id: row.baseProductId!,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else if (existingAlias.base_product_id !== row.baseProductId) {
      ops.push((b) =>
        b.update(doc(db, 'workspaces', workspaceId, 'product_aliases', existingAlias.id), {
          base_product_id: row.baseProductId!,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // 3. Match existing purchase_items by base_product_id (1-to-1 greedy match), update matched, create extra, delete unmatched checklist leftovers
  const availableExistingByProduct = new Map<string, PurchaseItem[]>();
  existingItems.forEach((it) => {
    const arr = availableExistingByProduct.get(it.base_product_id) ?? [];
    arr.push(it);
    availableExistingByProduct.set(it.base_product_id, arr);
  });

  const usedExistingIds = new Set<string>();

  for (const row of activeRows) {
    const product = productsById[row.baseProductId!];
    const sector = sectorsById[product.sector_id];
    const sectorName = sector?.name || 'Outros';
    const sectorId = sector?.id || product.sector_id;

    const safeQty = round3(Math.max(0.001, row.quantity));
    const safeDiscount = round2(Math.max(0, row.discount || 0));
    const safeNetTotal = round2(Math.max(0, row.totalPrice));
    // Store effective unit price AFTER discount so price comparisons & charts reflect actual paid unit price
    const effectiveUnitPrice =
      safeDiscount > 0 ? round2(safeNetTotal / safeQty) : round2(Math.max(0, row.unitPrice));

    const candidates = availableExistingByProduct.get(product.id);
    const matchedItem = candidates && candidates.length > 0 ? candidates.shift()! : null;

    if (matchedItem) {
      usedExistingIds.add(matchedItem.id);
      ops.push((b) =>
        b.update(doc(db, 'workspaces', workspaceId, 'purchase_items', matchedItem.id), {
          base_product_id: product.id,
          receipt_description: sanitizeStr(row.receiptDescription, FIELD_LIMITS.RECEIPT_TEXT_MAX),
          is_checked: true,
          quantity: safeQty,
          unit_price: effectiveUnitPrice,
          discount: safeDiscount,
          total_price: safeNetTotal,
          purchase_status: 'completed',
          date: header.date,
          month,
          store_name: cleanStore,
          purchase_type: header.purchase_type,
          sector_id: sectorId,
          sector_name: sectorName,
          product_name: product.name,
          default_unit: product.default_unit,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      const newItemId = generateId('itm');
      ops.push((b) =>
        b.set(doc(db, 'workspaces', workspaceId, 'purchase_items', newItemId), {
          workspace_id: workspaceId,
          purchase_id: purchaseId,
          base_product_id: product.id,
          receipt_description: sanitizeStr(row.receiptDescription, FIELD_LIMITS.RECEIPT_TEXT_MAX),
          is_checked: true,
          quantity: safeQty,
          unit_price: effectiveUnitPrice,
          discount: safeDiscount,
          total_price: safeNetTotal,
          purchase_status: 'completed',
          date: header.date,
          month,
          store_name: cleanStore,
          purchase_type: header.purchase_type,
          sector_id: sectorId,
          sector_name: sectorName,
          product_name: product.name,
          default_unit: product.default_unit,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Delete checklist items that were NOT bought / not in the reconciled receipt
  existingItems.forEach((it) => {
    if (!usedExistingIds.has(it.id)) {
      ops.push((b) => b.delete(doc(db, 'workspaces', workspaceId, 'purchase_items', it.id)));
    }
  });

  await commitChunked(ops, OperationType.WRITE, `workspaces/${workspaceId}/purchases/${purchaseId}`);
  return purchaseId;
}

// ==========================================
// FLUXO C: CLONE PURCHASE TO NEXT LIST
// ==========================================
export async function clonePurchaseToNewList(
  workspaceId: string,
  sourcePurchase: Purchase,
  sourceItems: PurchaseItem[],
  productsById: Record<string, BaseProduct>,
  sectorsById: Record<string, Sector>
): Promise<string> {
  const newPurchaseId = generateId('pur');
  const today = getTodayISO();
  const month = today.slice(0, 7);

  // Deduplicate base_products while preserving order (summing quantities if bought twice in same receipt)
  const uniqueMap = new Map<string, { product: BaseProduct; sector: Sector | undefined; qty: number }>();
  sourceItems.forEach((it) => {
    const product = productsById[it.base_product_id];
    if (!product) return;
    const prev = uniqueMap.get(product.id);
    if (prev) {
      prev.qty = round3(prev.qty + (it.quantity || 1));
    } else {
      uniqueMap.set(product.id, {
        product,
        sector: sectorsById[product.sector_id],
        qty: it.quantity > 0 ? round3(it.quantity) : 1,
      });
    }
  });

  const entries = Array.from(uniqueMap.values());
  const ops: Array<(b: WriteBatch) => void> = [];

  ops.push((b) =>
    b.set(doc(db, 'workspaces', workspaceId, 'purchases', newPurchaseId), {
      workspace_id: workspaceId,
      date: today,
      month,
      store_name: '',
      purchase_type: sourcePurchase.purchase_type,
      status: 'open',
      total_paid: 0,
      items_total: 0,
      items_count: entries.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  entries.forEach(({ product, sector, qty }) => {
    const itemId = generateId('itm');
    ops.push((b) =>
      b.set(doc(db, 'workspaces', workspaceId, 'purchase_items', itemId), {
        workspace_id: workspaceId,
        purchase_id: newPurchaseId,
        base_product_id: product.id,
        receipt_description: '',
        is_checked: false,
        quantity: qty,
        unit_price: 0,
        total_price: 0,
        purchase_status: 'open',
        date: today,
        month,
        store_name: '',
        purchase_type: sourcePurchase.purchase_type,
        sector_id: sector?.id || product.sector_id,
        sector_name: sector?.name || 'Outros',
        product_name: product.name,
        default_unit: product.default_unit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  await commitChunked(ops, OperationType.CREATE, `workspaces/${workspaceId}/purchases/${newPurchaseId}`);
  return newPurchaseId;
}

export async function deletePurchaseAndItems(
  workspaceId: string,
  purchaseId: string,
  purchaseItems: PurchaseItem[]
): Promise<void> {
  const ops: Array<(b: WriteBatch) => void> = [];
  purchaseItems.forEach((it) => {
    ops.push((b) => b.delete(doc(db, 'workspaces', workspaceId, 'purchase_items', it.id)));
  });
  ops.push((b) => b.delete(doc(db, 'workspaces', workspaceId, 'purchases', purchaseId)));
  await commitChunked(ops, OperationType.DELETE, `workspaces/${workspaceId}/purchases/${purchaseId}`);
}
