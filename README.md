# Microville

A class economy for an elementary social studies methods course. Each student has a bank account that handles pay, savings, interest, purchases and shares. Groups run small businesses. Credits are separate from course grades.

**Site:** https://curbyalexander-lang.github.io/microville/

## Running a Tuesday

1. Sign in as the instructor and choose **Bank day**, then **Open the bank**.
2. Untick anyone absent and press the **Pay** button. Interest is added at the same time once savings are on.
3. Leave the page open during class. It settles student requests as they arrive. If it closes, requests wait and are settled when you open it again.
4. Mark purchases as delivered under **Store**. After a sales day, use **Businesses**, then **Settle and pay investors**.
5. Close the bank, or let it close by itself at midnight.

**Settings and export** turns on each part of the economy when the plan reaches it, changes any amount, and downloads files for grading.

## Instructors, the outline and the demo class

- The first instructor account owns the site. Under **Settings and export**, the owner can add other instructors, such as a TA, and remove their access. Other instructors can do everything else.
- **Outline** shows the week-by-week teaching plan to instructors only. It is loaded once from a private file into the database. Never commit that file: everything in this repository and on the site can be read by students.
- The **demo class** has 19 invented students and no class code. Open the bank for any week, act as any student, have the others take a turn, or start over from any week. All instructors share the one demo class.

## How the rules of the economy work

- Pay, prices, interest, item costs, share price and class tax can all be changed.
- Savings earn 1 credit for every full 10 saved. A deposit starts earning the following week.
- An absent student earns no pay, but their savings and shares carry on.
- After a sales day, item costs and tax come out of sales. Half of any profit is divided equally among the shares that people own, in whole credits. The business keeps the rest.
- Students can sell shares back to a business at the current price, if the business has the credits.

## Privacy

The app stores nicknames, never real names or email addresses for students. Keep your own list of who is who somewhere else. Nothing in this repository is secret: the Firebase settings are meant to be public, and `firestore.rules` protects the data. Only instructor accounts can change credits.

The Newsfeed and Photo Album follow the class jobs. Whoever has the News reporter or Archivist job on the Students tab can edit that page, and loses the right when the job moves on. Instructors can always edit both. Photos are made smaller in the browser, which also removes location details, and are kept in Firestore where only the class can see them.

If you change `firestore.rules`, paste the new version into the Firebase console (Firestore, then Rules) and publish it. Nothing here does that for you.

## For developers

The source is in `web/`. GitHub Pages serves the built site from the top level of `main`, so after a change run `npm run build` and commit `index.html` and `assets/` too.

`npm install`, then `npm run dev`. Tests need Java 25 and use a local copy of Firebase, never the real one: `npm test` checks the economy and the security rules, and `npm run test:e2e` runs a full class with 19 browsers, and `npm run test:e2e-staff` covers the TA account, outline and demo class (both need Playwright).
