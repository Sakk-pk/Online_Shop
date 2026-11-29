import { ClientOnly, createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ArrowLeft, ChevronRight, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { QuantitySelector } from '@/features/cart/components/QuantitySelector';
import { ProductImage } from '@/features/products/components/ProductImage';
import { useCart } from '@/features/cart/context/CartContext';
import { money } from '@/features/cart/cart-model';
import { productOptions } from '@/features/products/services/productService';
import { previewProducts } from '@/features/products/data/previewProducts';
export const Route = createFileRoute('/products/$id')({
 head: ({ params }) => ({ meta: [{ title: `Shoe ${params.id} — MiniShop` }, { name: 'description', content: 'Take a closer look at your next everyday pair. Explore product details and add your favorite shoes to your MiniShop bag.' }, { property: 'og:title', content: `Shoe ${params.id} — MiniShop` }, { property: 'og:description', content: 'Your next everyday pair, down to the details.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }),
 component: ProductPage,
});
function ProductPage() { return <div className="inner-page"><div className="breadcrumb"><Link to="/">Shop all</Link><ChevronRight /><span>Product details</span></div><ClientOnly fallback={<div className="loading-block" />}><ProductDetail /></ClientOnly></div>; }
function ProductDetail() {
 const { id } = Route.useParams();
 const { add, ready } = useCart();
 const [quantity, setQuantity] = useState(1);
 const sample = previewProducts.find(p => p.id === id);
 const query = useQuery({ ...productOptions(id), enabled: !sample });
 const product = sample ?? query.data;
 if (!product) return query.isPending ? <div className="loading-block" /> : <div className="collection-status"><h3>{(query.error as { response?: { status?: number } } | null)?.response?.status === 404 ? 'This pair is no longer available.' : 'We couldn’t load this pair.'}</h3><p>Please try again or explore the rest of the collection.</p><div className="status-actions"><Button variant="outline" onClick={() => query.refetch()}>Try again</Button><Button asChild><Link to="/">Back to shopping<ArrowLeft /></Link></Button></div></div>;
 return <><div className="detail-grid"><div className="detail-image"><ProductImage src={product.image} name={product.name} /></div><div className="detail-content"><div className="eyebrow">{product.category}</div><h1>{product.name}</h1><p className="detail-price">{money(product.price)}</p><p className="detail-description">{product.description || 'Your next everyday pair. Simple style, ready for whatever the day brings.'}</p>{product.preview && <p className="preview-notice mt-5">Sample product · Not available to order</p>}<span className="quantity-label">Quantity</span><div className="detail-actions"><QuantitySelector value={quantity} onChange={setQuantity} /><Button size="lg" disabled={!ready} onClick={() => add(product, quantity)}><ShoppingBag />Add to bag — {money(product.price * quantity)}</Button></div><Button asChild variant="link" className="detail-back"><Link to="/"><ArrowLeft />Back to shopping</Link></Button></div></div></>;
}
