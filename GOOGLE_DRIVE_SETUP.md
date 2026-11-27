# Google Drive sync setup

Scratch works without this. Sync keeps a library (e.g. Personal) in step between Odin and Bahamut through a visible **Scratch Sync** folder in your own Google Drive. Each PC writes only its own file there; Scratch can only see files it created (`drive.file` scope).

Prefer not to use Google? **Settings → Sync → A folder** works with any folder your PCs already keep in step (Proton Drive, OneDrive, a NAS). Same engine, no account.

## 1. Google Cloud (one time, ~5 minutes)

You can **reuse the project you made for Stash** — just add a second client.

1. Open <https://console.cloud.google.com/> → pick your Stash project (or create one called "Scratch").
2. **APIs & Services → Library**: make sure **Google Drive API** is enabled.
3. **Google Auth Platform → Audience**: if the app is still in **Testing**, either add your Gmail as a **test user**, or click **Publish app**. Publishing is allowed without Google review for `drive.file` (a non-sensitive scope) and avoids Google expiring the sign-in every 7 days, which it does for testing apps.
4. **Google Auth Platform → Clients → Create client**:
   - Application type: **Desktop app** (not "Web application" — that's Stash's).
   - Name: `Scratch`.
   - Create, then copy the **Client ID** and **Client secret**. (For desktop apps Google says the secret isn't truly secret; Scratch stores it locally and never uploads it.)

## 2. Connect Odin

1. Scratch → **Settings → Sync**. Set **This PC → Name** to `Odin`.
2. Choose **Google Drive**, paste the Client ID and Client secret, click **Connect Google account**.
3. Your browser opens Google's sign-in. Choose your account. If you see *"Google hasn't verified this app"*, click **Continue** — it's your own app. Allow access to *files created by this app*.
4. The browser says "Scratch is connected". Back in Scratch the first sync runs; the status bar shows **Personal · synced just now**. Drive now has `Scratch Sync/device-<id>.json.gz` plus your images.

## 3. Connect Bahamut

1. Install the same Scratch version. Name the PC `Bahamut` (Settings → Sync → This PC).
2. Google Drive → paste the **same** Client ID and secret → Connect → sign in with the **same** Google account.
3. Odin's notes arrive (in the Library/Inbox; open tabs are per PC). From then on both PCs sync on start, every 10 minutes, a minute after you edit, and on **Sync now**.

## How it behaves

- Titles, tags, pins/colours and Library/Archive/Trash status merge independently (newest change wins per item).
- Note text: if only one PC changed it, that version wins. If both edited before syncing, **both are kept**: the newer stays, the other becomes a **conflict copy** (sidebar → *Conflicts*) with *Compare*, *Use this version* and *Keep original*.
- Before sync ever replaces text on this PC, the old text is saved in the note's version history.
- *Delete forever* travels to the other PC; if that PC edited the note afterwards, the edited note is kept instead.
- Each library has its own sync setting. A new library (e.g. Work) is **not** synced until you turn it on, and Scratch asks first.
- Not synced: open tabs, settings, version history, backups.

## Troubleshooting

| Message | Fix |
|---|---|
| "Google sign-in expired" | Settings → Sync → Disconnect, then Connect again. Publishing the app (step 1.3) stops 7-day expiry. |
| 403 / "Google refused access" | Drive API not enabled for the project, or your account isn't a test user. |
| `redirect_uri_mismatch` | The client must be type **Desktop app**. |
| "… runs a newer version of Scratch" | Update this PC. |
| Sync timed out at sign-in | The browser tab was left open; click Connect again. |

To remove access: <https://myaccount.google.com/permissions> → Scratch → Remove access. To delete synced data, delete the `Scratch Sync` folder in Drive (local notes aren't affected).
