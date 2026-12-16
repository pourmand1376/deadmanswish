# Dead Man's Wish

Write letters to the people you care about. Check in now and then. If you stop, your letters go out from your own Gmail.

![The page.](docs/screenshot.png)

With `15, 30, 60`, you get a check-in email on day 15 and day 30. Click **Check in** and the timer starts over:

![The check-in email.](docs/checkin.png)

If you don't, each person gets your letter on day 60:

![The letter.](docs/email.png)

## How it compares

| | Dead Man's Wish | [Dead Man's Switch](https://www.deadmansswitch.net/) free | [Dead Man's Switch](https://www.deadmansswitch.net/pricing/) Premium | [Google Inactive Account Manager](https://myaccount.google.com/inactive) |
| --- | :---: | :---: | :---: | :---: |
| You own your data | ✅ | ❌ | ❌ | ✅ |
| Free | ✅ | ✅ | ❌ | ✅ |
| Sends to other people | ✅ | ❌ | ✅ | ✅ |
| Multiple people | ✅ | ❌ | ✅ | ✅ |
| Multiple messages | ✅ | ❌ | ✅ | ❌ |
| Configure your own days | ✅ | ❌ | ✅ | ❌ |
| Sent from your own email address | ✅ | ❌ | ❌ | ❌ |
| Open source | ✅ | ❌ | ❌ | ❌ |

Dead Man's Switch free is one message, sent only to you, for testing. Premium is $2 a month. Checked December 2026.

## Set it up

1. Copy all of [DeadMansWish.gs](DeadMansWish.gs). At [script.google.com](https://script.google.com/), create a project, paste it over `Code.gs`, and save.
2. **Deploy → New deployment → Web app**, with **Execute as: Me** and **Who has access: Only myself**.
3. Allow the two permissions: send email as you, and run on a timer.
4. Open the `/exec` link, write your letter, and press **Save**. It starts in **test mode**, so letters come only to you. Switch to **production mode** and save when you are ready.

To update, paste the new `DeadMansWish.gs` over `Code.gs`, then **Deploy → Manage deployments → Edit → New version → Deploy**.

## Good to know

- Only you can open the page. It can send mail, and cannot read your inbox, Drive, or Docs.
- Letters are stored in the script itself. Don't share the script project.
- Using Gmail or your phone does not count as checking in.
- If Google locks or deletes your account, nothing is sent.
- Gmail allows about 100 recipients a day. The timer checks once an hour.
- This is not a legal will, and sent mail cannot be taken back.

## Development

`npm install`, then `npm test`. After editing `Code.gs` or `Index.html`, run `npm run build`.

## License

[MIT](LICENSE)
