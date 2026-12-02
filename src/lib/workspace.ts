import type { AssumptionKey, Assumptions, AssumptionSources, CompanyData, DcfResult } from '../types/finance';

export type MemoState = { thesis: string; catalysts: string; risks: string };
export const EMPTY_MEMO: MemoState = Object.freeze({ thesis: '', catalysts: '', risks: '' });
export const CASES = ['Base', 'Bear', 'Bull'] as const;
export type Case = typeof CASES[number];
export type Scenario = { assumptions: Assumptions; sources: AssumptionSources };
export type ResearchDraft = { version: 1; cik: string; ticker: string; memo: MemoState; cases: Record<Case, Scenario> };
export const DRAFT_PREFIX = 'caldun.research.v1.';
const KEYS: AssumptionKey[] = ['growth','margin','tax','da','capex','nwc','wacc','terminal'];
const SOURCE_NAMES = ['derived','derived-adjusted','default','analyst'];

function object(x: unknown): x is Record<string, unknown> { return typeof x === 'object' && x !== null && !Array.isArray(x); }
function finite(x: unknown): x is number { return typeof x === 'number' && Number.isFinite(x); }

export function initialCases(base: Scenario): Record<Case, Scenario> {
  return Object.fromEntries(CASES.map(c => [c, { assumptions: { ...base.assumptions }, sources: { ...base.sources } }])) as Record<Case,Scenario>;
}

export function parseDraft(raw: string, cik: string, ticker: string): ResearchDraft | null {
  let d: unknown;
  try { d = JSON.parse(raw); } catch { return null; }
  if (!object(d) || d.version !== 1 || d.cik !== cik || d.ticker !== ticker || !object(d.memo) || !object(d.cases)) return null;
  const memo = d.memo;
  if (['thesis','catalysts','risks'].some(key => typeof memo[key] !== 'string' || (memo[key] as string).length > 20_000)) return null;
  for (const key of CASES) {
    const c = d.cases[key];
    if (!object(c) || !object(c.assumptions) || !object(c.sources)) return null;
    const {assumptions,sources}=c;
    if (KEYS.some(k => !finite(assumptions[k]) || Math.abs(assumptions[k] as number)>100 || !SOURCE_NAMES.includes(String(sources[k])))) return null;
  }
  return d as ResearchDraft;
}

export function csvCell(x: string | number | null | undefined): string {
  if (x == null) return '';
  if (typeof x === 'number') return finite(x) ? String(x) : '';
  const safe = /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(x) ? "'" + x : x;
  return '"' + safe.replace(/"/g,'""') + '"';
}

export function researchCsv(company: CompanyData, draft: ResearchDraft, values: Record<Case,DcfResult>): string {
  const rows: (string | number | null | undefined)[][] = [
    ['Company', company.name, company.ticker, company.cik],
    ['Source',company.source,'USD unless noted'],
    [],
    ['Reported annual periods','Period start','Period end','Revenue','Operating income','Net income','Operating cash flow','CapEx','D&A','CFO less CapEx (calculated)'],
    ...company.financials.map(row=>['',row.periodStart,row.periodEnd,row.revenue,row.operatingIncome,row.netIncome,row.operatingCashFlow,row.capex,row.depreciationAndAmortization,row.freeCashFlow]),
    [],
    ['Equity bridge','Cash and debt as of','Cash','Debt','Shares outstanding','Shares as of'],
    ['',company.balanceSheet.asOf,company.balanceSheet.cash,company.balanceSheet.debt,company.balanceSheet.sharesOutstanding,company.balanceSheet.sharesAsOf],
    [],
    ['Scenario','Input','Percent','Input source'],
  ];
  for (const c of CASES) for (const key of KEYS) rows.push([c,key,draft.cases[c].assumptions[key],draft.cases[c].sources[key]]);
  rows.push([],['Modeled scenario','Enterprise value','Equity value','Implied value/share','Model error','Missing equity bridge']);
  for (const c of CASES) {
    const v = values[c];
    rows.push([c,v.ev,v.equity,v.perShare,v.error?.message,v.missingEquityBridge?.join(', ')]);
  }
  rows.push([],['Modeled scenario','Year','Revenue','EBIT','NOPAT','D&A','CapEx','Change in NWC','Unlevered FCF']);
  for (const c of CASES) for (const row of values[c].fc) rows.push([c,row.year,row.revenue,row.ebit,row.nopat,row.da,row.capex,row.nwc,row.ufcf]);
  rows.push([],['Memo','Analyst input'],['Thesis',draft.memo.thesis],['Catalysts',draft.memo.catalysts],['Risks',draft.memo.risks]);
  return rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
