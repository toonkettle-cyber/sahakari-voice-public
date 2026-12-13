// Society C — Uttar Pradesh, Hindi. FICTIONAL society, members, phone numbers and PINs.
// Tier LITE: a different accounting package (a Hindi-language vendor) writes a nightly CSV export
// with its own column names and DD.MM.YYYY dates. Same bridge code as Society B, other column profile.
// Amounts in rupees. Loan outstanding = sanction − 4 EMIs already repaid.
// Every member has 5 loan rows: 1 disbursal + 4 repayments.
//
// nameMl holds the LOCAL-language name (Hindi here), as for A and B (Malayalam there).
// demoPin is the PIN each member "chose at the office" for the demo; it is not part of the export.

export const society = {
  societyId: 'C',
  nameMl: 'गोमती महिला बचत सहकारी समिति',
  nameEn: 'Gomti Mahila Bachat Sahkari Samiti',
  tier: 'LITE',
  state: 'Uttar Pradesh',
  lang: 'hi',
};

// C3001 (Kamla Devi, mother-in-law, feature phone) and C3002 (Pooja, her daughter-in-law)
// share one family phone. Feature phones: C3001, C3005, C3007.
export const SHARED_PHONE = '9415000101';

export const members = [
  { memberId: 'C3001', nameMl: 'कमला देवी', nameEn: 'Kamla Devi', phone: SHARED_PHONE, featurePhone: true, savings: 12400, sanction: 40000, emi: 2000, rate: 11, demoPin: '2719' },
  { memberId: 'C3002', nameMl: 'पूजा', nameEn: 'Pooja', phone: SHARED_PHONE, featurePhone: false, savings: 5600, sanction: 60000, emi: 2500, rate: 10.5, demoPin: '6148' },
  { memberId: 'C3003', nameMl: 'सुनीता', nameEn: 'Sunita', phone: '9415000102', featurePhone: false, savings: 21300, sanction: 30000, emi: 1500, rate: 9.5, demoPin: '3052' },
  { memberId: 'C3004', nameMl: 'गीता', nameEn: 'Geeta', phone: '9415000103', featurePhone: false, savings: 3800, sanction: 90000, emi: 3000, rate: 12, demoPin: '8461' },
  { memberId: 'C3005', nameMl: 'रेखा', nameEn: 'Rekha', phone: '9415000104', featurePhone: true, savings: 36200, sanction: 18000, emi: 1000, rate: 9, demoPin: '1937' },
  { memberId: 'C3006', nameMl: 'सरिता', nameEn: 'Sarita', phone: '9415000105', featurePhone: false, savings: 9100, sanction: 52000, emi: 2000, rate: 10.75, demoPin: '5524' },
  { memberId: 'C3007', nameMl: 'मीना', nameEn: 'Meena', phone: '9415000106', featurePhone: true, savings: 18700, sanction: 26000, emi: 1500, rate: 11.25, demoPin: '7380' },
  { memberId: 'C3008', nameMl: 'अनीता', nameEn: 'Anita', phone: '9415000107', featurePhone: false, savings: 14500, sanction: 80000, emi: 3000, rate: 10, demoPin: '4605' },
  { memberId: 'C3009', nameMl: 'शबनम', nameEn: 'Shabnam', phone: '9415000108', featurePhone: false, savings: 2300, sanction: 15000, emi: 1000, rate: 9.75, demoPin: '3291' },
  { memberId: 'C3010', nameMl: 'उर्मिला', nameEn: 'Urmila', phone: '9415000109', featurePhone: false, savings: 31000, sanction: 70000, emi: 2500, rate: 11.5, demoPin: '9813' },
];

// Export date format is DD.MM.YYYY (A uses DD/MM/YYYY, B uses DD-MM-YYYY).
export const DISBURSAL_DATE = '20.07.2026';
export const REPAYMENT_DATES = ['20.08.2026', '20.09.2026', '20.10.2026', '20.11.2026'];
export const NEXT_DUE = '20.12.2026';
