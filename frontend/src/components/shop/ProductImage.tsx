import { Footprints } from 'lucide-react';
import { useState } from 'react';
export function ProductImage({ src, name }: { src: string; name: string }) { const [failed, setFailed] = useState(false); return src && !failed ? <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)} /> : <div className="image-fallback"><Footprints aria-hidden="true" /><span>Image unavailable</span></div>; }
