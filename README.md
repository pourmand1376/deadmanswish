# Dead Man's Wish

Write letters to the people you care about. Every so often, press **I'm OK**. If you stop pressing it, your letters go out by email from your own Gmail.

It starts in **test mode**, where letters come only to you. When you are ready, choose **production mode** and save, and they will go to the real people.

![The Dead Man's Wish page with a saved letter in test mode.](docs/screenshot.png)

With `15, 30, 60`, you get a reminder on day 15 and day 30. If you still have not pressed **I'm OK**, the letter goes out on day 60.

The reminder is an email to you. **Check in** opens your page, where you press **I'm OK**:

![The check-in reminder email.](docs/checkin.png)

If you stop checking in, each person on your list gets an email like this:

![The letter as it arrives in the recipient's inbox.](docs/email.png)

This is not a legal will. Sent mail cannot be taken back. If Google locks or deletes your account, the letters do not go out.

## How it compares

| | Dead Man's Wish | [Dead Man's Switch](https://www.deadmansswitch.net/) | [Google Inactive Account Manager](https://myaccount.google.com/inactive) |
| --- | :---: | :---: | :---: |
| You own your data | ✅ | ❌ | ✅ |
| Free | ✅ | ❌ | ✅ |
| Pick your own days | ✅ | ✅ | ❌ |
| Several letters, each with its own people | ✅ | ✅ | ❌ |
| Sent from your own email address | ✅ | ❌ | ❌ |
| Open source | ✅ | ❌ | ❌ |
| No account or subscription to keep up | ✅ | ❌ | ✅ |
| Still sends if your Google account is locked | ❌ | ✅ | ✅ |
| Using your phone counts as checking in | ❌ | ❌ | ✅ |

Checked in December 2026. Dead Man's Switch is free for one message that comes only to you. More than that needs [Premium](https://www.deadmansswitch.net/pricing/). Google's option waits 3 to 18 months and sends a note, not a letter on a day you choose.

## Set it up

Use a personal Google account. You do not need a terminal, a secret, or a second file.

1. Open [DeadMansWish.gs](DeadMansWish.gs), select all of it, and copy. At [script.google.com](https://script.google.com/), create a project, replace everything in `Code.gs` with what you copied, and save.
2. Choose **Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Only myself**. Deploy. Only that Google account can open the page, and only while it is signed in. The link in a reminder does not let the recipient in.
3. When Google asks for permission, allow two things: **send email as you**, and **manage this script's triggers** so the hourly check can run while you are away. It does not ask to read your inbox, Drive, or Docs.
4. Open the web app URL (the `/exec` link, not the editor's `/dev` link). Write your email, the recipients, and days such as `15, 30, 60`. The page opens in **test mode**. Press **Save**. A missed deadline emails you, not the recipients.
5. Press **Send preview email to me** to see the letter, and **Send check-in email to me** to see the reminder with its check-in link. Both come only to you and do not change the timer. When the letters are right and you want other people to receive them, choose **production mode** at the bottom and press **Save**. Until that save, recipients get nothing. Check-in reminders include a link back to this page. You have to be signed in to this Google account to press **I'm OK**.

To change the code later, paste the new `DeadMansWish.gs` over `Code.gs`, save, then **Deploy → Manage deployments → Edit → New version → Deploy**.

If you deployed the older version (verifier, public page, Google Doc import), copy any text you care about out of the Drive file named "Dead Man's Wish - private draft" before updating. This version does not read Drive, and opening it retires that old setup. Afterward, check [your Google Account permissions](https://myaccount.google.com/permissions) and remove this script's access if Drive, Docs, or full Gmail are still listed, then open the web app and allow the two permissions above.

## Use it

- An interval is a list of days, like `15, 30, 60` or `3, 19, 22, 50`. Every number except the last is a day to email you, counting from your last check-in. The last number is the day that message is sent. Each message has its own interval, so a shorter one goes out before a longer one.
- Put several addresses in Recipients, separated by commas. Each person gets a separate email and does not see the others.
- **I'm OK** restarts the timer from today. So does saving. Checking in before a message's last day keeps that message from going out.
- **Test mode** sends due mail to you. **Production mode**, at the bottom of the page, is the only saved setting that emails the recipients. The banner shows which one is saved.
- **Pause** stops reminders and sending until you resume. Mail that already left cannot be taken back.
- The timer looks about once an hour, so a day is not exact to the minute.
- Recipients see the letter coming from your Gmail address, with the subject and message you wrote.

## What Google is asked for

Sending mail is the only access to your account data. The script uses `MailApp`, which can send and cannot read the inbox. The other permission creates the hourly trigger. Without it, nothing runs when you are not there. Both scopes are listed in [appsscript.json](appsscript.json):

- `https://www.googleapis.com/auth/script.send_mail`
- `https://www.googleapis.com/auth/script.scriptapp`

Text is stored in the script's properties (about 400,000 characters across up to 20 emails), not in Drive. The page has no password because Google already limits it to the account that deployed it. Don't share the script project: an editor can read the stored letters without opening the page.

## Limits

- Consumer Gmail can send about 100 recipients a day. A failed send is retried on the next hourly run. A recipient who already got a message is not mailed again for that attempt. Checking in starts the cycle over, so a message can be sent again on a later cycle.
- Google controls the account, Apps Script, triggers, and quotas. An inactive-account lock, a revoked permission, or a full quota can stop delivery. See [Google's quotas](https://developers.google.com/apps-script/guides/services/quotas) and [inactive account policy](https://support.google.com/accounts/answer/12418290). Pick a deadline well inside the time Google keeps an unused account, and test the switch while you still can.
- This cannot outlive the Google account it runs in. If the account is gone, the emails do not go out.
- Google does not give this script a "last active" time for a personal account. The sign-in list in Gmail is only a page you can open yourself, and the Admin SDK report that includes `accounts:last_login_time` is for Workspace domain admins. Using Gmail, Drive, or your phone does not reset the timer. Press **I'm OK**.

## Tests

From the repository root, with Node.js: `node --test tests/app.test.js`. After editing `Code.gs` or `Index.html`, run `node build-single-file.js` so `DeadMansWish.gs` stays in sync. The tests use in-memory stand-ins. They do not send real mail or prove a live deployment.

## License

[MIT](LICENSE).
