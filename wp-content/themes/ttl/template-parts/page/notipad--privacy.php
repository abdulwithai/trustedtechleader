<?php
/** Page body: notipad/privacy. Markup moved verbatim from the DB body; edit here. SEO meta still comes from _ttl_* post meta. */
?>
<main>
<h1>NotiPad Privacy Policy</h1>

<p>Effective date: October 27, 2026<br>
Developer: abdulwithai<br>
Contact: hello@trustedtechleader.com</p>

<p>NotiPad is a notes app for Windows that keeps your notes on your own PC. This policy explains, in plain language, what NotiPad stores, where it goes, and what you can do about it.</p>

<h2>Summary</h2>

<ul>
  <li>Your notes are stored on your PC. You do not need an account to use NotiPad.</li>
  <li>The developer does not collect your notes or any usage data. NotiPad's source contains no analytics, telemetry or crash-reporting code.</li>
  <li>The only service NotiPad's own code talks to is Google, and only if you choose to turn on Google Drive sync.</li>
  <li>Locked notes are encrypted. The rest of the database is not. See "Security measures and limitations" below.</li>
</ul>

<h2>What data NotiPad stores</h2>

<p>On your PC, NotiPad stores:</p>

<ul>
  <li>Your notes: title, formatted text, a plain-text copy used for search and previews, creation and modification times, pinned state, and flags for whether a note has a checklist or images.</li>
  <li>Images you add to notes. These are embedded inside the note itself (as base64 data), not kept as separate files.</li>
  <li>Folders, smart folders (saved searches) and tags. Tags are derived from #hashtags in your note text.</li>
  <li>Notes you move to Trash. They are permanently removed after 30 days, or when you empty the Trash.</li>
  <li>App settings: theme, last open note, sort order, tray / hotkey / Quick Note preferences, and the auto-lock time for locked notes.</li>
  <li>If you connect Google Drive: your Google account email address and sign-in tokens (see below), plus sync bookkeeping (which note versions have been synced).</li>
  <li>A diagnostic log file (<code>noti.log</code> in the same data folder as your notes (early startup messages may go to the Windows temp folder)) written for troubleshooting. It is local; NotiPad does not upload it. It records events such as note ids and sizes.</li>
</ul>

<h2>Where it is stored</h2>

<p>By default in <code>%LOCALAPPDATA%\Noti</code> (for example <code>C:\Users\&lt;you&gt;\AppData\Local\Noti</code>):</p>

<ul>
  <li><code>noti.db</code>: a SQLite database containing your notes, folders and tags</li>
  <li><code>settings.json</code>, <code>ui-settings.json</code>, <code>shell-settings.json</code>: preferences</li>
  <li><code>google-account.bin</code>: Google sign-in tokens, only if you connected Google Drive</li>
</ul>

<p>Note: when NotiPad is installed as a Windows (MSIX) package, Windows may redirect these files to a package-specific location under your user profile. They still stay on your PC, but the exact path may differ. When you uninstall NotiPad from Windows, Windows removes this package data too, so back up or sync your notes first.</p>

<h2>What leaves your device</h2>

<p>Nothing leaves your device unless you turn on Google Drive sync.</p>

<h3>Google Drive sync (optional, off by default)</h3>

<p>If you choose "Connect" in the Sync &amp; Backup dialog:</p>

<ul>
  <li>You sign in with Google in your normal web browser. NotiPad uses the OAuth installed-app flow with PKCE; Google redirects back to a temporary local address (<code>127.0.0.1</code>) on your PC. NotiPad never sees your Google password.</li>
  <li>NotiPad requests only your email address (to show which account is connected) and the Google Drive <code>drive.appdata</code> scope. That scope gives NotiPad access only to an app-private, hidden folder in your Drive. NotiPad cannot see or change your other Drive files.</li>
  <li>NotiPad uploads your notes, folders and smart folders to that hidden folder (one compressed file per item) and downloads changes made on your other PCs. While connected it syncs about once a minute, shortly after you edit, and on exit if edits are pending.</li>
  <li>Unlocked notes are uploaded as compressed but not NotiPad-encrypted content, including embedded images. They are protected by your Google account, not by NotiPad. Locked notes are uploaded as their encrypted blob, together with non-secret metadata (dates, folder, and the title if you chose to show it).</li>
  <li>Google handles that data under Google's own privacy policy. NotiPad's developer does not receive it.</li>
  <li>Your sign-in tokens are stored on your PC in <code>google-account.bin</code>, encrypted with Windows DPAPI for your Windows user account.</li>
