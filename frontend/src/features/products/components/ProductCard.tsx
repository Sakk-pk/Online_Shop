import { Link } from '@tanstack/react-router';
import { Plus, ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCart } from '@/features/cart/context/CartContext';
import { money } from '@/features/cart/cart-model';
import type { Product } from '@/features/products/services/productService';
import { ProductImage } from './ProductImage';
export function ProductCard({ product }: { product: Product }) { const { add, ready } = useCart(); return <article className="product-card"><Link to="/products/$id" params={{ id: product.id }} className="product-image"><ProductImage src={product.image} name={product.name} /><span className="product-view"><ArrowUpRight size={18} /></span></Link><div className="product-meta"><div><p className="product-category">{product.category}</p><Link to="/products/$id" params={{ id: product.id }} className="product-name">{product.name}</Link><p className="product-price">{money(product.price)}</p></div><Button variant="outline" size="icon" aria-label={`Add ${product.name} to cart`} title="Add to bag" disabled={!ready} onClick={() => add(product)}><Plus /></Button></div></article>; }
