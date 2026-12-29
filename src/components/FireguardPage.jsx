import { useRef, useState } from 'react';
import { CirclePlay, X } from 'lucide-react';
import { fireguardImages, fireguardProduct } from '../data/fireguard.js';
import { ProductPurchase } from './Commerce.jsx';

const panelPhoto = fireguardImages.find(image => image.file === 'electrical-panel');
const videoUrl = '/assets/fireguard/fireguard-video.mp4';

function FireguardVideo() {
  const dialog = useRef(null);
  const player = useRef(null);

  function watch(event) {
    if (!dialog.current?.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.current.showModal();
    // Keep the native play control available if the browser blocks playback.
    player.current.play().catch(() => {});
  }

  return <>
    <a className="fireguard-watch" href={videoUrl} onClick={watch} aria-haspopup="dialog">
      <CirclePlay size={22} aria-hidden="true" /> Watch Fireguard video <span>0:59</span>
    </a>
    <dialog ref={dialog} className="fireguard-video" aria-label="Ottoclick Fireguard video" data-lenis-prevent
      onClose={() => player.current.pause()}
      onClick={event => { if (event.target === event.currentTarget) dialog.current.close(); }}>
      <div>
        <strong>Ottoclick Fireguard</strong>
        <button type="button" aria-label="Close video" onClick={() => dialog.current.close()}><X size={20} /></button>
      </div>
      <video ref={player} src={videoUrl} aria-label="Ottoclick Fireguard" controls playsInline preload="none"
        width="720" height="1280">
        <a href={videoUrl}>Open the Fireguard video</a>
      </video>
    </dialog>
  </>;
}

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
        <FireguardVideo />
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
    <section className="fireguard-guide" aria-labelledby="fireguard-guide-title">
      <div>
        <span className="ref-eyebrow">BEFORE YOU BUY</span>
        <h2 id="fireguard-guide-title">Fireguard in your electrical panel</h2>
        <h3>How does Fireguard work alongside an MCB?</h3>
        <p>A miniature circuit breaker (MCB) cuts power to a circuit during an overload or short circuit. Fireguard adds heat-activated fire suppression inside the same enclosure. You still need the MCB for electrical protection.</p>
        <h3>Will it fit my panel?</h3>
        <p>Fireguard clips onto a standard 35 mm rail. The cords extend beyond the body dimensions shown above. Ask a qualified electrician to check the available space, confirm suitability for your enclosure and install the device according to the manufacturer’s instructions.</p>
        <h3>When should I replace it?</h3>
        <p>The packaging lists a 10-year service life. Check the date and replacement instructions on your unit. Fireguard is single-use, so have it replaced after any discharge, even if it still looks intact.</p>
        <h3>Should I choose individual units or a pack?</h3>
        <p>Choose <strong>Individual units</strong> for any quantity from 1 to 5 at the per-unit price. To get the discount on 2 or 5 devices, select <strong>Pack of 2</strong> or <strong>Pack of 5</strong> directly. Check the total before you select Buy now.</p>
      </div>
      <img src={panelPhoto.src} alt={panelPhoto.alt} loading="lazy" width="1254" height="1254" />
    </section>
  </div>;
}
