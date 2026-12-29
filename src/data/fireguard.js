export const FIREGUARD_SLUG = 'ottoclick-fireguard';

export const fireguardImages = [
  { file: 'kit', label: 'Product and packaging', alt: 'Ottoclick Fireguard device beside its packaging' },
  { file: 'front', label: 'Front view', alt: 'Front of the red Ottoclick Fireguard device' },
  { file: 'mcb-mount', extension: 'png', label: 'MCB-style mounting', alt: 'Ready to mount like an MCB. Fireguard clips onto a standard 35 mm panel rail.' },
  { file: 'dimensions', label: 'Dimensions', alt: 'Fireguard dimension drawing showing 76.5 mm width, 65.5 mm height and 18 mm depth' },
  { file: 'electrical-panel', label: 'Panel example', alt: 'Ottoclick Fireguard beside circuit breakers in a commercial electrical panel' },
].map(({ file, extension = 'jpg', ...image }) => ({ ...image, src: `/assets/fireguard/fireguard-${file}.${extension}` }));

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
  description: 'Ottoclick Fireguard is a compact fire suppression device designed for electrical panels. It clips onto a standard 35 mm panel rail, just like an MCB.',
  specs: { Mounting: 'Ready to mount like an MCB', 'Body dimensions': '76.5 × 65.5 × 18 mm' },
};
