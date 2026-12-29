export const FIREGUARD_SLUG = 'ottoclick-fireguard';

export const fireguardImages = [
  { file: 'kit', src: '/assets/fireguard/fireguard-kit.jpg', label: 'Product and packaging', alt: 'Ottoclick Fireguard device beside its packaging' },
  { file: 'front', src: '/assets/fireguard/fireguard-front.jpg', label: 'Front view', alt: 'Front of the red Ottoclick Fireguard device' },
  { file: 'mcb-mount', src: '/assets/fireguard/fireguard-mcb-mount.png', label: 'MCB-style mounting', alt: 'Ready to mount like an MCB. Fireguard clips onto a standard 35 mm panel rail.' },
  { file: 'dimensions', src: '/assets/fireguard/fireguard-dimensions.jpg', label: 'Dimensions', alt: 'Fireguard dimension drawing showing 76.5 mm width, 65.5 mm height and 18 mm depth' },
  { file: 'electrical-panel', src: '/assets/fireguard/fireguard-electrical-panel.jpg', label: 'Panel example', alt: 'Ottoclick Fireguard beside circuit breakers in a commercial electrical panel' },
];

export const fireguardCategory = {
  id: 'fire-safety', name: 'Fire Safety', icon: 'ShieldCheck',
  description: 'Fireguard for electrical panels.', subcategories: ['All', 'Electrical Panel Protection'],
};

export const fireguardProduct = {
  id: FIREGUARD_SLUG,
  slug: FIREGUARD_SLUG,
  title: 'Ottoclick Fireguard',
  image: fireguardImages[0].src,
  category: fireguardCategory.name,
  categorySlug: fireguardCategory.id,
  subcategory: 'Electrical Panel Protection',
  shortDesc: 'Compact fire suppression device with MCB-style mounting for electrical panels.',
  description: 'Ottoclick Fireguard is a compact, heat-activated fire suppression device for electrical panels. Its slim 18 mm body fits alongside your circuit breakers. When heat triggers Fireguard, it automatically releases an aerosol to help suppress a fire inside the panel.',
  specs: { Mounting: 'Ready to mount like an MCB on a 35 mm rail', 'Body dimensions': '76.5 × 65.5 × 18 mm (excluding cords)' },
};
