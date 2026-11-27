# Google Drive sync setup

Scratch works without this. Sync keeps a library (e.g. Personal) in step between Odin and Bahamut through a visible **Scratch Sync** folder in your own Google Drive. Each PC writes only its own file there; Scratch can only see files it created (`drive.file` scope).

Prefer not to use Google? **Settings → Sync → A folder** works with any folder your PCs already keep in step (Proton Drive, OneDrive, a NAS). Same engine, no account.

## 1. Google Cloud (one time, ~5 minutes)

Use a project of its own called "Scratch" (an existing project also works: skip the steps it already has).

1. Open <https://console.cloud.google.com/> and select the **Scratch** project in the project picker at the top.
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **Google Auth Platform** (left menu, or search "Google Auth Platform") → **Get started**:
   - App name: `Scratch`. User support email: your Gmail.
   - Audience: **External**.
   - Contact information: your Gmail. Agree to the policy → **Create**.
4. **Google Auth Platform → Data access → Add or remove scopes**: tick `.../auth/drive.file` ("See, edit, create and delete only the specific Google Drive files you use with this app"). If it isn't listed, paste `https://www.googleapis.com/auth/drive.file` into *Manually add scopes*. **Update → Save**. It shows under *Non-sensitive scopes*.
5. **Google Auth Platform → Audience → Publish app → Confirm**. No Google review is needed for `drive.file`, and a published app keeps you signed in (apps left in *Testing* are signed out every 7 days). If you'd rather stay in Testing, add your Gmail under **Test users** instead.
6. **Google Auth Platform → Clients → Create client**:
   - Application type: **Desktop app** (not "Web application").
   - Name: `Scratch`.
   - **Create**, then copy the **Client ID** and **Client secret** (or download the JSON). For desktop apps Google says the secret isn't truly secret; Scratch stores it locally and never uploads it.

## 2. Connect Odin

1. Scratch → **Settings → Sync**. Set **This PC → Name** to `Odin`.
2. Choose **Google Drive**, paste the Client ID and Client secret, click **Connect Google account**.
3. Your browser opens Google's sign-in. Choose your account. If you see *"Google hasn't verified this app"*, click **Advanced → Go to Scratch**: it's your own app. On the permissions page, **tick** *"See, edit, create and delete only the specific Google Drive files you use with this app"* (Google may leave it unticked), then Continue.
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
| "Google sign-in expired" | Settings → Sync → Disconnect, then Connect again. Publishing the app (step 1.5) stops 7-day expiry. |
| "Google Drive access wasn't allowed" | On Google's sign-in page the box for *"See, edit, create and delete only the specific Google Drive files you use with this app"* was unticked. Disconnect, Connect again, and tick it. |
| "The Google Drive API is off…" | Enable **Google Drive API** in the project the Desktop client belongs to (check the project picker), wait a few minutes, then Sync now. |
| "Google didn't accept the Client ID or secret" | Copy both again from Google Auth Platform → Clients → Scratch. |
| `redirect_uri_mismatch` | The client must be type **Desktop app**. |
| "… runs a newer version of Scratch" | Update this PC. |
| Sync timed out at sign-in | The browser tab was left open; click Connect again. |

To remove access: <https://myaccount.google.com/permissions> → Scratch → Remove access. To delete synced data, delete the `Scratch Sync` folder in Drive (local notes aren't affected).
