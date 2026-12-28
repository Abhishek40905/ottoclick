# Ottoclick website

React and Vite storefront for Ottoclick automation products and services.

## Run locally

```sh
npm install
npm run dev
```

## Firebase staging

The Vercel build serves the React storefront. Firebase provides sign-in, content, media, checkout and enquiries. See [FIREBASE_MIGRATION.md](FIREBASE_MIGRATION.md) for the staging configuration, data import and verification steps.

## Checks

~~~sh
npm run lint
npm run build:vercel
~~~