</ul>

<h3>Other network activity</h3>

<p>NotiPad's editor runs in an embedded Microsoft Edge WebView2 control and loads NotiPad's own bundled files from a virtual local address. In the source we reviewed, the editor does not fetch remote pages, scripts or fonts. If you click a web link in a note, NotiPad hands it to your default browser, which then contacts that site.</p>

<p>We searched NotiPad's source for network calls. The only HTTP client in the app is used for Google (accounts.google.com, oauth2.googleapis.com, www.googleapis.com). We found no analytics, advertising, crash-reporting or update-check code. We cannot vouch for background traffic of Microsoft WebView2 or Windows itself, which is governed by Microsoft's policies.</p>

<h2>What the developer collects</h2>

<p>Nothing from the app. We do not run a server for NotiPad, there are no accounts, and the app does not send us your notes, usage statistics, crash reports or device identifiers. If you obtained NotiPad from the Microsoft Store, Microsoft may provide us with aggregate download or crash information under the Store's own terms; that does not include your notes.</p>

<h2>Security measures and limitations</h2>

<p>What NotiPad does:</p>

<ul>
  <li>Locked notes: each locked note is encrypted separately with AES-256-GCM using a random key. That key is wrapped by a key derived from your password with Argon2id (default 64 MiB memory, 3 iterations, parallelism 2). You can optionally create a recovery key when you lock a note.</li>
  <li>When you lock a note, NotiPad clears its plain text from the main database, then rebuilds the database file and truncates its write-ahead log to remove leftover copies (best effort).</li>
  <li>Locked notes are not added to the search index.</li>
  <li>While a locked note is unlocked, its content is decrypted in the editor in memory, and its key is kept in memory encrypted with Windows DPAPI until you lock it again or the auto-lock timer (if set) expires.</li>
  <li>Google sign-in tokens are encrypted with Windows DPAPI.</li>
</ul>

<p>Honest limitations:</p>

<ul>
  <li>The main SQLite database (<code>noti.db</code>) is NOT encrypted. Anyone with access to your Windows account or disk can read your unlocked notes, titles, folder names and metadata. Use Windows BitLocker or device encryption if you need full-disk protection.</li>
  <li>Locking protects note content only. A locked note's title is stored readable if you chose to show it; dates, folder and the fact that a note is locked are not encrypted.</li>
  <li>If you forget a locked note's password and have no recovery key, the note cannot be recovered. We cannot reset it.</li>
  <li>Unlocked notes synced to Google Drive are not encrypted by NotiPad.</li>
  <li>NotiPad has not been independently security audited.</li>
</ul>

<p>See KNOWN-LIMITATIONS.md for more detail.</p>

<h2>Your controls and deleting your data</h2>

<ul>
  <li>Delete a note: move it to Trash; it is removed permanently after 30 days or when you empty Trash.</li>
  <li>Delete everything on this PC: uninstall NotiPad and delete the <code>%LOCALAPPDATA%\Noti</code> folder (and any package data folder Windows keeps for the app).</li>
  <li>Disconnect Google Drive: Sync &amp; Backup &gt; Disconnect. NotiPad deletes the local tokens and asks Google to revoke them. Your notes stay on the PC and the backup stays in Google Drive.</li>
  <li>Delete the cloud backup: in Google Drive go to Settings &gt; Manage apps &gt; NotiPad &gt; Delete hidden app data. You can also remove NotiPad's access at myaccount.google.com/permissions.</li>
  <li>The developer holds no copy of your data, so there is nothing for us to export or delete on your behalf.</li>
</ul>

<h2>Children</h2>

<p>NotiPad is a general-purpose notes app and is not directed at children. It does not knowingly collect personal information from anyone, including children.</p>

<h2>Changes to this policy</h2>

<p>If this policy changes, we will update the effective date above and publish the new version at <a href="<?php echo esc_url( untrailingslashit( home_url() ) ); ?>/notipad/privacy/"><?php echo esc_url( untrailingslashit( home_url() ) ); ?>/notipad/privacy/</a>. Material changes will be noted in the app's release notes.</p>

<h2>Contact</h2>

<p>abdulwithai<br>
hello@trustedtechleader.com</p>

<footer>
  <p>See also: <a href="/notipad/support/">NotiPad Support</a></p>
</footer>
</main>
