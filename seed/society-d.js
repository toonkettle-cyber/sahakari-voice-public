// Society D — Bengaluru, English. FICTIONAL society, members, phone numbers and PINs.
// An urban women's credit co-operative whose members prefer English (mixed-language city): every
// answer, prompt and voice is English only. Tier LITE: the office PC's accounting package writes the
// same nightly CSV export as Society B ("standard" column profile), dates DD-MM-YYYY.
// Amounts in rupees. Loan outstanding = sanction − 4 EMIs already repaid.
//
// nameMl holds the LOCAL-language name, which for this society is English, as is nameEn.
// demoPin is the PIN each member "chose at the office" for the demo; it is not part of the export.

export const society = {
  societyId: 'D',
  nameMl: 'Cauvery Women’s Co-operative Credit Society',
  nameEn: 'Cauvery Women’s Co-operative Credit Society',
  tier: 'LITE',
  state: 'Karnataka',
  lang: 'en',
};

// D4001 (Mary, mother) and D4002 (Priya, her daughter) share one family phone. Feature phones: D4001, D4006.
export const SHARED_PHONE = '9845000401';

export const members = [
  { memberId: 'D4001', nameMl: 'Mary', nameEn: 'Mary', phone: SHARED_PHONE, featurePhone: true, savings: 18400, sanction: 50000, emi: 2500, rate: 10.5, demoPin: '4127' },
  { memberId: 'D4002', nameMl: 'Priya', nameEn: 'Priya', phone: SHARED_PHONE, featurePhone: false, savings: 7200, sanction: 80000, emi: 3000, rate: 11, demoPin: '6083' },
  { memberId: 'D4003', nameMl: 'Asha', nameEn: 'Asha', phone: '9845000402', featurePhone: false, savings: 25600, sanction: 40000, emi: 2000, rate: 9.5, demoPin: '3591' },
  { memberId: 'D4004', nameMl: 'Farida', nameEn: 'Farida', phone: '9845000403', featurePhone: false, savings: 4100, sanction: 100000, emi: 4000, rate: 12, demoPin: '8246' },
  { memberId: 'D4005', nameMl: 'Lalitha', nameEn: 'Lalitha', phone: '9845000404', featurePhone: false, savings: 31200, sanction: 30000, emi: 1500, rate: 9, demoPin: '1758' },
  { memberId: 'D4006', nameMl: 'Grace', nameEn: 'Grace', phone: '9845000405', featurePhone: true, savings: 9800, sanction: 60000, emi: 2500, rate: 10.75, demoPin: '5392' },
  { memberId: 'D4007', nameMl: 'Nandini', nameEn: 'Nandini', phone: '9845000406', featurePhone: false, savings: 15500, sanction: 36000, emi: 1500, rate: 11.25, demoPin: '7614' },
  { memberId: 'D4008', nameMl: 'Shirin', nameEn: 'Shirin', phone: '9845000407', featurePhone: false, savings: 12000, sanction: 70000, emi: 3000, rate: 10, demoPin: '4970' },
];

// Export date format DD-MM-YYYY, as Society B's package.
export const DISBURSAL_DATE = '20-07-2026';
export const REPAYMENT_DATES = ['20-08-2026', '20-09-2026', '20-10-2026', '20-11-2026'];
export const NEXT_DUE = '20-12-2026';
