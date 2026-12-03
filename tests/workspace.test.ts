import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ASSUMPTIONS, dcf } from '../src/lib/model';
import { importSecFacts } from '../src/lib/company-data';
import { csvCell, initialCases, parseDraft, researchCsv, type ResearchDraft } from '../src/lib/workspace';

const sources = { growth:'default', margin:'default', tax:'default', da:'default', capex:'default', nwc:'default', wacc:'default', terminal:'default' } as const;
const sample = importSecFacts(JSON.stringify({cik:123,entityName:'Example test issuer',facts:{'us-gaap':{Revenues:{units:{USD:[{start:'2024-01-01',end:'2024-12-31',val:100,fp:'FY',form:'10-K',filed:'2025-02-12'}]}}}}}), 'TST');

test('imports a local SEC Company Facts export, identifies its provenance and preserves absent values',()=>{
  assert.equal(sample.cik,'0000000123');
  assert.equal(sample.financials[0]?.revenue,100);
  assert.equal(sample.balanceSheet.debt,null);
  assert.match(sample.source,/Imported SEC/);
  assert.throws(()=>importSecFacts('{"cik":123}','TST'), /not an individual SEC/);
  assert.throws(()=>importSecFacts('{}','bad input'), /ticker/);
});

test('saved scenarios are independent; invalid and mismatched drafts do not load',()=>{
  const cases=initialCases({assumptions:DEFAULT_ASSUMPTIONS,sources});
  cases.Bear.assumptions.growth=-5;
  assert.equal(cases.Base.assumptions.growth,DEFAULT_ASSUMPTIONS.growth);
  const draft:ResearchDraft={version:1,cik:sample.cik,ticker:sample.ticker,cases,memo:{thesis:'text',catalysts:'',risks:''}};
  const raw=JSON.stringify(draft);
  assert.equal(parseDraft(raw,sample.cik,sample.ticker)?.cases.Bear.assumptions.growth,-5);
  assert.equal(parseDraft(raw,sample.cik,'NOTIT'),null);
  assert.equal(parseDraft('invalid',sample.cik,sample.ticker),null);
  assert.equal(parseDraft(raw.replace('"version":1','"version":2'),sample.cik,sample.ticker),null);
});

test('the CSV preserves missing values and prevents execution of spreadsheet formulas in plain text',()=>{
  assert.equal(csvCell(-5),'-5');
  assert.equal(csvCell(null),'');
  assert.equal(csvCell('=1+1'),'"\'=1+1"');
  assert.equal(csvCell('a,"b"'),'"a,""b"""');
  const cases=initialCases({assumptions:DEFAULT_ASSUMPTIONS,sources});
  const v=dcf({...sample,assumptions:DEFAULT_ASSUMPTIONS});
  const draft:ResearchDraft={version:1,cik:sample.cik,ticker:sample.ticker,cases,memo:{thesis:'=1+1',catalysts:'',risks:''}};
  const csv=researchCsv(sample,draft,{Base:v,Bear:v,Bull:v});
  assert.match(csv,/Imported SEC Company Facts/);
  assert.match(csv,/Missing equity bridge/);
  assert.match(csv,/"cash, debt"/);
  assert.match(csv,/"'=1\+1"/);
});

test('the SEC bridge uses only an immutable Caldun deploy origin or configured production', async()=>{
  const {netlifyOrigin}=await import('../src/lib/netlify-origin');
  const primary='https://caldun.netlify.app';
  const preview='https://6b109b8cdec074f6869e1f7c--caldun.netlify.app';
  assert.equal(netlifyOrigin(preview,primary),preview);
  assert.equal(netlifyOrigin(undefined,primary),primary);
  assert.equal(netlifyOrigin('https://6b109b8cdec074f6869e1f7c--other.netlify.app',primary),null);
  assert.equal(netlifyOrigin(preview+'.example.com',primary),null);
  assert.equal(netlifyOrigin('http://'+preview.slice(8),primary),null);
  assert.equal(netlifyOrigin(preview),null);
});

test('prefers filed total revenue to net sales and falls back to contract revenue when no total exists', () => {
  const walmart2026 = {start:'2025-02-01',end:'2026-01-31',fp:'FY',form:'10-K',filed:'2026-03-13'};
  const walmart2025 = {...walmart2026,start:'2024-02-01',end:'2025-01-31'};
  const walmart = importSecFacts(JSON.stringify({
    cik:104169,entityName:'Walmart Inc.',facts:{'us-gaap':{
      Revenues:{units:{USD:[{...walmart2026,val:713_163_000_000}]}},
      RevenueFromContractWithCustomerExcludingAssessedTax:{units:{USD:[
        {...walmart2025,val:674_538_000_000},
        {...walmart2026,val:706_413_000_000},
      ]}},
    }},
  }), 'WMT');
  assert.equal(walmart.financials.find(row => row.periodEnd === '2026-01-31')?.revenue,713_163_000_000);
  assert.equal(walmart.financials.find(row => row.periodEnd === '2025-01-31')?.revenue,674_538_000_000);
});
