# CALDUN

CALDUN is an investment research workspace that turns a public-company ticker into a structured path from SEC filing data to forecast, DCF valuation, sensitivity analysis, and an analyst memo.

## Production

- https://caldun.netlify.app
- Production deploys are validated with live ticker smoke tests before being treated as healthy.
- A deployment is not considered healthy while its real-ticker smoke tests are failing.
- Analyst-model correctness changes must pass typecheck, regression tests, and a production build before commit.
- External data transport failures remain open until real-company requests succeed in the deployed environment.

## Stack

- Next.js 16 App Router
- React
- TypeScript (strict mode)
- SEC Company Facts API
- Netlify / OpenNext deployment

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Then open `http://localhost:3000`.

## Required environment variable

`SEC_USER_AGENT` is required for SEC requests. Use a descriptive application name and a monitored contact email.

```bash
SEC_USER_AGENT="CALDUN Research your-email@example.com"
```

## Quality checks

```bash
npm run typecheck
npm test
npm run build
```

The financial-data selection and DCF engine are kept outside React so they can be tested independently from the interface.

## Analyst workflow

- Load SEC annual fundamentals by ticker. If the live lookup is unavailable, enter the ticker and import an individual SEC Company Facts JSON file. The import is processed in your browser and identifies the file’s issuer and CIK. The typed ticker is not verified from the file.
- Change the selected scenario in the workspace, edit its assumptions in Forecast, and compare Base, Bear, and Bull in Valuation. Cases start from the same seeded inputs; no case is represented as a prediction.
- Scenario assumptions and memo text are saved in this browser for each issuer/ticker. Export research as CSV to take the filing data, inputs, outputs and memo with you. This is not synchronized account storage.
- A healthy release needs successful real-ticker tests on Netlify. A ready deployment, locally imported filing, or local test pass does not prove hosted SEC connectivity.

### Netlify SEC transport

Configure `SEC_USER_AGENT` for the Functions runtime with an application name and monitored contact. Configure a new, randomly generated `SEC_BRIDGE_TOKEN` as a **secret** in Functions, for the intended Netlify deploy context. Never put this value in GitHub source, browser code, or a public log. The Next API and the Edge Function both read that context’s one value.

Each Netlify build pins the SEC bridge to the project’s own immutable deploy origin, rather than borrowing the currently published production bridge. The bridge response is private and not cacheable; normalized public facts are cached on the public API. A ready preview without runtime variables does **not** establish SEC connectivity. Verify the deploy commit and real annual filings for AAPL, MSFT and WMT before promoting. If SEC declines access, do not retry that denial; the local JSON importer remains available.

After changing Netlify runtime variables, redeploy the intended context before checking `/api/health` and real ticker requests. Previously built deploy permalinks may still use the old configuration.
