import a from '@/assets/shoe-1.asset.json';
import b from '@/assets/shoe-2.asset.json';
import c from '@/assets/shoe-3.asset.json';
import d from '@/assets/shoe-4.asset.json';
import e from '@/assets/shoe-5.asset.json';
import f from '@/assets/shoe-6.asset.json';
import type { Product } from '../services/productService';
// Development collection: opt-in only, never an API fallback, never orderable.
export const previewProducts: Product[] = [
  { id: 'preview-1', name: 'Court Classic', price: 95, category: 'Lifestyle', image: a.url },
  { id: 'preview-2', name: 'Everyday Runner', price: 120, category: 'Running', image: b.url },
  { id: 'preview-3', name: 'Pace 01', price: 145, category: 'Running', image: c.url },
  { id: 'preview-4', name: 'Court Bloom', price: 95, category: 'Lifestyle', image: d.url },
  { id: 'preview-5', name: 'City Low', price: 110, category: 'Sneakers', image: e.url },
  { id: 'preview-6', name: 'Terrace Suede', price: 105, category: 'Lifestyle', image: f.url },
].map(p => ({ ...p, preview: true, description: 'An easygoing silhouette, thoughtfully finished. A comfortable everyday sneaker with a cushioned footbed, considered details, and a versatile low-profile shape. This is a sample product for the development preview.' }));
