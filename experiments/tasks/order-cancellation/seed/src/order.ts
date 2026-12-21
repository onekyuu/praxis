export interface Order {
  id: string;
  status: 'pending' | 'paid' | 'cancelled';
  shipped: boolean;
  paidAtMs: number | null;
}
