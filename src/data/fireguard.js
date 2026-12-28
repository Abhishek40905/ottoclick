export const FIREGUARD_SLUG = 'ottoclick-fireguard';

export const fireguardImages = [
  { file: 'kit', label: 'Product and packaging', alt: 'Ottoclick Fireguard device beside its packaging' },
  { file: 'front', label: 'Front view', alt: 'Front of the red Ottoclick Fireguard device' },
  { file: 'din-rail', label: 'DIN rail mount', alt: 'Rear of the device next to a 35 mm DIN rail' },
  { file: 'dimensions', label: 'Dimensions', alt: 'Fireguard dimension drawing showing 76.5 mm width, 65.5 mm height and 18 mm depth' },
  { file: 'electrical-panel', label: 'Panel example', alt: 'Ottoclick Fireguard beside circuit breakers in a commercial electrical panel' },
].map(({ file, ...image }) => ({ ...image, src: `/assets/fireguard/fireguard-${file}.jpg` }));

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
  shortDesc: 'Compact DIN-rail-mounted fire suppression device for electrical panels.',
  description: 'Ottoclick Fireguard is a compact fire suppression device designed for electrical panels. Its housing mounts on a 35 mm DIN rail.',
  specs: { Mount: '35 mm DIN rail', 'Body dimensions': '76.5 × 65.5 × 18 mm' },
};
