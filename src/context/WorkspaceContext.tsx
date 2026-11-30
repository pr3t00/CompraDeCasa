import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ensureUserProfile } from '../lib/firestoreService';
import {
  BaseProduct,
  ProductAlias,
  Purchase,
  PurchaseItem,
  Sector,
  UserProfile,
  Workspace,
  WorkspaceMember,
} from '../types';

interface WorkspaceContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  profileLoading: boolean;
  workspace: Workspace | null;
  members: WorkspaceMember[];
  sectors: Sector[];
  baseProducts: BaseProduct[];
  productAliases: ProductAlias[];
  purchases: Purchase[];
  purchaseItems: PurchaseItem[];
  dataLoading: boolean;
  sectorsById: Record<string, Sector>;
  productsById: Record<string, BaseProduct>;
  aliasesByNormalizedText: Record<string, ProductAlias>;
  knownStores: string[];
  logout: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [baseProducts, setBaseProducts] = useState<BaseProduct[]>([]);
  const [productAliases, setProductAliases] = useState<ProductAlias[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // 1. Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setUserProfile(null);
        setWorkspace(null);
        setMembers([]);
        setSectors([]);
        setBaseProducts([]);
        setProductAliases([]);
        setPurchases([]);
        setPurchaseItems([]);
        setProfileLoading(false);
        setDataLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // 2. Private UserProfile listener
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setProfileLoading(true);
    let cancelled = false;
    let unsubProfile: (() => void) | null = null;

    const init = async () => {
      try {
        await ensureUserProfile(
          firebaseUser.uid,
          firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Usuário',
          firebaseUser.email || ''
        );
      } catch (err) {
        console.error('Erro ao garantir perfil:', err);
      }

      if (cancelled) return;
      const profilePath = `users/${firebaseUser.uid}`;
      unsubProfile = onSnapshot(
        doc(db, 'users', firebaseUser.uid),
        (snap) => {
          if (snap.exists()) {
            setUserProfile(snap.data() as UserProfile);
          } else {
            setUserProfile(null);
          }
          setProfileLoading(false);
        },
        (error) => {
          setProfileLoading(false);
          handleFirestoreError(error, OperationType.GET, profilePath);
        }
      );
    };

    init();

    return () => {
      cancelled = true;
      if (unsubProfile) unsubProfile();
    };
  }, [authReady, firebaseUser]);

  // 3. Real-time Workspace & Subcollections listeners
  const workspaceId = userProfile?.workspace_id || '';

  useEffect(() => {
    if (!authReady || !firebaseUser || !workspaceId) {
      setWorkspace(null);
      setMembers([]);
      setSectors([]);
      setBaseProducts([]);
      setProductAliases([]);
      setPurchases([]);
      setPurchaseItems([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    let loadedFlags = {
      ws: false,
      sec: false,
      prd: false,
      pur: false,
      itm: false,
    };
    const checkLoaded = () => {
      if (loadedFlags.ws && loadedFlags.sec && loadedFlags.prd && loadedFlags.pur && loadedFlags.itm) {
        setDataLoading(false);
      }
    };

    const unsubs: Array<() => void> = [];

    // Workspace doc
    const wsPath = `workspaces/${workspaceId}`;
    unsubs.push(
      onSnapshot(
        doc(db, 'workspaces', workspaceId),
        (snap) => {
          if (snap.exists()) {
            setWorkspace({ id: snap.id, ...(snap.data() as Omit<Workspace, 'id'>) });
          } else {
            setWorkspace(null);
          }
          loadedFlags.ws = true;
          checkLoaded();
        },
        (err) => handleFirestoreError(err, OperationType.GET, wsPath)
      )
    );

    // Members
    const memPath = `workspaces/${workspaceId}/members`;
    unsubs.push(
      onSnapshot(
        collection(db, 'workspaces', workspaceId, 'members'),
        (snap) => {
          setMembers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceMember, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, memPath)
      )
    );

    // Sectors
    const secPath = `workspaces/${workspaceId}/sectors`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces', workspaceId, 'sectors'), where('workspace_id', '==', workspaceId)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Sector, 'id'>) }))
            .sort((a, b) => a.order_index - b.order_index || a.name.localeCompare(b.name, 'pt-BR'));
          setSectors(list);
          loadedFlags.sec = true;
          checkLoaded();
        },
        (err) => handleFirestoreError(err, OperationType.LIST, secPath)
      )
    );

    // Base Products
    const prdPath = `workspaces/${workspaceId}/base_products`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces', workspaceId, 'base_products'), where('workspace_id', '==', workspaceId)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<BaseProduct, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
          setBaseProducts(list);
          loadedFlags.prd = true;
          checkLoaded();
        },
        (err) => handleFirestoreError(err, OperationType.LIST, prdPath)
      )
    );

    // Product Aliases
    const alsPath = `workspaces/${workspaceId}/product_aliases`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces', workspaceId, 'product_aliases'), where('workspace_id', '==', workspaceId)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ProductAlias, 'id'>) }))
            .sort((a, b) => a.receipt_text.localeCompare(b.receipt_text, 'pt-BR'));
          setProductAliases(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, alsPath)
      )
    );

    // Purchases
    const purPath = `workspaces/${workspaceId}/purchases`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces', workspaceId, 'purchases'), where('workspace_id', '==', workspaceId)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Purchase, 'id'>) }))
            .sort((a, b) => {
              if (b.date !== a.date) return b.date.localeCompare(a.date);
              const ta = a.createdAt?.toMillis?.() ?? 0;
              const tb = b.createdAt?.toMillis?.() ?? 0;
              return tb - ta;
            });
          setPurchases(list);
          loadedFlags.pur = true;
          checkLoaded();
        },
        (err) => handleFirestoreError(err, OperationType.LIST, purPath)
      )
    );

    // Purchase Items
    const itmPath = `workspaces/${workspaceId}/purchase_items`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces', workspaceId, 'purchase_items'), where('workspace_id', '==', workspaceId)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseItem, 'id'>) }));
          setPurchaseItems(list);
          loadedFlags.itm = true;
          checkLoaded();
        },
        (err) => handleFirestoreError(err, OperationType.LIST, itmPath)
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser, workspaceId]);

  const sectorsById = useMemo(() => {
    const map: Record<string, Sector> = {};
    sectors.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [sectors]);

  const productsById = useMemo(() => {
    const map: Record<string, BaseProduct> = {};
    baseProducts.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [baseProducts]);

  const aliasesByNormalizedText = useMemo(() => {
    const map: Record<string, ProductAlias> = {};
    productAliases.forEach((a) => {
      map[a.normalized_text] = a;
    });
    return map;
  }, [productAliases]);

  const knownStores = useMemo(() => {
    const freq = new Map<string, number>();
    purchases.forEach((p) => {
      const s = p.store_name.trim();
      if (!s) return;
      freq.set(s, (freq.get(s) || 0) + 1);
    });
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
      .map(([name]) => name);
  }, [purchases]);

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <WorkspaceContext.Provider
      value={{
        firebaseUser,
        authReady,
        userProfile,
        profileLoading,
        workspace,
        members,
        sectors,
        baseProducts,
        productAliases,
        purchases,
        purchaseItems,
        dataLoading,
        sectorsById,
        productsById,
        aliasesByNormalizedText,
        knownStores,
        logout,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
