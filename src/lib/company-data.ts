import {
  getPeriodValue,
  instantForTagsAtDate,
  latestInstantForTags,
  latestPeriodEnd,
  seriesForTags,
  sumNullable,
  sumShareClassesAtDate,
} from './sec-data';
import type { CompanyData, CompanyFact, CompanyFactsPayload, SecUnit } from '../types/finance';

function firstPeriodItem(endDate: string, ...maps: Array<Map<string, SecUnit>>): SecUnit | null {
  for (const map of maps) {
    const item = map.get(endDate);
    if (item) return item;
  }
  return null;
}

export function buildCompanyData(payload: CompanyFactsPayload, ticker: string, cik: string, companyTitle: string, source = 'SEC Company Facts'): CompanyData {
    const gaap = (payload.facts?.['us-gaap'] || {}) as Record<string, CompanyFact>;
    const dei = (payload.facts?.dei || {}) as Record<string, CompanyFact>;

    const revenue = seriesForTags(gaap, [
      // Prefer the filed consolidated total to sales from customer contracts.
      // E.g. Walmart's total also includes membership and other income.
      'Revenues',
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'SalesRevenueNet',
      'SalesRevenueGoodsNet',
    ]);
    const operatingIncome = seriesForTags(gaap, ['OperatingIncomeLoss']);
    const netIncome = seriesForTags(gaap, ['NetIncomeLoss', 'ProfitLoss']);
    const operatingCashFlow = seriesForTags(gaap, [
      'NetCashProvidedByUsedInOperatingActivities',
    ]);
    const capex = seriesForTags(gaap, ['PaymentsToAcquirePropertyPlantAndEquipment']);
    const da = seriesForTags(gaap, [
      'DepreciationDepletionAndAmortization',
      'DepreciationDepletionAndAmortizationPropertyPlantAndEquipment',
      'Depreciation',
    ]);

    const revenuePeriodEnds = [...revenue.keys()]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    const fallbackPeriodEnds = [
      ...new Set([
        ...operatingIncome.keys(),
        ...netIncome.keys(),
        ...operatingCashFlow.keys(),
      ]),
    ]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

    const periodEnds = (revenuePeriodEnds.length ? revenuePeriodEnds : fallbackPeriodEnds).slice(-5);

    const financials = periodEnds.map((periodEnd) => {
      const rev = getPeriodValue(revenue, periodEnd);
      const op = getPeriodValue(operatingIncome, periodEnd);
      const ni = getPeriodValue(netIncome, periodEnd);
      const ocf = getPeriodValue(operatingCashFlow, periodEnd);
      const cx = getPeriodValue(capex, periodEnd);
      const depreciation = getPeriodValue(da, periodEnd);
      const period = firstPeriodItem(
        periodEnd,
        revenue,
        operatingIncome,
        netIncome,
        operatingCashFlow,
      );

      return {
        year: Number(periodEnd.slice(0, 4)),
        periodStart: period?.start || null,
        periodEnd,
        revenue: rev,
        operatingIncome: op,
        netIncome: ni,
        operatingCashFlow: ocf,
        capex: cx,
        depreciationAndAmortization: depreciation,
        freeCashFlow: ocf !== null && cx !== null ? ocf - cx : null,
        operatingMargin: rev && op !== null ? op / rev : null,
      };
    });

    const asOf = latestPeriodEnd(revenue, operatingIncome, netIncome, operatingCashFlow) ?? periodEnds.at(-1) ?? null;

    const cashItem = asOf
      ? instantForTagsAtDate(
          gaap,
          [
            'CashAndCashEquivalentsAtCarryingValue',
            'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents',
          ],
          asOf,
        )
      : null;

    const totalLongDebtItem = asOf
      ? instantForTagsAtDate(
          gaap,
          ['LongTermDebtAndFinanceLeaseObligations', 'LongTermDebt'],
          asOf,
        )
      : null;

    const debtCurrentItem = asOf
      ? instantForTagsAtDate(
          gaap,
          [
            'LongTermDebtAndFinanceLeaseObligationsCurrent',
            'LongTermDebtCurrent',
          ],
          asOf,
        )
      : null;

    const debtLongItem = asOf
      ? instantForTagsAtDate(
          gaap,
          ['LongTermDebtAndFinanceLeaseObligationsNoncurrent', 'LongTermDebtNoncurrent'],
          asOf,
        )
      : null;

    const shortTermBorrowingsItem = asOf
      ? instantForTagsAtDate(
          gaap,
          ['ShortTermBorrowings', 'CommercialPaper'],
          asOf,
        )
      : null;

    const longDebt = totalLongDebtItem?.val ??
      sumNullable(debtCurrentItem?.val ?? null, debtLongItem?.val ?? null);
    const debt = sumNullable(longDebt, shortTermBorrowingsItem?.val ?? null);

    let shares: number | null = null;
    let sharesAsOf: string | null = null;

    if (asOf) {
      const deiShares = instantForTagsAtDate(
        dei,
        ['EntityCommonStockSharesOutstanding'],
        asOf,
        ['shares'],
      );
      if (deiShares) {
        shares = deiShares.val;
        sharesAsOf = deiShares.end || asOf;
      } else {
        const classTotal = sumShareClassesAtDate(gaap.CommonStockSharesOutstanding, asOf);
        if (classTotal !== null) {
          shares = classTotal;
          sharesAsOf = asOf;
        }
      }
    }

    if (shares === null) {
      const latestDeiShares = latestInstantForTags(
        dei,
        ['EntityCommonStockSharesOutstanding'],
        ['shares'],
      );
      if (latestDeiShares) {
        shares = latestDeiShares.val;
        sharesAsOf = latestDeiShares.end || null;
      } else {
        const latestGaapShares = latestInstantForTags(
          gaap,
          ['CommonStockSharesOutstanding'],
          ['shares'],
        );
        if (latestGaapShares?.end) {
          shares =
            sumShareClassesAtDate(gaap.CommonStockSharesOutstanding, latestGaapShares.end) ??
            latestGaapShares.val;
          sharesAsOf = latestGaapShares.end;
        }
      }
    }

    return {
      ticker, cik, name: payload.entityName || companyTitle, financials,
      balanceSheet: { asOf, cash: cashItem?.val ?? null, debt, sharesOutstanding: shares, sharesAsOf }, source,
    };
}

export function importSecFacts(raw: string, ticker: string): CompanyData {
  if (raw.length > 32_000_000) throw new Error('Use an individual SEC Company Facts JSON file under 32 MB.');
  const symbol=ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) throw new Error('Enter the ticker that corresponds to this filing first.');
  const candidate: CompanyFactsPayload=JSON.parse(raw);
  const cik=String(candidate?.cik??'');
  if (!/^\d{1,10}$/.test(cik)||typeof candidate.entityName!=='string'||!candidate.entityName.trim()||!candidate.facts?.['us-gaap']) {
    throw new Error('This is not an individual SEC Company Facts JSON file with U.S. GAAP data.');
  }
  const company=buildCompanyData(candidate,symbol,cik.padStart(10,'0'),candidate.entityName,'Imported SEC Company Facts · ticker entered by analyst');
  if (!company.financials.some(row=>Number.isFinite(row.revenue))) throw new Error('The file does not contain usable annual revenue for the DCF.');
  return company;
}
