// The 13 Tuesdays from the economy plan.
export const WEEKS = [
  { n: 1, date: '2027-01-26', grade: 'K', idea: 'Needs, wants and jobs', prompt: 'People have jobs because…' },
  { n: 2, date: '2027-02-02', grade: '1', idea: 'Goods, services and markets', prompt: 'What did credits make easier than barter?' },
  { n: 3, date: '2027-02-09', grade: '1', idea: 'We can’t have everything', prompt: 'I chose… so I gave up…' },
  { n: 4, date: '2027-02-16', grade: '2', idea: 'Earn, spend or save', prompt: 'How did you divide today’s pay, and why?' },
  { n: 5, date: '2027-02-23', grade: '2', idea: 'Producers and consumers', prompt: 'Name one thing you produced today and one thing you consumed.' },
  { n: 6, date: '2027-03-02', grade: '3', idea: 'Budgets, scarcity and price', prompt: 'Why did the price change in the second auction?' },
  { n: 7, date: '2027-03-09', grade: '3', idea: 'Cost, price and profit', prompt: 'How does your business’s price lead to a profit?' },
  { n: 8, date: '2027-03-23', grade: '4', idea: 'Free enterprise', prompt: 'Who benefited today from having choices?' },
  { n: 9, date: '2027-03-30', grade: '4', idea: 'Place shapes work', prompt: 'How did geography decide which region had the easiest time?' },
  { n: 10, date: '2027-04-06', grade: '5', idea: 'Specialization', prompt: 'What was gained on the assembly line, and what was lost?' },
  { n: 11, date: '2027-04-13', grade: '5', idea: 'Supply and demand across an economy', prompt: 'How did the news card reach one buyer, one seller or one investor?' },
  { n: 12, date: '2027-04-20', grade: '6', idea: 'Factors of production and trade', prompt: 'Which shortage stopped production, and who depended on whom?' },
  { n: 13, date: '2027-04-27', grade: '6', idea: 'Economic systems and ethics', prompt: 'Which system changed your choices most, and how?' },
];
export const FINAL = {
  n: 14, date: '2027-04-27', idea: 'Final explanation',
  prompt: 'Explain one decision you made this semester. Use your own account history as evidence.',
};
export const NO_CLASS = ['2027-03-16'];

export const JOBS = [
  { name: 'Banker', people: 3, well: 'Balances checked and correct' },
  { name: 'Store clerk', people: 2, well: 'Purchases recorded, privileges delivered' },
  { name: 'Materials manager', people: 4, well: 'Supplies out and back on time' },
  { name: 'Room crew', people: 4, well: 'Room ready and reset' },
  { name: 'News reporter', people: 2, well: 'One current event shared accurately' },
  { name: 'Archivist', people: 2, well: 'Photos and by-laws versions saved' },
  { name: 'Greeter', people: 1, well: 'Absent classmates caught up' },
  { name: 'Timekeeper', people: 1, well: 'Each step ends on time' },
];

// These two jobs unlock editing. firestore.rules checks the same names.
export const REPORTER = 'News reporter';
export const ARCHIVIST = 'Archivist';

export const STORE = [
  ['Choose your seat for the day', 5],
  ['Pick the music before class', 5],
  ['Write the opening question for the day', 8],
  ['Swap class jobs for a week', 8],
  ['Choose your group’s presentation slot', 10],
  ['Use the instructor’s chair for a class', 10],
  ['Name something in the classroom', 15],
  ['Choose the break activity for the class', 20],
].map(([name, price], i) => ({ id: 's' + (i + 1), name, price, left: null }));

export const SETTINGS = {
  pay: 10, start: 10, interestPer: 10, unitCost: 2, sharePrice: 5, shareCount: 10, taxPercent: 0,
  fundName: 'Class held outside', fundGoal: 100,
  marketOn: false, storeOn: false, savingsOn: false, businessOn: false, sharesOn: false,
};

// What each switch turns on, and when the plan calls for it.
export const SWITCHES = [
  ['marketOn', 'Pay a classmate', 'Week 2, February 2'],
  ['storeOn', 'Privileges store and class fund', 'Week 3, February 9'],
  ['savingsOn', 'Savings accounts', 'Week 4, February 16'],
  ['businessOn', 'Group businesses', 'Week 7, March 9'],
  ['sharesOn', 'Shares', 'Week 7, March 9'],
];

const OPENS = { marketOn: 2, storeOn: 3, savingsOn: 4, businessOn: 7, sharesOn: 7 };
export const switchesFor = (week) => Object.fromEntries(Object.entries(OPENS).filter(([, w]) => week >= w).map(([k]) => [k, true]));

export const pad = (n) => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isTuesday = (d = new Date()) => d.getDay() === 2;
export const niceDate = (iso) => iso
  ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
export const currentWeek = (iso = today()) => [...WEEKS].reverse().find((w) => w.date <= iso) || WEEKS[0];
