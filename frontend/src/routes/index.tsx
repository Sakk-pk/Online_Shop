import { ClientOnly, createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Search, RefreshCw, Footprints } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ProductCard } from '@/features/products/components/ProductCard';
import { useCart } from '@/features/cart/context/CartContext';
import { productsOptions } from '@/features/products/services/productService';
import { previewProducts } from '@/features/products/data/previewProducts';
import editorial from '@/assets/editorial.asset.json';

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { category?: string } => typeof search['category'] === 'string' ? { category: search['category'] } : {},
  head: () => ({ meta: [{ title: 'MiniShop — Everyday sneakers, thoughtfully selected' }, { name: 'description', content: 'Find your next everyday pair at MiniShop. Explore sneakers, runners, and lifestyle shoes in a simple, considered collection.' }, { property: 'og:title', content: 'MiniShop — The everyday collection' }, { property: 'og:description', content: 'Good shoes. Great days. Discover your next pair at MiniShop.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }),
  component: Index,
});
function Index() {
 return <div className="shop-container"><section className="collection-hero"><img className="hero-photo" src={editorial.url} alt="Off-white and sage sneakers worn with relaxed trousers on a concrete step" fetchPriority="high" /><div className="hero-content"><div className="eyebrow"><span className="eyebrow-line" />THE EVERYDAY COLLECTION</div><h1>Everyday<br />sneakers.</h1><p>Easy to wear. Hard to leave behind.<br />Find a pair that feels like you.</p><Button asChild><a href="#collection">Explore the collection<ArrowUpRight /></a></Button></div><div className="hero-caption"><span>Made for your everyday</span><span>01 / 01</span></div></section><ClientOnly fallback={<section className="collection-section"><div className="section-topline"><div><h2>Find your next pair</h2><p>A little something for every kind of day.</p></div></div><div className="loading-block mt-6" /></section>}><Catalog /></ClientOnly></div>;
}
function Catalog() {
 const { category = 'All' } = Route.useSearch();
 const { preview, setPreview } = useCart();
 const [search, setSearch] = useState('');
 const [sort, setSort] = useState('featured');
 const query = useQuery(productsOptions);
 const products = preview ? previewProducts : query.data ?? [];
 const categories = ['All', ...new Set(['Sneakers', 'Running', 'Lifestyle', ...products.map(p => p.category)])];
 const visible = products.filter(p => (category === 'All' || p.category.toLowerCase() === category.toLowerCase()) && p.name.toLowerCase().includes(search.toLowerCase())).sort((a, b) => sort === 'low' ? a.price - b.price : sort === 'high' ? b.price - a.price : sort === 'name' ? a.name.localeCompare(b.name) : 0);
 return <section className="collection-section" id="collection"><div className="section-topline"><div><h2>Find your next pair</h2><p>A little something for every kind of day.</p></div><div className="search-field"><Search aria-hidden="true" /><Input aria-label="Search products by name" placeholder="Search for your next pair…" value={search} onChange={e => setSearch(e.target.value)} /></div></div><div className="collection-toolbar"><div className="category-tabs" aria-label="Product categories">{categories.map(cat => <Button asChild key={cat} variant={category === cat ? 'default' : 'outline'}><Link to="/" search={{ category: cat }} aria-current={category === cat ? 'page' : undefined}>{cat === 'All' ? 'All shoes' : cat}</Link></Button>)}</div><div className="sort-control"><span>{visible.length} {visible.length === 1 ? 'pair' : 'pairs'}</span><span>·</span><label htmlFor="sort">Sort by:</label><select id="sort" value={sort} onChange={e => setSort(e.target.value)}><option value="featured">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="name">Name: A–Z</option></select></div></div>{preview && <div className="preview-notice"><span>Preview collection · Sample products, not available to order.</span><Button variant="link" onClick={() => setPreview(false)}>Back to live store<ArrowRight /></Button></div>}{!preview && query.isPending ? <div className="product-grid" aria-label="Loading products">{[1,2,3].map(i => <div className="loading-block" key={i} />)}</div> : !preview && query.isError ? <div className="collection-status" role="status"><Footprints /><h3>The collection is on its way.</h3><p>We couldn’t reach the product store. Please try again, or take a look at our sample collection while it’s being connected.</p><div className="status-actions"><Button variant="outline" onClick={() => query.refetch()} disabled={query.isFetching}><RefreshCw />{query.isFetching ? 'Trying again…' : 'Try again'}</Button><Button onClick={() => setPreview(true)}>Explore preview collection<ArrowRight /></Button></div></div> : visible.length ? <div className="product-grid">{visible.map(product => <ProductCard key={product.id} product={product} />)}</div> : <div className="collection-status"><Search /><h3>{products.length ? 'No pairs found.' : 'New pairs are coming.'}</h3><p>{products.length ? 'Try another name or explore all shoes.' : 'Check back soon for our latest collection.'}</p>{products.length > 0 && <Button variant="outline" asChild onClick={() => setSearch('')}><Link to="/" search={{ category: 'All' }}>View all shoes<ArrowRight /></Link></Button>}</div>}<div className="collection-end">Good shoes. No unnecessary extras.</div></section>;
}
