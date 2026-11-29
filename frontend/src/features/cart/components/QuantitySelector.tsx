import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
export function QuantitySelector({ value, onChange, disabled = false }: { value: number; onChange: (value: number) => void; disabled?: boolean }) {
  return <div className="quantity-control"><Button variant="ghost" size="icon" aria-label="Decrease quantity" disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}><Minus /></Button><span aria-live="polite">{value}</span><Button variant="ghost" size="icon" aria-label="Increase quantity" disabled={disabled} onClick={() => onChange(value + 1)}><Plus /></Button></div>;
}
