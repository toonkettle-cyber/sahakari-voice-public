// Society A — fictional members. Tier STANDARD, legacy SQL database.
// Amounts in rupees. Loan outstanding = sanction − 4 EMIs already repaid.
// Every member has 5 loan ledger rows: 1 disbursal + 4 repayments.
//
// demoPin is the PIN each member "chose at the office" for the demo. It is NOT written to the
// legacy DB; build step 6 hashes it into phone_links at enrollment.

export const society = {
  societyId: 'A',
  nameMl: 'നിള വനിതാ സഹകരണ സംഘം',
  nameEn: 'Nila Vanitha Co-operative Society',
  tier: 'STANDARD',
};

// A1001 (Lakshmi) and A1002 (Ammini, her mother-in-law) share one family phone.
// Ammini is a feature-phone member. Feature phones: A1002, A1006, A1009.
export const SHARED_PHONE = '9847012041';

export const members = [
  { memberId: 'A1001', nameMl: 'ലക്ഷ്മി', nameEn: 'Lakshmi', phone: SHARED_PHONE, featurePhone: false, savings: 18500, sanction: 60000, emi: 2500, rate: 10.5, demoPin: '4826' },
  { memberId: 'A1002', nameMl: 'അമ്മിണി', nameEn: 'Ammini', phone: SHARED_PHONE, featurePhone: true, savings: 32000, sanction: 30000, emi: 1500, rate: 9.5, demoPin: '1357' },
  { memberId: 'A1003', nameMl: 'സരസ്വതി', nameEn: 'Saraswathi', phone: '9847023310', featurePhone: false, savings: 7400, sanction: 100000, emi: 3000, rate: 11, demoPin: '7314' },
  { memberId: 'A1004', nameMl: 'ഫാത്തിമ', nameEn: 'Fathima', phone: '9847034425', featurePhone: false, savings: 25600, sanction: 40000, emi: 2000, rate: 10, demoPin: '6093' },
  { memberId: 'A1005', nameMl: 'മേരി', nameEn: 'Mary', phone: '9847045536', featurePhone: false, savings: 2350, sanction: 22000, emi: 1000, rate: 12, demoPin: '3742' },
  { memberId: 'A1006', nameMl: 'ശാന്ത', nameEn: 'Shantha', phone: '9847056647', featurePhone: true, savings: 39800, sanction: 80000, emi: 2500, rate: 9, demoPin: '8251' },
  { memberId: 'A1007', nameMl: 'സുലോചന', nameEn: 'Sulochana', phone: '9847067758', featurePhone: false, savings: 12100, sanction: 50000, emi: 2000, rate: 11.5, demoPin: '5168' },
  { memberId: 'A1008', nameMl: 'റസിയ', nameEn: 'Rasiya', phone: '9847078869', featurePhone: false, savings: 5600, sanction: 18000, emi: 2000, rate: 10, demoPin: '9407' },
  { memberId: 'A1009', nameMl: 'ഗീത', nameEn: 'Geetha', phone: '9847089970', featurePhone: true, savings: 21000, sanction: 104000, emi: 3500, rate: 9.75, demoPin: '2735' },
  { memberId: 'A1010', nameMl: 'ബിന്ദു', nameEn: 'Bindu', phone: '9847090081', featurePhone: false, savings: 9900, sanction: 65000, emi: 2500, rate: 10.25, demoPin: '6619' },
];

// Ledger calendar shared by all members (legacy date format DD/MM/YYYY).
export const DISBURSAL_DATE = '20/07/2026';
export const REPAYMENT_DATES = ['20/08/2026', '20/09/2026', '20/10/2026', '20/11/2026'];
export const NEXT_DUE = '20/12/2026';
