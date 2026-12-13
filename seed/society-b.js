// Society B — fictional members. Tier LITE: the society runs a file-based accounting
// package on its office PC, which writes a nightly CSV export (members.csv + loans.csv).
// Amounts in rupees. Loan outstanding = sanction − 4 EMIs already repaid.
// Every member has 5 loan rows: 1 disbursal + 4 repayments.
//
// demoPin is the PIN each member "chose at the office" for the demo. It is NOT part of the
// legacy export; build step 6 hashes it into phone_links at enrollment.

export const society = {
  societyId: 'B',
  nameMl: 'പെരിയാർ മഹിളാ സഹകരണ സംഘം',
  nameEn: 'Periyar Mahila Co-operative Society',
  tier: 'LITE',
};

// B2001 (Janaki, mother-in-law, feature phone) and B2002 (Ramya, her daughter-in-law)
// share one family phone. Feature phones: B2001, B2005, B2007.
export const SHARED_PHONE = '9846112233';

export const members = [
  { memberId: 'B2001', nameMl: 'ജാനകി', nameEn: 'Janaki', phone: SHARED_PHONE, featurePhone: true, savings: 27500, sanction: 45000, emi: 2000, rate: 10, demoPin: '3817' },
  { memberId: 'B2002', nameMl: 'രമ്യ', nameEn: 'Ramya', phone: SHARED_PHONE, featurePhone: false, savings: 6200, sanction: 75000, emi: 2500, rate: 11, demoPin: '5290' },
  { memberId: 'B2003', nameMl: 'സുമതി', nameEn: 'Sumathi', phone: '9846223344', featurePhone: false, savings: 14300, sanction: 30000, emi: 1500, rate: 9.5, demoPin: '1468' },
  { memberId: 'B2004', nameMl: 'ആയിഷ', nameEn: 'Ayisha', phone: '9846334455', featurePhone: false, savings: 3100, sanction: 110000, emi: 3000, rate: 12, demoPin: '7702' },
  { memberId: 'B2005', nameMl: 'ലീല', nameEn: 'Leela', phone: '9846445566', featurePhone: true, savings: 38900, sanction: 20000, emi: 1000, rate: 9, demoPin: '2604' },
  { memberId: 'B2006', nameMl: 'ഷീബ', nameEn: 'Sheeba', phone: '9846556677', featurePhone: false, savings: 9750, sanction: 58000, emi: 2500, rate: 10.75, demoPin: '6135' },
  { memberId: 'B2007', nameMl: 'ഓമന', nameEn: 'Omana', phone: '9846667788', featurePhone: true, savings: 21400, sanction: 26000, emi: 1500, rate: 11.25, demoPin: '4459' },
  { memberId: 'B2008', nameMl: 'ഷൈനി', nameEn: 'Shiny', phone: '9846778899', featurePhone: false, savings: 16800, sanction: 88000, emi: 3000, rate: 10.5, demoPin: '8023' },
  { memberId: 'B2009', nameMl: 'സൗമ്യ', nameEn: 'Soumya', phone: '9846889900', featurePhone: false, savings: 2450, sanction: 14000, emi: 1000, rate: 9.75, demoPin: '3376' },
  { memberId: 'B2010', nameMl: 'ഖദീജ', nameEn: 'Khadeeja', phone: '9846990011', featurePhone: false, savings: 33300, sanction: 64000, emi: 2000, rate: 11.5, demoPin: '9148' },
];

// Export date format is DD-MM-YYYY (different from Society A's DD/MM/YYYY on purpose).
export const DISBURSAL_DATE = '05-07-2026';
export const REPAYMENT_DATES = ['05-08-2026', '05-09-2026', '05-10-2026', '05-11-2026'];
export const NEXT_DUE = '05-12-2026';
