// Which data the app runs on, fixed at build time by VITE_DATA_MODE.
//
//   sample (the default): built-in sample data. No API, no network calls, no
//     sign-in. This is the hosted demo, and what `npm run dev` gives you.
//   live: the card API (../../card-api) with its seeded demo accounts. The
//     local Docker stack (`docker compose up --build` in code/) builds the app
//     this way.
//
// Any value other than "live" means sample, so a build without the variable
// can never call an API.
export const SAMPLE_DATA: boolean = import.meta.env.VITE_DATA_MODE !== "live";
