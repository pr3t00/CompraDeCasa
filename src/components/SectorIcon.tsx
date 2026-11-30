import React from 'react';
import {
  Apple,
  Bath,
  Beef,
  Coffee,
  Cookie,
  Dog,
  Droplets,
  Flame,
  Home,
  Package,
  Pill,
  Refrigerator,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Utensils,
  Wine,
} from 'lucide-react';

export const SECTOR_ICON_OPTIONS: { key: string; label: string }[] = [
  { key: 'utensils', label: 'Cozinha' },
  { key: 'refrigerator', label: 'Geladeira' },
  { key: 'bath', label: 'Banheiro' },
  { key: 'shirt', label: 'Lavanderia' },
  { key: 'apple', label: 'Hortifruti' },
  { key: 'beef', label: 'Açougue' },
  { key: 'coffee', label: 'Café / Padaria' },
  { key: 'wine', label: 'Bebidas' },
  { key: 'cookie', label: 'Lanches' },
  { key: 'sparkles', label: 'Limpeza' },
  { key: 'dog', label: 'Pet' },
  { key: 'pill', label: 'Farmácia' },
  { key: 'droplets', label: 'Higiene' },
  { key: 'flame', label: 'Churrasco' },
  { key: 'home', label: 'Casa' },
  { key: 'shopping-basket', label: 'Mercado' },
  { key: 'package', label: 'Outros' },
];

export const SectorIcon: React.FC<{ icon: string; className?: string }> = ({
  icon,
  className = 'w-4 h-4',
}) => {
  switch (icon) {
    case 'utensils':
      return <Utensils className={className} />;
    case 'refrigerator':
      return <Refrigerator className={className} />;
    case 'bath':
      return <Bath className={className} />;
    case 'shirt':
      return <Shirt className={className} />;
    case 'apple':
      return <Apple className={className} />;
    case 'beef':
      return <Beef className={className} />;
    case 'coffee':
      return <Coffee className={className} />;
    case 'wine':
      return <Wine className={className} />;
    case 'cookie':
      return <Cookie className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'dog':
      return <Dog className={className} />;
    case 'pill':
      return <Pill className={className} />;
    case 'droplets':
      return <Droplets className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'shopping-basket':
      return <ShoppingBasket className={className} />;
    default:
      return <Package className={className} />;
  }
};
