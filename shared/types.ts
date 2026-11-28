export type Branch = {
  id: string; name: string; address: string; visibleOnline: boolean; collectionEnabled: boolean;
  leadMinutes: number; terminal: string; hours: Record<string, { open: string; close: string }>;
};
export type Product = {
  id: string; name: string; category: string; price: number; allergens: number[] | null;
  image: string; variants: string[]; overrides: Record<string, { available: boolean; price?: number }>;
  description?: string;
  available?: boolean;
};
export type Status = 'new' | 'accepted' | 'preparing' | 'ready' | 'completed' | 'rejected';
export type OrderItem = {
  productId: string; name: string; category: string; variant?: string; unitPrice: number; quantity: number;
};
export type Order = {
  id: string; code: string; branchId: string; status: Status; payment: { state: 'demo_paid'; reference: string };
  items: OrderItem[]; total: number; createdAt: string; collectionAt: string;
  history: { status: Status; at: string }[];
  customer?: { name: string; phone?: string; email?: string; note?: string };
};
export type Staff = { id: string; username: string; name: string; role: 'admin' | 'staff' | 'terminal'; branchId?: string; terminalId?: string; active: boolean };
