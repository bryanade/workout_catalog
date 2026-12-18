# Google Sheets sync: one-time setup

The app syncs to a Google Sheet in your own Drive. Google requires each app to have a "client ID", which you create once (about 10 minutes, free).

1. Open <https://console.cloud.google.com/projectcreate>, name the project "Workout Catalog", and create it.
2. Turn on the Sheets API: open <https://console.cloud.google.com/apis/library/sheets.googleapis.com>, check the project is selected at the top, and click **Enable**.
3. Open <https://console.cloud.google.com/auth/overview> (Google Auth Platform) and click **Get started**:
   - App name: Workout Catalog. Support email: your own.
   - Audience: **External**.
   - Contact email: your own. Agree and create.
4. In **Audience**, under Test users, add your own Google address. (The app stays in "Testing", which is fine for personal use.)
5. In **Clients**, click **Create client**:
   - Application type: **Web application**.
   - Authorized JavaScript origins: `https://bryanade.github.io`
   - Create, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`). It is not a secret.
6. In the app, open Settings → Google Sheets sync, paste the client ID, save, and tap **Create my sheet and sync**. Sign in with the same Google account and allow access.

Notes:
- The app asks only for access to files it creates (`drive.file`), so it cannot see the rest of your Drive.
- Google sign-in lasts about an hour. When it has lapsed and changes are waiting, the Settings tab shows a dot; tap **Sync now**.
- On a new phone, install the app, enter the same client ID, choose **Use an existing sheet**, and paste the sheet's link to get everything back.
- The sheet has readable **Programs** and **Log** tabs (rewritten on each sync, so edits there are overwritten) and `data_` tabs the app relies on. Do not edit the `data_` tabs by hand.
