# Dead Man's Wish

A dead man's switch you run yourself, in your own Google account. Write a few messages, each with its own list of recipients and its own interval. The script emails you on the check-in days. If you don't check in, each message goes to its recipients on its last day. Nothing is posted on a webpage.

This is not a legal will, and it cannot send mail if Google has already locked or deleted the account. A missed check-in is enough for the emails to go out. There is no second person confirming anything.

## Set it up

Use a personal Google account. You do not need a terminal, a secret, or a second file.

1. Open [DeadMansWish.gs](DeadMansWish.gs), select all of it, and copy. At [script.google.com](https://script.google.com/), create a project, replace everything in `Code.gs` with what you copied, and save.
2. Choose **Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Only myself**. Deploy.
3. When Google asks for permission, allow two things: **send email as you**, and **manage this script's triggers** so the hourly check can run while you are away. It does not ask to read your inbox, Drive, or Docs.
4. Open the web app URL (the `/exec` link, not the editor's `/dev` link). Write your email, the recipients, and an interval such as `15, 30, 60`. Save. Safe mode starts on, so a missed deadline emails you instead of the recipients.
5. Press **Email me a preview** and read what arrives. When it looks right, choose **Send to the recipients**, save again, and leave the tab. Check-in reminders include a link back to this page. You have to be signed in to this Google account to press **I'm OK**.

To change the code later, paste the new `DeadMansWish.gs` over `Code.gs`, save, then **Deploy → Manage deployments → Edit → New version → Deploy**.

If you deployed the older version (verifier, public page, Google Doc import), copy any text you care about out of the Drive file named "Dead Man's Wish - private draft" before updating. This version does not read Drive, and opening it retires that old setup. Afterward, check [your Google Account permissions](https://myaccount.google.com/permissions) and remove this script's access if Drive, Docs, or full Gmail are still listed, then open the web app and allow the two permissions above.

## Use it

- An interval is a list of days, like `15, 30, 60` or `3, 19, 22, 50`. Every number except the last is a day to email you, counting from your last check-in. The last number is the day that message is sent. Each message has its own interval, so a shorter one goes out before a longer one.
- Put several addresses in Recipients, separated by commas. Each person gets a separate email and does not see the others.
- **I'm OK** restarts the timer from today. So does **Save message**. Checking in before a message's last day keeps that message from going out.
- **Pause** stops reminders and sending until you resume. Mail that already left cannot be taken back.
- The timer looks about once an hour, so a day is not exact to the minute.
- Recipients see the letter coming from your Gmail address, with the subject and message you wrote.

## What Google is asked for

Sending mail is the only access to your account data. The script uses `MailApp`, which can send and cannot read the inbox. The other permission creates the hourly trigger. Without it, nothing runs when you are not there. Both scopes are listed in [appsscript.json](appsscript.json):

- `https://www.googleapis.com/auth/script.send_mail`
- `https://www.googleapis.com/auth/script.scriptapp`

Text is stored in the script's properties (about 400,000 characters across up to 20 emails), not in Drive. Anyone who can edit the script project can read it. Don't share the project. Deploy the web app so only you can open it — the page has no password.

## Limits

- Consumer Gmail can send about 100 recipients a day. A failed send is retried on the next hourly run. A recipient who already got a message is not mailed again for that attempt. Checking in starts the cycle over, so a message can be sent again on a later cycle.
- Google controls the account, Apps Script, triggers, and quotas. An inactive-account lock, a revoked permission, or a full quota can stop delivery. See [Google's quotas](https://developers.google.com/apps-script/guides/services/quotas) and [inactive account policy](https://support.google.com/accounts/answer/12418290). Pick a deadline well inside the time Google keeps an unused account, and test the switch while you still can.
- This cannot outlive the Google account it runs in. If the account is gone, the emails do not go out.

## Tests

From the repository root, with Node.js: `node --test tests/app.test.js`. After editing `Code.gs` or `Index.html`, run `node build-single-file.js` so `DeadMansWish.gs` stays in sync. The tests use in-memory stand-ins. They do not send real mail or prove a live deployment.

## License

[MIT](LICENSE).
