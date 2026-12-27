import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ImagePlus, LogOut, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { blogsData } from '../data/blogsData.js';
import { faqsData } from '../data/faqsData.js';
import { FIREGUARD_SLUG, fireguardCategory } from '../data/fireguard.js';
import { productCategories, productsData } from '../data/productsData.js';
import { useSiteContent } from '../lib/useSiteContent.js';
import { GoogleAuthProvider, getIdTokenResult, onIdTokenChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { adminAuth, firebaseConfigured } from '../lib/firebaseClient.js';
import { deleteSiteContent, readSiteContent, saveSiteContent, seedSiteContent, uploadSiteImage } from '../lib/firebaseContent.js';
import AdminOrders from './AdminOrders.jsx';
import './admin.css';

const contentTypes = [
  { id: 'product', label: 'Products', singular: 'product' },
  { id: 'product_category', label: 'Categories', singular: 'category' },
  { id: 'blog', label: 'Blog posts', singular: 'blog post' },
  { id: 'faq', label: 'FAQs', singular: 'FAQ' },
];

const fieldDefinitions = {
  product: [
    { key: 'title', label: 'Product name', required: true },
    { key: 'slug', label: 'URL slug', required: true },
    { key: 'model', label: 'Model' },
    { key: 'category', label: 'Category name', required: true },
    { key: 'categorySlug', label: 'Category ID', required: true },
    { key: 'subcategory', label: 'Subcategory' },
    { key: 'badge', label: 'Badge' },
    { key: 'image', label: 'Image URL or path', required: true, kind: 'image' },
    { key: 'shortDesc', label: 'Short description', required: true, kind: 'textarea' },
    { key: 'description', label: 'Full description', required: true, kind: 'textarea' },
    { key: 'specs', label: 'Specifications (JSON)', kind: 'json' },
    { key: 'highlights', label: 'Highlights (one per line)', kind: 'lines' },
    { key: 'idealFor', label: 'Ideal for' },
    { key: 'catalogueSource', label: 'Catalogue source' },
  ],
  product_category: [
    { key: 'name', label: 'Category name', required: true },
    { key: 'id', label: 'Category ID / URL key', required: true },
    { key: 'icon', label: 'Icon key' },
    { key: 'catalogueRef', label: 'Catalogue reference' },
    { key: 'description', label: 'Description', kind: 'textarea' },
    { key: 'subcategories', label: 'Subcategories (one per line)', kind: 'lines' },
  ],
  blog: [
    { key: 'title', label: 'Article title', required: true },
    { key: 'slug', label: 'URL slug', required: true },
    { key: 'category', label: 'Category', required: true },
    { key: 'date', label: 'Publication date' },
    { key: 'readTime', label: 'Reading time' },
    { key: 'author', label: 'Author' },
    { key: 'authorRole', label: 'Author role' },
    { key: 'image', label: 'Image URL or path', kind: 'image' },
    { key: 'summary', label: 'Summary', required: true, kind: 'textarea' },
    { key: 'featured', label: 'Featured article', kind: 'checkbox' },
    { key: 'content', label: 'Article sections (JSON)', kind: 'json' },
  ],
  faq: [
    { key: 'question', label: 'Question', required: true, kind: 'textarea' },
    { key: 'answer', label: 'Answer', required: true, kind: 'textarea' },
    { key: 'category', label: 'Category key', required: true },
    { key: 'section', label: 'Section label' },
    { key: 'geoBadge', label: 'Location badge' },
  ],
};

const blankContent = {
  product: { id: '', slug: '', title: '', model: '', category: '', categorySlug: '', subcategory: '', badge: '', image: '', shortDesc: '', description: '', specs: {}, highlights: [], idealFor: '', catalogueSource: '' },
  product_category: { id: '', name: '', icon: 'Cpu', catalogueRef: '', description: '', subcategories: ['All'] },
  blog: { id: '', slug: '', title: '', category: '', date: '', readTime: '', author: '', authorRole: '', image: '', featured: false, summary: '', content: [] },
  faq: { id: '', question: '', answer: '', category: 'home', section: '', geoBadge: '' },
};

function slugify(value) {
  return String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function getIdentity(type, data) {
  if (type === 'product' || type === 'blog') return data.slug || slugify(data.title);
  if (type === 'product_category') return data.id || slugify(data.name);
  return data.id || `faq-${Date.now()}`;
}

function getTitle(data) {
  return data.title || data.name || data.question || 'Untitled content';
}

function makeRow(type, data, index) {
  const key = getIdentity(type, data);
  return { content_type: type, content_key: key, title: getTitle(data), data, is_published: true, sort_order: index };
}

function makeStarterRows() {
  const rows = [
    ...productsData.filter(item => item.slug !== FIREGUARD_SLUG).map((item, index) => makeRow('product', item, index)),
    ...productCategories.filter(item => item.id !== fireguardCategory.id).map((item, index) => makeRow('product_category', item, index)),
    ...blogsData.map((item, index) => makeRow('blog', item, index)),
    ...faqsData.map((item, index) => makeRow('faq', item, index)),
  ];
  rows.push({ content_type: 'config', content_key: 'initialized', title: 'Initial content loaded', data: { initialized: true }, is_published: true, sort_order: 0 });
  return rows;
}

function makeTextFields(type, data) {
  return Object.fromEntries(fieldDefinitions[type].filter(field => field.kind === 'json' || field.kind === 'lines').map(field => {
    const value = data[field.key];
    return [field.key, field.kind === 'json' ? JSON.stringify(value ?? (field.key === 'specs' ? {} : []), null, 2) : (Array.isArray(value) ? value.join('\n') : '')];
  }));
}

export default function AdminPanel() {
  const { refreshSiteContent } = useSiteContent();
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(!firebaseConfigured);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [authorized, setAuthorized] = useState(null);
  const [rows, setRows] = useState([]);
  const [activeType, setActiveType] = useState('product');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const refreshRows = useCallback(async () => setRows(await readSiteContent({ admin: true })), []);

  useEffect(() => {
    if (!adminAuth) return undefined;
    let revision = 0;
    const unsubscribe = onIdTokenChanged(adminAuth, async user => {
      const current = ++revision;
      setSession(user);
      setAuthorized(null);
      setRows([]);
      setEditing(null);
      setError('');
      setAuthReady(true);
      if (!user) return;
      try {
        const { claims } = await getIdTokenResult(user);
        if (claims.admin !== true || claims.email_verified !== true) {
          throw new Error('This account does not have verified site admin access.');
        }
        const content = await readSiteContent({ admin: true });
        if (current !== revision) return;
        setRows(content);
        setAuthorized(true);
      } catch (denied) {
        if (current !== revision) return;
        setAuthorized(false);
        setError(denied.message);
      }
    });
    return () => { revision += 1; unsubscribe(); };
  }, []);

  const counts = useMemo(() => Object.fromEntries(contentTypes.map(type => [type.id, rows.filter(row => row.content_type === type.id).length])), [rows]);
  const visibleRows = useMemo(() => rows
    .filter(row => row.content_type === activeType)
    .filter(row => `${row.title} ${row.content_key}`.toLowerCase().includes(search.trim().toLowerCase())), [rows, activeType, search]);

  const signIn = async (event) => {
    event.preventDefault();
    setSigningIn('password');
    setError('');
    setNotice('');
    try {
      await signInWithEmailAndPassword(adminAuth, email.trim(), password);
      setPassword('');
    } catch (signInError) {
      if (signInError.code === 'auth/network-request-failed') {
        setError('Could not reach Firebase. Check your connection and try again.');
      } else {
        setError('Sign-in failed. Use your Firebase password or choose Reset password to set one.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithGoogle = async () => {
    setSigningIn('google');
    setError('');
    setNotice('');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(adminAuth, provider);
      setPassword('');
    } catch (signInError) {
      if (signInError.code === 'auth/popup-blocked') {
        setError('Allow pop-ups for this site and try Google sign-in again.');
      } else if (signInError.code !== 'auth/popup-closed-by-user') {
        setError('Google sign-in failed. Try again or sign in with your Firebase password.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const resetPassword = async () => {
    setNotice('');
    setError('');
    try {
      await sendPasswordResetEmail(adminAuth, email.trim());
      setNotice('If this email has an admin account, check its inbox for the reset link.');
    } catch (resetError) {
      if (resetError.code === 'auth/user-not-found') {
        setNotice('If this email has an admin account, check its inbox for the reset link.');
      } else {
        setError('Enter a valid email to request a password reset.');
      }
    }
  };

  const signOut = async () => {
    await firebaseSignOut(adminAuth);
    setEditing(null);
    setNotice('');
  };

  const importStarterContent = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const starterRows = makeStarterRows();
      await seedSiteContent(starterRows);
      await refreshRows();
      await refreshSiteContent();
      setNotice('Current products, categories, articles, and FAQs are now in Firestore.');
    } catch (importError) {
      setError(importError.message || 'Could not import the current site content.');
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (type, row = null) => {
    const data = row ? JSON.parse(JSON.stringify(row.data)) : JSON.parse(JSON.stringify(blankContent[type]));
    setEditing({
      type,
      originalKey: row?.content_key || null,
      data,
      textFields: makeTextFields(type, data),
      isPublished: row?.is_published ?? true,
      sortOrder: row?.sort_order ?? rows.filter(item => item.content_type === type).length,
    });
    setError('');
  };

  const setDataField = (key, value) => setEditing(current => ({ ...current, data: { ...current.data, [key]: value } }));
  const setTextField = (key, value) => setEditing(current => ({ ...current, textFields: { ...current.textFields, [key]: value } }));

  const uploadImage = async (fieldKey, file) => {
    if (!file || !adminAuth.currentUser) return;
    setBusy(true);
    setError('');
    try {
      setDataField(fieldKey, await uploadSiteImage(editing.type, file));
      setNotice('Image uploaded. Save the content record to publish the new image.');
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setBusy(false);
    }
  };

  const saveContent = async (event) => {
    event.preventDefault();
    const type = editing.type;
    const data = { ...editing.data };
    try {
      for (const field of fieldDefinitions[type]) {
        if (field.kind === 'json') data[field.key] = JSON.parse(editing.textFields[field.key] || (field.key === 'specs' ? '{}' : '[]'));
        if (field.kind === 'lines') data[field.key] = editing.textFields[field.key].split('\n').map(value => value.trim()).filter(Boolean);
      }
    } catch {
      setError('One of the JSON fields is invalid. Fix it before saving.');
      return;
    }
    for (const field of fieldDefinitions[type].filter(item => item.required)) {
      if (!String(data[field.key] ?? '').trim()) {
        setError(`${field.label} is required.`);
        return;
      }
    }

    const key = getIdentity(type, data);
    if (!key) {
      setError('Add a title, slug, question, or category name so this record has a URL key.');
      return;
    }
    if (type === 'faq' && !data.id) data.id = key;
    if ((type === 'product' || type === 'blog') && !data.id) data.id = key;
    if (type === 'product_category' && !data.id) data.id = key;
    const row = {
      content_type: type,
      content_key: key,
      title: getTitle(data),
      data,
      is_published: editing.isPublished,
      sort_order: Number(editing.sortOrder) || 0,
      updated_at: new Date().toISOString(),
    };

    setBusy(true);
    setError('');
    setNotice('');
    try {
      await saveSiteContent(row, editing.originalKey);
    } catch (saveError) {
      setError(saveError.message);
      return;
    } finally {
      setBusy(false);
    }
    setEditing(null);
    setNotice(`${contentTypes.find(item => item.id === type)?.singular} saved.`);
    await refreshRows();
    await refreshSiteContent();
  };

  const deleteContent = async (row) => {
    if (!window.confirm(`Delete “${row.title}”? This removes it from the public site.`)) return;
    setBusy(true);
    setError('');
    try {
      await deleteSiteContent(row);
    } catch (deleteError) {
      setError(deleteError.message);
      return;
    } finally {
      setBusy(false);
    }
    setNotice('Content deleted.');
    await refreshRows();
    await refreshSiteContent();
  };

  if (!firebaseConfigured) {
    return <div className="admin-setup-page">
      <div className="admin-setup-card">
        <div className="admin-brand-mark">OC</div>
        <p className="admin-eyebrow">OTTOCLICK CONTENT ADMIN</p>
        <h1>Content administration unavailable</h1>
        <p className="admin-muted">Configure Firebase for this deployment to enable sign-in.</p>
      </div>
    </div>;
  }

  if (!authReady || (session && authorized === null)) {
    return <div className="admin-setup-page"><div className="admin-setup-card"><p className="admin-muted">Checking admin session…</p></div></div>;
  }

  if (!session) {
    return <div className="admin-setup-page">
      <form className="admin-login-card" onSubmit={signIn}>
        <div className="admin-brand-mark">OC</div>
        <p className="admin-eyebrow">OTTOCLICK CONTENT ADMIN</p>
        <h1>Sign in</h1>
        <p className="admin-muted">Use the Google account or Firebase password associated with your admin access.</p>
        <button className="admin-google-button admin-secondary-button" type="button" disabled={Boolean(signingIn)} onClick={signInWithGoogle}>
          {signingIn === 'google' ? 'Opening Google…' : 'Continue with Google'}
        </button>
        <label>Email<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
        {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}
        {notice && <p role="status">{notice}</p>}
        <button className="admin-secondary-button" type="button" disabled={!email.trim() || signingIn} onClick={resetPassword}>Reset password</button>
        <button className="admin-primary-button" type="submit" disabled={Boolean(signingIn)}>{signingIn === 'password' ? 'Signing in…' : 'Sign in with password'}</button>
      </form>
    </div>;
  }

  if (!authorized) {
    return <div className="admin-setup-page">
      <div className="admin-setup-card">
        <div className="admin-brand-mark"><ShieldCheck size={21} /></div>
        <p className="admin-eyebrow">OTTOCLICK CONTENT ADMIN</p>
        <h1>Admin access required</h1>
        <p className="admin-muted">Sign in with an account that has verified site admin access.</p>
        {error && <div className="admin-alert admin-alert-error">{error}</div>}
        <button className="admin-secondary-button" type="button" onClick={signOut}><LogOut size={16} /> Sign out</button>
      </div>
    </div>;
  }

  const activeLabel = contentTypes.find(type => type.id === activeType)?.label;

  return <div className="admin-shell">
    <header className="admin-topbar">
      <a className="admin-wordmark" href="/">OTTO<span>CLICK</span><small>ADMIN</small></a>
      <div className="admin-topbar-actions">
        <span className="admin-connection"><i /> Firestore connected</span>
        <span className="admin-user-email">{session.email}</span>
        <button className="admin-icon-button" type="button" onClick={signOut} aria-label="Sign out"><LogOut size={18} /></button>
      </div>
    </header>

    <main className="admin-main">
      <div className="admin-page-heading">
        <div><p className="admin-eyebrow">SITE CONTENT</p><h1>Content manager</h1><p>Manage the products, categories, articles, and FAQs shown on the website.</p></div>
        <button className="admin-secondary-button" type="button" onClick={() => { refreshRows().catch(loadError => setError(loadError.message)); setNotice(''); }} disabled={busy}><RefreshCw size={16} /> Refresh</button>
      </div>

      {error && <div className="admin-alert admin-alert-error"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}
      {notice && <div className="admin-alert admin-alert-success"><Check size={16} /><span>{notice}</span></div>}

      {activeType !== 'orders' && rows.length === 0 && <section className="admin-import-card">
        <div><p className="admin-eyebrow">ONE-TIME SETUP</p><h2>Load your current site content</h2><p>This copies the existing 128 products, product categories, 8 articles, and 47 FAQs into your Firestore project. After import, the public website reads these records from Firestore.</p></div>
        <button className="admin-primary-button" type="button" onClick={importStarterContent} disabled={busy}>{busy ? 'Importing…' : 'Import current content'}</button>
      </section>}

      <div className="admin-content-layout">
        <nav className="admin-sidebar" aria-label="Admin sections">
          {contentTypes.map(type => <button key={type.id} className={activeType === type.id ? 'is-active' : ''} type="button" onClick={() => { setActiveType(type.id); setSearch(''); setEditing(null); }}><span>{type.label}</span><small>{counts[type.id] || 0}</small></button>)}
          <button className={activeType === 'orders' ? 'is-active' : ''} type="button" onClick={() => { setActiveType('orders'); setSearch(''); setEditing(null); }}>Orders</button>
        </nav>

        {activeType === 'orders' ? <AdminOrders session={session} /> : <section className="admin-records-panel">
          <div className="admin-record-toolbar">
            <div><h2>{activeLabel}</h2><span>{counts[activeType] || 0} records</span></div>
            <div className="admin-record-actions">
              <label className="admin-search"><Search size={16} /><input aria-label={`Search ${activeLabel}`} placeholder="Search content" value={search} onChange={event => setSearch(event.target.value)} /></label>
              <button className="admin-primary-button" type="button" onClick={() => openEditor(activeType)}><Plus size={17} /> Add {contentTypes.find(type => type.id === activeType)?.singular}</button>
            </div>
          </div>

          <div className="admin-record-list">
            {visibleRows.length === 0 ? <div className="admin-empty-state"><h3>No {activeLabel.toLowerCase()} yet</h3><p>Add a record here, or import the current site content to get started.</p></div> : visibleRows.map(row => (
              <article className="admin-record-row" key={`${row.content_type}-${row.content_key}`}>
                {row.data.image && <img className="admin-record-image" src={row.data.image} alt="" />}
                <div className="admin-record-copy"><h3>{row.title}</h3><p>{row.content_key}</p><div className="admin-record-meta"><span className={row.is_published ? 'admin-status-published' : 'admin-status-draft'}>{row.is_published ? 'Published' : 'Draft'}</span>{row.data.category && <span>{row.data.category}</span>}</div></div>
                <div className="admin-row-actions"><button className="admin-secondary-button" type="button" onClick={() => openEditor(activeType, row)}>Edit</button><button className="admin-icon-button admin-delete-button" type="button" aria-label={`Delete ${row.title}`} disabled={busy} onClick={() => deleteContent(row)}><Trash2 size={17} /></button></div>
              </article>
            ))}
          </div>
        </section>}
      </div>
    </main>

    {editing && <div className="admin-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setEditing(null); }}>
      <form className="admin-editor-modal" onSubmit={saveContent}>
        <header className="admin-editor-header"><div><p className="admin-eyebrow">{editing.originalKey ? 'EDIT' : 'NEW'} {contentTypes.find(type => type.id === editing.type)?.singular.toUpperCase()}</p><h2>{editing.originalKey ? 'Edit content' : 'Add content'}</h2></div><button type="button" className="admin-icon-button" aria-label="Close editor" onClick={() => setEditing(null)}><X size={20} /></button></header>
        <div className="admin-editor-fields">
          {fieldDefinitions[editing.type].map(field => <label className={`admin-field ${field.kind === 'textarea' || field.kind === 'json' || field.kind === 'lines' ? 'admin-field-wide' : ''}`} key={field.key}>
            <span>{field.label}{field.required && <b> *</b>}</span>
            {field.kind === 'checkbox' ? <input type="checkbox" checked={Boolean(editing.data[field.key])} onChange={event => setDataField(field.key, event.target.checked)} />
              : field.kind === 'textarea' ? <textarea rows={4} required={field.required} value={editing.data[field.key] || ''} onChange={event => setDataField(field.key, event.target.value)} />
                : field.kind === 'json' || field.kind === 'lines' ? <textarea rows={field.kind === 'json' ? 7 : 4} spellCheck={false} value={editing.textFields[field.key] || ''} onChange={event => setTextField(field.key, event.target.value)} />
                  : <>
                    <input type="text" required={field.required} value={editing.data[field.key] || ''} onChange={event => setDataField(field.key, event.target.value)} />
                    {field.kind === 'image' && <span className="admin-upload-control"><ImagePlus size={16} /><span>Upload to Firestore Storage</span><input type="file" accept="image/*" disabled={busy} onChange={event => uploadImage(field.key, event.target.files?.[0])} /></span>}
                  </>}
          </label>)}
          <label className="admin-field"><span>Display order</span><input type="number" value={editing.sortOrder} onChange={event => setEditing(current => ({ ...current, sortOrder: event.target.value }))} /></label>
          <label className="admin-publish-toggle"><input type="checkbox" checked={editing.isPublished} onChange={event => setEditing(current => ({ ...current, isPublished: event.target.checked }))} /><span>Published on the website</span></label>
        </div>
        <footer className="admin-editor-footer"><button className="admin-secondary-button" type="button" onClick={() => setEditing(null)}>Cancel</button><button className="admin-primary-button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save content'}</button></footer>
      </form>
    </div>}
  </div>;
}
