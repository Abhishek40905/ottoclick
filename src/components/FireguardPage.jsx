import { useState } from 'react';
import { fireguardImages, fireguardProduct } from '../data/fireguard.js';
import { ProductPurchase } from './Commerce.jsx';

export default function FireguardPage() {
  const [selected, setSelected] = useState(0);
  const photo = fireguardImages[selected];

  return <div className="reference-site inner-page">
    <nav className="product-breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span>/</span> <a href="/product/">Products</a> <span>/</span>
      <span className="current" aria-current="page">{fireguardProduct.title}</span>
    </nav>
    <section className="pdp-hero fireguard-hero">
      <div className="fireguard-gallery">
        <div className="fireguard-stage"><img src={photo.src} alt={photo.alt} /></div>
        <div className="fireguard-thumbnails" aria-label="Product photos">
          {fireguardImages.map((image, index) => <button key={image.src} type="button" aria-label={image.label}
            title={image.label} aria-pressed={selected === index} onClick={() => setSelected(index)}>
            <img src={image.src} alt="" />
          </button>)}
        </div>
      </div>
      <div className="pdp-hero-copy">
        <span className="ref-eyebrow">FIRE SAFETY</span>
        <h1>{fireguardProduct.title}</h1>
        <p className="pdp-description">{fireguardProduct.description}</p>
        <dl className="pdp-specs-grid">
          {Object.entries(fireguardProduct.specs).map(([label, value]) => <div className="pdp-spec-box" key={label}>
            <dt className="pdp-spec-label">{label}</dt><dd className="pdp-spec-value">{value}</dd>
          </div>)}
        </dl>
        <ProductPurchase slug={fireguardProduct.slug} />
        <a className="button ref-button-soft" href="/contact-us/?product=Ottoclick%20Fireguard">Ask about Fireguard</a>
      </div>
    </section>
  </div>;
}
